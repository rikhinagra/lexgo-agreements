import { Prisma } from "../../generated/prisma/client";
import {
  computeServiceLine, dueDateFor, dueInvoices, formatCents, formatInvoiceNumber, toBusinessDate, yearMonthKey,
  type CalDate, type DueInvoice,
} from "../billing";
import { prisma } from "../db/client";
import { writeAudit } from "./audit";
import type { ServiceResult } from "./mou";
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

type Actor = { email: string; ip?: string | null };

/** One invoice with the agreement and company it belongs to. */
export async function getInvoiceDetail(id: string) {
  return prisma.invoice.findUnique({ where: { id }, include: { mou: { include: { client: true } } } });
}

async function whyNotChanged(id: string, action: "paid" | "void"): Promise<string> {
  const row = await prisma.invoice.findUnique({ where: { id }, select: { status: true } });
  if (!row) return "This invoice was not found.";
  if (row.status === "PAID") return action === "paid" ? "This invoice is already marked as paid." : "A paid invoice cannot be voided.";
  if (row.status === "VOID") return "This invoice has been voided.";
  return "This invoice can no longer be changed.";
}

/**
 * The client has paid. Works on a draft, sent or overdue invoice. The first payment turns a signed
 * agreement into an Active one, because service starts once the invoice is paid.
 */
export async function markInvoicePaid(id: string, actor: Actor, now = new Date()): Promise<ServiceResult<{ number: string; activated: boolean }>> {
  const result = await prisma.$transaction(
    async (tx) => {
      const changed = await tx.invoice.updateMany({
        where: { id, status: { in: ["DRAFT", "SENT", "OVERDUE"] } },
        data: { status: "PAID", paidAt: now },
      });
      if (changed.count !== 1) return null;
      const invoice = await tx.invoice.findUniqueOrThrow({ where: { id } });
      const activated = await tx.mou.updateMany({ where: { id: invoice.mouId, status: "SIGNED" }, data: { status: "ACTIVE" } });
      await writeAudit(tx, {
        actor: actor.email,
        action: "invoice.paid",
        entityType: "Mou",
        entityId: invoice.mouId,
        detail: { number: invoice.number, amount: formatCents(invoice.amountCents), mouActivated: activated.count === 1 },
        ip: actor.ip ?? null,
      });
      return { number: invoice.number, activated: activated.count === 1 };
    },
    { maxWait: 15_000, timeout: 20_000 },
  );
  if (!result) return { ok: false, error: await whyNotChanged(id, "paid") };
  return { ok: true, value: result };
}

/** Cancels an invoice that was made by mistake. A paid invoice cannot be voided, and a voided month is not made again. */
export async function voidInvoice(id: string, actor: Actor, now = new Date()): Promise<ServiceResult<{ number: string }>> {
  const result = await prisma.$transaction(
    async (tx) => {
      const changed = await tx.invoice.updateMany({
        where: { id, status: { in: ["DRAFT", "SENT", "OVERDUE"] } },
        data: { status: "VOID", voidedAt: now },
      });
      if (changed.count !== 1) return null;
      const invoice = await tx.invoice.findUniqueOrThrow({ where: { id } });
      await writeAudit(tx, {
        actor: actor.email,
        action: "invoice.voided",
        entityType: "Mou",
        entityId: invoice.mouId,
        detail: { number: invoice.number, amount: formatCents(invoice.amountCents) },
        ip: actor.ip ?? null,
      });
      return { number: invoice.number };
    },
    { maxWait: 15_000, timeout: 20_000 },
  );
  if (!result) return { ok: false, error: await whyNotChanged(id, "void") };
  return { ok: true, value: result };
}
