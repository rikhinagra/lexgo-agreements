import { Prisma } from "../../generated/prisma/client";
import {
  computeServiceLine, dueDateFor, dueInvoices, formatCents, formatInvoiceNumber, toBusinessDate, yearMonthKey,
  type CalDate, type DueInvoice,
} from "../billing";
import { prisma } from "../db/client";
import type { InvoiceEditInput } from "../validation/invoice";
import { agentsAt, billedFrom } from "../agent-change";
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
export async function reserveNumber(tx: Prisma.TransactionClient, year: number, month: number): Promise<string> {
  const key = yearMonthKey({ year, month });
  const rows = await tx.$queryRaw<{ lastValue: number }[]>`
    INSERT INTO "InvoiceSequence" ("yearMonth", "lastValue") VALUES (${key}, 1)
    ON CONFLICT ("yearMonth") DO UPDATE SET "lastValue" = "InvoiceSequence"."lastValue" + 1
    RETURNING "lastValue"`;
  return formatInvoiceNumber({ year, month }, Number(rows[0].lastValue));
}

type BillableMou = Prisma.MouGetPayload<{
  select: {
    id: true; agents: true; rateCents: true; paymentDueDays: true; isTest: true; startDate: true; endDate: true;
    changes: { select: { effectiveDate: true; agentsAfter: true } };
  };
}>;

async function createDraft(mou: BillableMou, due: DueInvoice): Promise<DraftInvoice | null> {
  // The number of assistants in force on the first day this invoice bills.
  const from = billedFrom(due.month, fromDbDate(mou.startDate!));
  const agents = agentsAt(mou.agents, mou.changes.map((c) => ({ effective: fromDbDate(c.effectiveDate), agentsAfter: c.agentsAfter })), from);
  const line = computeServiceLine({
    agents,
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
            agents,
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
 * Makes every invoice that is due for one MOU and does not exist yet, as DRAFTS. A Signed agreement that
 * has not paid yet only gets its first invoice. Later months need the agreement to be Active.
 * Nothing is emailed here. Running it again, or twice at once, never makes a second invoice
 * for the same month. If a month was missed, it is caught up.
 */
export async function ensureInvoices(mouId: string, now = new Date()): Promise<DraftInvoice[]> {
  const mou = await prisma.mou.findFirst({
    where: { id: mouId, status: BILLABLE, startDate: { not: null } },
    select: {
      id: true, agents: true, rateCents: true, paymentDueDays: true, isTest: true, startDate: true, endDate: true,
      billingMode: true, status: true,
      changes: { select: { effectiveDate: true, agentsAfter: true } },
      invoices: { select: { serviceYear: true, serviceMonth: true, kind: true } },
    },
  });
  if (!mou || !mou.startDate) return [];

  const settings = await getSettings();
  const all = dueInvoices({
    asOf: toBusinessDate(now, settings.businessTimezone),
    startDate: fromDbDate(mou.startDate),
    endDate: mou.endDate ? fromDbDate(mou.endDate) : null,
    billingMode: mou.billingMode,
    alreadyInvoiced: new Set(mou.invoices.filter((i) => i.kind !== "ADJUSTMENT").map((i) => yearMonthKey({ year: i.serviceYear, month: i.serviceMonth }))),
  });
  // Service starts once the first invoice is paid. Until then the agreement is only Signed,
  // so it gets the first invoice and nothing more. After the first payment it is Active and the
  // next months are made as usual. Months missed while unpaid are caught up as drafts for an admin to check.
  const due = mou.status === "SIGNED" ? all.filter((d) => d.kind === "INITIAL") : all;

  const made: DraftInvoice[] = [];
  for (const d of due) {
    const draft = await createDraft(mou, d);
    if (draft) made.push(draft);
  }
  return made;
}

type Actor = { email: string; ip?: string | null };

/** One invoice with the agreement and company it belongs to. */
export type InvoiceChange = { field: string; from: string; to: string };

/**
 * Corrects a DRAFT invoice before it is sent. The total is worked out again with the same maths as
 * the app uses everywhere, so it can never be typed in wrong. The invoice month cannot change.
 * A sent invoice cannot be edited, because the client already has it: void it and make a new one.
 */
export async function editInvoice(id: string, input: InvoiceEditInput, actor: Actor): Promise<ServiceResult<{ number: string; changes: InvoiceChange[] }>> {
  return prisma.$transaction(
    async (tx) => {
      const before = await tx.invoice.findUnique({ where: { id } });
      if (!before) return { ok: false as const, error: "This invoice was not found." };
      if (before.status !== "DRAFT") {
        return { ok: false as const, error: "Only a draft invoice can be edited. This one has already been sent, paid or voided." };
      }

      const line = computeServiceLine({
        agents: input.agents,
        rateCents: input.rate,
        month: { year: before.serviceYear, month: before.serviceMonth },
        startDate: input.periodStart,
        endDate: input.periodEnd,
      });
      if (line.amountCents <= 0) return { ok: false as const, error: "The total must be more than zero." };

      const day = (d: Date) => d.toISOString().slice(0, 10);
      const next = {
        issueDate: toDbDate(input.issueDate),
        dueDate: toDbDate(input.dueDate),
        periodStart: toDbDate(line.periodStart),
        periodEnd: toDbDate(line.periodEnd),
      };
      const rows: [string, string, string][] = [
        ["People", String(before.agents), String(input.agents)],
        ["Rate per person", formatCents(before.rateCents), formatCents(input.rate)],
        ["First day", day(before.periodStart), day(next.periodStart)],
        ["Last day", day(before.periodEnd), day(next.periodEnd)],
        ["Invoice date", day(before.issueDate), day(next.issueDate)],
        ["Due date", day(before.dueDate), day(next.dueDate)],
        ["Total", formatCents(before.amountCents), formatCents(line.amountCents)],
      ];
      const changes = rows.filter(([, a, b]) => a !== b).map(([field, from, to]) => ({ field, from, to }));
      if (changes.length === 0) return { ok: true as const, value: { number: before.number, changes } };

      // Only succeeds while it is still a draft, so sending it at the same moment cannot be overwritten.
      const updated = await tx.invoice.updateMany({
        where: { id, status: "DRAFT" },
        data: {
          agents: input.agents,
          rateCents: input.rate,
          ...next,
          daysBilled: line.daysBilled,
          daysInMonth: line.daysInMonth,
          amountCents: line.amountCents,
        },
      });
      if (updated.count !== 1) return { ok: false as const, error: "This invoice changed while you were editing. Please open it again." };
      await writeAudit(tx, {
        actor: actor.email,
        action: "invoice.edited",
        entityType: "Mou",
        entityId: before.mouId,
        detail: { number: before.number, changes },
        ip: actor.ip ?? null,
      });
      return { ok: true as const, value: { number: before.number, changes } };
    },
    { maxWait: 15_000, timeout: 20_000 },
  );
}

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
