import { createHash } from "node:crypto";
import { Prisma } from "../../generated/prisma/client";
import type { ChangeRow } from "../agent-change";
import { calDateToIso, toBusinessDate, type CalDate } from "../billing";
import { prisma } from "../db/client";
import { planEnding, type EndPlan } from "../termination";
import { writeAudit } from "./audit";
import type { ServiceResult } from "./mou";
import { getSettings } from "./settings";

type Actor = { email: string; ip?: string | null };
type Db = Prisma.TransactionClient | typeof prisma;

const toDbDate = (d: CalDate) => new Date(Date.UTC(d.year, d.month - 1, d.day));
const fromDbDate = (d: Date): CalDate => ({ year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() });
// The notice is saved as a moment. Midday in California keeps it on the same calendar day everywhere in the app.
const noticeMoment = (d: CalDate) => new Date(Date.UTC(d.year, d.month - 1, d.day, 20, 0, 0));

export const BUSY_MESSAGE = "Someone else changed this agreement at the same moment. Please review it again.";

function isConflict(e: unknown): boolean {
  if (!(e instanceof Prisma.PrismaClientKnownRequestError)) return false;
  return e.code === "P2034" || e.code === "P2002" || (e.code === "P2010" && /40001|could not serialize/i.test(e.message));
}

async function loadFor(db: Db, mouId: string, notice: CalDate, now: Date) {
  const mou = await db.mou.findUnique({
    where: { id: mouId },
    select: {
      id: true, status: true, billingMode: true, agents: true, rateCents: true, startDate: true, endDate: true,
      changes: { select: { effectiveDate: true, agentsAfter: true }, orderBy: [{ effectiveDate: "asc" }, { createdAt: "asc" }] },
      invoices: { select: { kind: true, status: true, serviceYear: true, serviceMonth: true, periodStart: true, periodEnd: true, number: true } },
    },
  });
  if (!mou || !mou.startDate) return null;
  const settings = await getSettings();
  const today = toBusinessDate(now, settings.businessTimezone);
  const changes: ChangeRow[] = mou.changes.map((c) => ({ effective: fromDbDate(c.effectiveDate), agentsAfter: c.agentsAfter }));
  const plan: EndPlan = planEnding({
    status: mou.status,
    billingMode: mou.billingMode,
    base: mou.agents,
    changes,
    rateCents: mou.rateCents,
    startDate: fromDbDate(mou.startDate),
    existingEndDate: mou.endDate ? fromDbDate(mou.endDate) : null,
    today,
    notice,
    invoices: mou.invoices.map((i) => ({
      kind: i.kind, status: i.status, serviceYear: i.serviceYear, serviceMonth: i.serviceMonth,
      periodStart: fromDbDate(i.periodStart), periodEnd: fromDbDate(i.periodEnd), number: i.number,
    })),
  });
  return { mou, today, plan };
}

/** A short code for what the admin was shown. If the numbers change before Confirm, it no longer matches. */
function fingerprint(plan: Extract<EndPlan, { ok: true }>): string {
  const f = plan.finalInvoice;
  return createHash("sha256")
    .update(JSON.stringify([calDateToIso(plan.notice), calDateToIso(plan.lastDay), f && [f.agents, f.days, f.amountCents]]))
    .digest("hex")
    .slice(0, 20);
}

export type EndPreview = { plan: Extract<EndPlan, { ok: true }>; check: string };

/** What ending the agreement would do. Nothing is saved. */
export async function previewEnding(mouId: string, notice: CalDate, now = new Date()): Promise<ServiceResult<EndPreview>> {
  const state = await loadFor(prisma, mouId, notice, now);
  if (!state) return { ok: false, error: "This agreement was not found." };
  if (!state.plan.ok) return { ok: false, error: state.plan.error };
  return { ok: true, value: { plan: state.plan, check: fingerprint(state.plan) } };
}

/** The admin has seen the preview and confirms. Everything is worked out again, and must still match. */
export async function applyEnding(
  mouId: string,
  notice: CalDate,
  note: string | null,
  check: string,
  actor: Actor,
  now = new Date(),
): Promise<ServiceResult<{ lastDay: CalDate; notice: CalDate }>> {
  try {
    return await prisma.$transaction(
      async (tx) => {
        const state = await loadFor(tx, mouId, notice, now);
        if (!state) return { ok: false as const, error: "This agreement was not found." };
        if (!state.plan.ok) return { ok: false as const, error: state.plan.error };
        const plan = state.plan;
        if (fingerprint(plan) !== check) return { ok: false as const, error: "The numbers changed since you reviewed them. Please review again." };

        // Only succeeds while it is still not ending, so two people cannot both set a last day.
        const updated = await tx.mou.updateMany({
          where: { id: mouId, status: { in: ["ACTIVE", "SIGNED"] }, endDate: null },
          data: { terminationNoticeAt: noticeMoment(plan.notice), endDate: toDbDate(plan.lastDay) },
        });
        if (updated.count !== 1) return { ok: false as const, error: BUSY_MESSAGE };
        await writeAudit(tx, {
          actor: actor.email,
          action: "mou.ending",
          entityType: "Mou",
          entityId: mouId,
          detail: { notice: calDateToIso(plan.notice), lastDay: calDateToIso(plan.lastDay), ...(note ? { note } : {}) },
          ip: actor.ip ?? null,
        });
        return { ok: true as const, value: { lastDay: plan.lastDay, notice: plan.notice } };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 15_000, timeout: 20_000 },
    );
  } catch (e) {
    if (isConflict(e)) return { ok: false, error: BUSY_MESSAGE };
    throw e;
  }
}

/** The client changed their mind. Not possible once a final invoice exists, because that month is then already billed in part. */
export async function cancelEnding(mouId: string, actor: Actor): Promise<ServiceResult<{ wasLastDay: Date }>> {
  try {
    return await prisma.$transaction(
      async (tx) => {
        const mou = await tx.mou.findUnique({ where: { id: mouId }, select: { status: true, endDate: true, invoices: { select: { kind: true, number: true } } } });
        if (!mou) return { ok: false as const, error: "This agreement was not found." };
        if (!mou.endDate || !["ACTIVE", "SIGNED"].includes(mou.status)) return { ok: false as const, error: "This agreement is not ending." };
        const final = mou.invoices.find((i) => i.kind === "FINAL");
        if (final) return { ok: false as const, error: `The final invoice ${final.number} has already been made. Void it and ask for help before cancelling the ending.` };
        const updated = await tx.mou.updateMany({
          where: { id: mouId, status: { in: ["ACTIVE", "SIGNED"] }, endDate: { not: null } },
          data: { terminationNoticeAt: null, endDate: null },
        });
        if (updated.count !== 1) return { ok: false as const, error: BUSY_MESSAGE };
        await writeAudit(tx, {
          actor: actor.email, action: "mou.ending_cancelled", entityType: "Mou", entityId: mouId,
          detail: { was: calDateToIso(fromDbDate(mou.endDate)) }, ip: actor.ip ?? null,
        });
        return { ok: true as const, value: { wasLastDay: mou.endDate } };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 15_000, timeout: 20_000 },
    );
  } catch (e) {
    if (isConflict(e)) return { ok: false, error: BUSY_MESSAGE };
    throw e;
  }
}
