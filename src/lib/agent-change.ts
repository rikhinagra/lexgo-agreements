import {
  addDays, compareCalDate, computeServiceLine, daysInMonth, firstOfMonth, formatCents, yearMonthKey, formatLongDate,
  type CalDate,
} from "./billing";

/** One saved change in the number of assistants. */
export interface ChangeRow {
  effective: CalDate;
  agentsAfter: number;
}

/** A change that is already saved for a later day, and what it becomes when an earlier change is made. */
export interface ShiftedChange {
  effective: CalDate;
  from: number;
  to: number;
}

const same = (a: CalDate, b: CalDate) => compareCalDate(a, b) === 0;
const monthOf = (d: CalDate) => ({ year: d.year, month: d.month });

/**
 * How many assistants are working on a given day. The agreement starts with a number, and each saved change
 * sets a new number from its effective day on.
 */
export function agentsAt(base: number, changes: readonly ChangeRow[], day: CalDate): number {
  let current = base;
  let latest: CalDate | null = null;
  for (const c of changes) {
    if (compareCalDate(c.effective, day) <= 0 && (latest === null || compareCalDate(c.effective, latest) >= 0)) {
      current = c.agentsAfter;
      latest = c.effective;
    }
  }
  return current;
}

/** The first day of a month that a regular invoice bills from. The start month begins on the start date. */
export function billedFrom(month: { year: number; month: number }, startDate: CalDate): CalDate {
  const first = firstOfMonth(month);
  return compareCalDate(startDate, first) > 0 ? startDate : first;
}

export interface PlanInput {
  status: string;
  billingMode: string;
  base: number;
  changes: readonly ChangeRow[];
  rateCents: number;
  startDate: CalDate;
  endDate: CalDate | null;
  today: CalDate;
  /** Months ("2026-12") that already have a regular invoice, in any status. Extra invoices do not count. */
  invoicedMonths: ReadonlySet<string>;
  newAgents: number;
  effective: CalDate;
}

export interface Adjustment {
  month: { year: number; month: number };
  from: CalDate;
  to: CalDate;
  extraAgents: number;
  days: number;
  daysInMonth: number;
  amountCents: number;
}

export type Plan =
  | {
      ok: true;
      kind: "add" | "remove";
      before: number;
      after: number;
      effective: CalDate;
      adjustment: Adjustment | null;
      /** Changes already saved for a later day. Their totals move by the same amount. */
      later: ShiftedChange[];
      /** The full list of changes once this one is saved, with the moved totals. */
      changesAfter: ChangeRow[];
      monthlyAfterCents: number;
      /** Plain sentences for the preview. */
      lines: string[];
    }
  | { ok: false; error: string };

const fail = (error: string): Plan => ({ ok: false, error });

/**
 * Works out what a change in the number of assistants means, or why it cannot be made.
 * Adding: billed from the effective day, at the same rate, as one extra invoice (unless the day is the 1st of a
 * month that has no invoice yet, then the normal monthly invoice already has the new number).
 * Removing: starts on the 1st of a later month, nothing is refunded, and no extra invoice is made.
 */
export function planAgentChange(i: PlanInput): Plan {
  if (i.status !== "ACTIVE") {
    return fail(i.status === "SIGNED" ? "The first invoice must be paid first. Then the agreement is Active and can be changed." : "Only an Active agreement can be changed.");
  }
  if (i.billingMode !== "ADVANCE") return fail("Changing the number of assistants is only built for agreements billed in advance.");
  if (i.endDate) return fail("This agreement is ending, so the number of assistants cannot be changed.");
  if (!Number.isInteger(i.newAgents) || i.newAgents < 1 || i.newAgents > 500) return fail("Enter a number of assistants from 1 to 500.");

  // The list must come in saved order. Changes on the same day keep that order.
  const sorted = [...i.changes].sort((a, b) => compareCalDate(a.effective, b.effective));
  const before = agentsAt(i.base, sorted, i.effective);
  if (i.newAgents === before) return fail(`There are already ${before} assistants on that day. Enter a different number.`);

  // A change on an earlier day moves the totals of the changes already planned for later days by the same amount.
  const delta = i.newAgents - before;
  const later: ShiftedChange[] = [];
  for (const c of sorted) {
    if (compareCalDate(c.effective, i.effective) <= 0) continue;
    const to = c.agentsAfter + delta;
    if (to < 1) return fail(`The change planned for ${formatLongDate(c.effective)} would drop to ${to}. Change that one first.`);
    if (to > 500) return fail("At most 500 assistants.");
    later.push({ effective: c.effective, from: c.agentsAfter, to });
  }
  const shiftedLines = later.map((c) => `The change already planned for ${formatLongDate(c.effective)} moves from ${c.from} to ${c.to} assistants.`);
  const afterList: ChangeRow[] = [
    ...sorted.filter((c) => compareCalDate(c.effective, i.effective) <= 0),
    { effective: i.effective, agentsAfter: i.newAgents },
    ...later.map((c) => ({ effective: c.effective, agentsAfter: c.to })),
  ];

  const firstThisMonth = firstOfMonth(monthOf(i.today));
  if (compareCalDate(i.effective, i.startDate) < 0) return fail("The change cannot start before the agreement started.");
  if (compareCalDate(i.effective, addDays(i.today, 365)) > 0) return fail("Choose a day within the next year.");

  const month = monthOf(i.effective);
  const key = yearMonthKey(month);

  if (i.newAgents > before) {
    if (compareCalDate(i.effective, firstThisMonth) < 0) {
      return fail("Choose a day in this month or later. For an earlier day, edit the invoice by hand.");
    }
    const extra = i.newAgents - before;
    const nextFirst = firstOfMonth({ year: month.month === 12 ? month.year + 1 : month.year, month: month.month === 12 ? 1 : month.month + 1 });
    const monthlyAfterCents = agentsAt(i.base, afterList, nextFirst) * i.rateCents;
    const startsOnFirst = i.effective.day === 1;
    if (startsOnFirst && !i.invoicedMonths.has(key)) {
      return {
        ok: true, kind: "add", before, after: i.newAgents, effective: i.effective, adjustment: null, later, changesAfter: afterList, monthlyAfterCents,
        lines: [
          `From ${formatLongDate(i.effective)} there will be ${i.newAgents} assistants (now ${before}).`,
          `No extra invoice is needed. The invoice for that month will already bill ${i.newAgents} assistants, ${formatCents(i.newAgents * i.rateCents)}.`,
          ...shiftedLines,
        ],
      };
    }
    const line = computeServiceLine({ agents: extra, rateCents: i.rateCents, month, startDate: i.effective });
    const adjustment: Adjustment = {
      month, from: line.periodStart, to: line.periodEnd, extraAgents: extra, days: line.daysBilled,
      daysInMonth: daysInMonth(month.year, month.month), amountCents: line.amountCents,
    };
    return {
      ok: true, kind: "add", before, after: i.newAgents, effective: i.effective, adjustment, later, changesAfter: afterList, monthlyAfterCents,
      lines: [
        `From ${formatLongDate(i.effective)} there will be ${i.newAgents} assistants (now ${before}).`,
        `A new draft invoice is made for the ${extra === 1 ? "extra assistant" : `${extra} extra assistants`} for ${line.daysBilled} of ${adjustment.daysInMonth} days: ${formatCents(line.amountCents)}. You check it, then send it.`,
        ...shiftedLines,
        `From the next monthly invoice, the monthly total is ${formatCents(monthlyAfterCents)}.`,
      ],
    };
  }

  // Removing
  if (!same(i.effective, firstOfMonth(month))) return fail("A smaller number starts on the 1st of a month. Choose the 1st of next month or later.");
  const firstNext = firstOfMonth({ year: firstThisMonth.month === 12 ? firstThisMonth.year + 1 : firstThisMonth.year, month: firstThisMonth.month === 12 ? 1 : firstThisMonth.month + 1 });
  if (compareCalDate(i.effective, firstNext) < 0) {
    return fail("The assistants already paid for this month stay until the month ends, and nothing is refunded. Choose the 1st of next month or later.");
  }
  if (i.invoicedMonths.has(key)) {
    return fail("The invoice for that month already exists. Edit that draft invoice, or choose a later month.");
  }
  const monthlyAfterCents = agentsAt(i.base, afterList, i.effective) * i.rateCents;
  return {
    ok: true, kind: "remove", before, after: i.newAgents, effective: i.effective, adjustment: null, later, changesAfter: afterList, monthlyAfterCents,
    lines: [
      `From ${formatLongDate(i.effective)} there will be ${i.newAgents} assistants (now ${before}).`,
      `Until then nothing changes, and nothing is refunded.`,
      ...shiftedLines,
      `From that month the monthly invoice is ${formatCents(monthlyAfterCents)}.`,
    ],
  };
}

/**
 * The admin says "add 1" or "remove 2". This works out the new total from the number working on that day,
 * so nobody has to do the sum, and a stale screen cannot give a wrong total.
 */
export function resolveNewTotal(
  base: number,
  changes: readonly ChangeRow[],
  mode: "add" | "remove",
  count: number,
  effective: CalDate,
): { ok: true; total: number } | { ok: false; error: string } {
  if (!Number.isInteger(count) || count < 1) return { ok: false, error: "Enter how many, from 1 up." };
  const before = agentsAt(base, changes, effective);
  const total = mode === "add" ? before + count : before - count;
  if (total < 1) return { ok: false, error: `There ${before === 1 ? "is" : "are"} only ${before} on that day, so you cannot remove ${count}. To end the contract, use End contract.` };
  if (total > 500) return { ok: false, error: "At most 500 assistants." };
  return { ok: true, total };
}
