import { Prisma } from "../../generated/prisma/client";
import {
  computeServiceLine, dueDateFor, dueInvoices, formatCents, formatInvoiceNumber, toBusinessDate, yearMonthKey,
  type CalDate, type DueInvoice,
} from "../billing";
import { prisma } from "../db/client";
import { writeAudit } from "./audit";
import { getSettings } from "./settings";

const toDbDate = (d: CalDate) => new Date(Date.UTC(d.year, d.month - 1, d.day));
const fromDbDate = (d: Date): CalDate => ({ year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() });

// Only a MOU that has been signed can be billed.
const BILLABLE: Prisma.MouWhereInput["status"] = { in: ["SIGNED", "ACTIVE", "TERMINATED"] };

export type DraftInvoice = { id: string; number: string; amountCents: number; kind: string; serviceMonth: string };

/**
 * Makes the next invoice number for a service month, such as INV-2026-12-003.
 * It must run inside the same transaction that saves the invoice. If the invoice is not saved,
 * the number is given back, so numbers never have gaps.
 */
async function reserveNumber(tx: Prisma.TransactionClient, year: number, month: number): Promise<string> {
  const key = yearMonthKey({ year, month });
  const rows = await tx.$queryRaw<{ lastValue: number }[]>`
    INSERT INTO "InvoiceSequence" ("yearMonth", "lastValue") VALUES (${key}, 1)
    ON CONFLICT ("yearMonth") DO UPDATE SET "lastValue" = "InvoiceSequence"."lastValue" + 1
    RETURNING "lastValue"`;
  return formatInvoiceNumber({ year, month }, Number(rows[0].lastValue));
}

async function createDraft(
  mou: Prisma.MouGetPayload<{ select: { id: true; agents: true; rateCents: true; paymentDueDays: true; isTest: true; startDate: true; endDate: true } }>,
  due: DueInvoice,
): Promise<DraftInvoice | null> {
  const line = computeServiceLine({
    agents: mou.agents,
    rateCents: mou.rateCents,
    month: due.month,
    startDate: fromDbDate(mou.startDate!),
    endDate: mou.endDate ? fromDbDate(mou.endDate) : null,
  });
  // Nothing to bill for this month.
  if (line.amountCents <= 0) return null;

  try {
    return await prisma.$transaction(
      async (tx) => {
        const number = await reserveNumber(tx, due.month.year, due.month.month);
        const invoice = await tx.invoice.create({
          data: {
            number,
            mouId: mou.id,
            kind: due.kind,
            status: "DRAFT",
            isTest: mou.isTest,
            serviceYear: due.month.year,
            serviceMonth: due.month.month,
            periodStart: toDbDate(line.periodStart),
            periodEnd: toDbDate(line.periodEnd),
            daysBilled: line.daysBilled,
            daysInMonth: line.daysInMonth,
            agents: mou.agents,
            rateCents: mou.rateCents,
            amountCents: line.amountCents,
            issueDate: toDbDate(due.issueDate),
            dueDate: toDbDate(dueDateFor(due.issueDate, mou.paymentDueDays)),
          },
        });
        await writeAudit(tx, {
          actor: "system",
          action: "invoice.drafted",
          entityType: "Mou",
          entityId: mou.id,
          detail: { number, amount: formatCents(line.amountCents), kind: due.kind },
        });
        return { id: invoice.id, number, amountCents: line.amountCents, kind: due.kind, serviceMonth: yearMonthKey(due.month) };
      },
      { maxWait: 15_000, timeout: 20_000 },
    );
  } catch (e) {
    // Someone else made this invoice at the same moment. The whole attempt was undone,
    // including the number, so nothing is lost and nothing is doubled.
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return null;
    throw e;
  }
}

/**
 * Makes every invoice that is due for one MOU and does not exist yet, as DRAFTS.
 * Nothing is emailed here. Running it again, or twice at once, never makes a second invoice
 * for the same month. If a month was missed, it is caught up.
 */
export async function ensureInvoices(mouId: string, now = new Date()): Promise<DraftInvoice[]> {
  const mou = await prisma.mou.findFirst({
    where: { id: mouId, status: BILLABLE, startDate: { not: null } },
    select: {
      id: true, agents: true, rateCents: true, paymentDueDays: true, isTest: true, startDate: true, endDate: true,
      billingMode: true, invoices: { select: { serviceYear: true, serviceMonth: true } },
    },
  });
  if (!mou || !mou.startDate) return [];

  const settings = await getSettings();
  const due = dueInvoices({
    asOf: toBusinessDate(now, settings.businessTimezone),
    startDate: fromDbDate(mou.startDate),
    endDate: mou.endDate ? fromDbDate(mou.endDate) : null,
    billingMode: mou.billingMode,
    alreadyInvoiced: new Set(mou.invoices.map((i) => yearMonthKey({ year: i.serviceYear, month: i.serviceMonth }))),
  });

  const made: DraftInvoice[] = [];
  for (const d of due) {
    const draft = await createDraft(mou, d);
    if (draft) made.push(draft);
  }
  return made;
}
