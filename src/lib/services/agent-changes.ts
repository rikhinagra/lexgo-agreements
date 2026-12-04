import { createHash } from "node:crypto";
import { Prisma } from "../../generated/prisma/client";
import { agentsAt, planAgentChange, resolveNewTotal, type ChangeRow, type Plan } from "../agent-change";
import { calDateToIso, dueDateFor, formatCents, toBusinessDate, yearMonthKey, type CalDate } from "../billing";
import { prisma } from "../db/client";
import type { AgentChangeInput, AgentRequest } from "../validation/agent-change";
import { writeAudit } from "./audit";
import { reserveNumber } from "./invoices";
import type { ServiceResult } from "./mou";
import { getSettings } from "./settings";

type Actor = { email: string; ip?: string | null };
type Db = Prisma.TransactionClient | typeof prisma;

const toDbDate = (d: CalDate) => new Date(Date.UTC(d.year, d.month - 1, d.day));
const fromDbDate = (d: Date): CalDate => ({ year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() });

export const BUSY_MESSAGE = "Someone else changed this agreement at the same moment. Please review it again.";

/** Two people changing the same agreement at once. The database makes one of them wait or fail, and that is expected. */
function isConflict(e: unknown): boolean {
  if (!(e instanceof Prisma.PrismaClientKnownRequestError)) return false;
  return e.code === "P2034" || e.code === "P2002" || (e.code === "P2010" && /40001|could not serialize/i.test(e.message));
}

async function loadFor(db: Db, mouId: string, input: AgentChangeInput, now: Date) {
  const mou = await db.mou.findUnique({
    where: { id: mouId },
    select: {
      id: true, status: true, billingMode: true, agents: true, rateCents: true, startDate: true, endDate: true,
      paymentDueDays: true, isTest: true,
      changes: { select: { id: true, effectiveDate: true, agentsAfter: true }, orderBy: [{ effectiveDate: "asc" }, { createdAt: "asc" }] },
      invoices: { select: { serviceYear: true, serviceMonth: true, kind: true } },
    },
  });
  if (!mou || !mou.startDate) return null;
  const settings = await getSettings();
  const today = toBusinessDate(now, settings.businessTimezone);
  const changes: ChangeRow[] = mou.changes.map((c) => ({ effective: fromDbDate(c.effectiveDate), agentsAfter: c.agentsAfter }));
  const plan = planAgentChange({
    status: mou.status,
    billingMode: mou.billingMode,
    base: mou.agents,
    changes,
    rateCents: mou.rateCents,
    startDate: fromDbDate(mou.startDate),
    endDate: mou.endDate ? fromDbDate(mou.endDate) : null,
    today,
    invoicedMonths: new Set(mou.invoices.filter((i) => i.kind !== "ADJUSTMENT").map((i) => yearMonthKey({ year: i.serviceYear, month: i.serviceMonth }))),
    newAgents: input.agents,
    effective: input.effective,
  });
  return { mou, today, plan };
}

/** A short code for what the admin was shown. If the numbers change before Confirm, it no longer matches. */
function fingerprint(plan: Extract<Plan, { ok: true }>): string {
  const a = plan.adjustment;
  return createHash("sha256")
    .update(JSON.stringify([plan.kind, plan.before, plan.after, calDateToIso(plan.effective), a && [a.extraAgents, a.days, a.amountCents, calDateToIso(a.from), calDateToIso(a.to)], plan.later.map((c) => [calDateToIso(c.effective), c.from, c.to]), plan.monthlyAfterCents]))
    .digest("hex")
    .slice(0, 20);
}

export type Preview = { plan: Extract<Plan, { ok: true }>; check: string };

/** What a change would do. Nothing is saved. */
export async function previewAgentChange(mouId: string, input: AgentChangeInput, now = new Date()): Promise<ServiceResult<Preview>> {
  const state = await loadFor(prisma, mouId, input, now);
  if (!state) return { ok: false, error: "This agreement was not found." };
  if (!state.plan.ok) return { ok: false, error: state.plan.error };
  return { ok: true, value: { plan: state.plan, check: fingerprint(state.plan) } };
}

/**
 * The admin has seen the preview and confirms. Everything is worked out again from the saved data, and the
 * change is saved only if it still matches what the admin was shown. The extra invoice is made as a DRAFT.
 */
export async function applyAgentChange(
  mouId: string,
  input: AgentChangeInput,
  check: string,
  actor: Actor,
  now = new Date(),
): Promise<ServiceResult<{ invoiceNumber: string | null; invoiceId: string | null }>> {
  try {
    return await prisma.$transaction(
      async (tx) => {
        const state = await loadFor(tx, mouId, input, now);
        if (!state) return { ok: false as const, error: "This agreement was not found." };
        if (!state.plan.ok) return { ok: false as const, error: state.plan.error };
        const plan = state.plan;
        if (fingerprint(plan) !== check) {
          return { ok: false as const, error: "The numbers changed since you reviewed them. Please review again." };
        }

        // Changes already planned for later days move by the same amount, so the totals stay true.
        for (const c of plan.later) {
          const row = state.mou.changes.find((r) => calDateToIso(fromDbDate(r.effectiveDate)) === calDateToIso(c.effective) && r.agentsAfter === c.from);
          if (!row) return { ok: false as const, error: BUSY_MESSAGE };
          await tx.agentChange.update({ where: { id: row.id }, data: { agentsAfter: c.to } });
        }

        const change = await tx.agentChange.create({
          data: { mouId, effectiveDate: toDbDate(plan.effective), agentsAfter: plan.after, note: input.note, createdBy: actor.email },
        });

        let invoiceNumber: string | null = null;
        let invoiceId: string | null = null;
        const adj = plan.adjustment;
        if (adj && adj.amountCents > 0) {
          const number = await reserveNumber(tx, adj.month.year, adj.month.month);
          const inv = await tx.invoice.create({
            data: {
              number,
              mouId,
              kind: "ADJUSTMENT",
              status: "DRAFT",
              isTest: state.mou.isTest,
              serviceYear: adj.month.year,
              serviceMonth: adj.month.month,
              periodStart: toDbDate(adj.from),
              periodEnd: toDbDate(adj.to),
              daysBilled: adj.days,
              daysInMonth: adj.daysInMonth,
              agents: adj.extraAgents,
              rateCents: state.mou.rateCents,
              amountCents: adj.amountCents,
              issueDate: toDbDate(state.today),
              dueDate: toDbDate(dueDateFor(state.today, state.mou.paymentDueDays)),
              changeId: change.id,
            },
          });
          invoiceNumber = number;
          invoiceId = inv.id;
        }

        await writeAudit(tx, {
          actor: actor.email,
          action: "agents.changed",
          entityType: "Mou",
          entityId: mouId,
          detail: {
            from: plan.before,
            to: plan.after,
            effective: calDateToIso(plan.effective),
            ...(invoiceNumber && adj ? { invoice: invoiceNumber, amount: formatCents(adj.amountCents) } : {}),
            ...(input.note ? { note: input.note } : {}),
            ...(plan.later.length ? { movedLater: plan.later.map((c) => `${calDateToIso(c.effective)}: ${c.from} to ${c.to}`).join("; ") } : {}),
          },
          ip: actor.ip ?? null,
        });
        return { ok: true as const, value: { invoiceNumber, invoiceId } };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 15_000, timeout: 20_000 },
    );
  } catch (e) {
    if (isConflict(e)) return { ok: false, error: BUSY_MESSAGE };
    throw e;
  }
}

/** The assistants working today, and the saved changes, for display. */
export async function getAgentTimeline(mouId: string, now = new Date()) {
  const mou = await prisma.mou.findUnique({
    where: { id: mouId },
    select: { agents: true, changes: { orderBy: [{ effectiveDate: "asc" }, { createdAt: "asc" }], include: { invoice: { select: { id: true, number: true, amountCents: true } } } } },
  });
  if (!mou) return null;
  const settings = await getSettings();
  const today = toBusinessDate(now, settings.businessTimezone);
  const rows: ChangeRow[] = mou.changes.map((c) => ({ effective: fromDbDate(c.effectiveDate), agentsAfter: c.agentsAfter }));
  return { initial: mou.agents, today, current: agentsAt(mou.agents, rows, today), changes: mou.changes };
}

/** Turns "add 1" or "remove 2" into the new total, using the saved numbers. */
export async function resolveAgentRequest(mouId: string, req: AgentRequest): Promise<ServiceResult<AgentChangeInput>> {
  const mou = await prisma.mou.findUnique({
    where: { id: mouId },
    select: { agents: true, changes: { select: { effectiveDate: true, agentsAfter: true }, orderBy: [{ effectiveDate: "asc" }, { createdAt: "asc" }] } },
  });
  if (!mou) return { ok: false, error: "This agreement was not found." };
  const rows: ChangeRow[] = mou.changes.map((c) => ({ effective: fromDbDate(c.effectiveDate), agentsAfter: c.agentsAfter }));
  const r = resolveNewTotal(mou.agents, rows, req.mode, req.count, req.effective);
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, value: { agents: r.total, effective: req.effective, note: req.note } };
}
