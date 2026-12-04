import { describe, expect, it } from "vitest";
import { agentsAt, billedFrom, planAgentChange, resolveNewTotal, type ChangeRow, type PlanInput } from "./agent-change";
import { addDays, compareCalDate, type CalDate } from "./billing";

const d = (y: number, m: number, day: number) => ({ year: y, month: m, day });

describe("agentsAt", () => {
  const changes = [
    { effective: d(2027, 1, 16), agentsAfter: 3 },
    { effective: d(2027, 3, 1), agentsAfter: 2 },
  ];
  it("starts with the first number and follows each change from its day", () => {
    expect(agentsAt(2, changes, d(2027, 1, 15))).toBe(2);
    expect(agentsAt(2, changes, d(2027, 1, 16))).toBe(3);
    expect(agentsAt(2, changes, d(2027, 2, 28))).toBe(3);
    expect(agentsAt(2, changes, d(2027, 3, 1))).toBe(2);
    expect(agentsAt(2, changes, d(2030, 1, 1))).toBe(2);
  });
  it("does not depend on the order of the list", () => {
    expect(agentsAt(2, [...changes].reverse(), d(2027, 2, 1))).toBe(3);
  });
  it("is just the first number when there are no changes", () => {
    expect(agentsAt(5, [], d(2027, 1, 1))).toBe(5);
  });
});

describe("billedFrom", () => {
  it("is the start day in the start month and the 1st after that", () => {
    expect(billedFrom({ year: 2026, month: 12 }, d(2026, 12, 2))).toEqual(d(2026, 12, 2));
    expect(billedFrom({ year: 2027, month: 1 }, d(2026, 12, 2))).toEqual(d(2027, 1, 1));
  });
});

const base: PlanInput = {
  status: "ACTIVE", billingMode: "ADVANCE", base: 2, changes: [], rateCents: 180000,
  startDate: d(2026, 12, 2), endDate: null, today: d(2027, 1, 10),
  invoicedMonths: new Set(["2026-12", "2027-01"]), newAgents: 3, effective: d(2027, 1, 16),
};

describe("planAgentChange: adding", () => {
  it("adds from the middle of a month and prices the extra days", () => {
    const p = planAgentChange(base);
    expect(p.ok).toBe(true);
    if (p.ok) {
      expect(p.kind).toBe("add");
      expect(p.before).toBe(2);
      expect(p.adjustment?.days).toBe(16);
      expect(p.adjustment?.daysInMonth).toBe(31);
      expect(p.adjustment?.extraAgents).toBe(1);
      expect(p.adjustment?.amountCents).toBe(92903); // 1800 x 16 / 31
      expect(p.monthlyAfterCents).toBe(540000);
    }
  });
  it("two extra people are priced together", () => {
    const p = planAgentChange({ ...base, newAgents: 4 });
    expect(p.ok && p.adjustment?.amountCents).toBe(185806); // 2 x 1800 x 16 / 31
  });
  it("adding on the 1st of a month with no invoice yet needs no extra invoice", () => {
    const p = planAgentChange({ ...base, effective: d(2027, 2, 1) });
    expect(p.ok && p.adjustment).toBeNull();
  });
  it("adding on the 1st of a month that already has an invoice makes an extra invoice for the full month", () => {
    const p = planAgentChange({ ...base, effective: d(2027, 1, 1), today: d(2027, 1, 10) });
    expect(p.ok && p.adjustment?.amountCents).toBe(180000);
  });
  it("a future month in the middle gets an extra invoice for the days left in that month", () => {
    const p = planAgentChange({ ...base, effective: d(2027, 2, 10) });
    expect(p.ok && p.adjustment?.days).toBe(19);
  });
  it("refuses a day before this month, before the start, or too far ahead", () => {
    expect(planAgentChange({ ...base, effective: d(2026, 12, 20) }).ok).toBe(false);
    expect(planAgentChange({ ...base, effective: d(2028, 3, 1) }).ok).toBe(false);
    expect(planAgentChange({ ...base, startDate: d(2027, 1, 12), effective: d(2027, 1, 11) }).ok).toBe(false);
  });
});

describe("planAgentChange: removing", () => {
  it("starts on the 1st of next month with no refund and no extra invoice", () => {
    const p = planAgentChange({ ...base, newAgents: 1, effective: d(2027, 2, 1) });
    expect(p.ok).toBe(true);
    if (p.ok) {
      expect(p.kind).toBe("remove");
      expect(p.adjustment).toBeNull();
      expect(p.monthlyAfterCents).toBe(180000);
    }
  });
  it("refuses a day that is not the 1st, this month, or a month that already has an invoice", () => {
    expect(planAgentChange({ ...base, newAgents: 1, effective: d(2027, 2, 15) }).ok).toBe(false);
    expect(planAgentChange({ ...base, newAgents: 1, effective: d(2027, 1, 1), invoicedMonths: new Set() }).ok).toBe(false);
    const p = planAgentChange({ ...base, newAgents: 1, effective: d(2027, 2, 1), invoicedMonths: new Set(["2027-02"]) });
    expect(p.ok).toBe(false);
  });
  it("works across the end of the year", () => {
    const p = planAgentChange({ ...base, today: d(2027, 12, 10), invoicedMonths: new Set(), newAgents: 1, effective: d(2028, 1, 1) });
    expect(p.ok).toBe(true);
    expect(planAgentChange({ ...base, today: d(2027, 12, 10), invoicedMonths: new Set(), newAgents: 1, effective: d(2027, 12, 1) }).ok).toBe(false);
  });
});

describe("planAgentChange: rules", () => {
  it("only an Active agreement billed in advance, and not one that is ending", () => {
    expect(planAgentChange({ ...base, status: "SIGNED" }).ok).toBe(false);
    expect(planAgentChange({ ...base, status: "TERMINATED" }).ok).toBe(false);
    expect(planAgentChange({ ...base, billingMode: "ARREARS" }).ok).toBe(false);
    expect(planAgentChange({ ...base, endDate: d(2027, 2, 9) }).ok).toBe(false);
  });
  it("refuses the same number and a silly number", () => {
    expect(planAgentChange({ ...base, newAgents: 2 }).ok).toBe(false);
    expect(planAgentChange({ ...base, newAgents: 0 }).ok).toBe(false);
    expect(planAgentChange({ ...base, newAgents: 501 }).ok).toBe(false);
    expect(planAgentChange({ ...base, newAgents: 1.5 }).ok).toBe(false);
  });
  it("compares with the number in force on that day, not the first number", () => {
    const withChange = { ...base, changes: [{ effective: d(2027, 1, 12), agentsAfter: 3 }], newAgents: 3, effective: d(2027, 1, 25) };
    expect(planAgentChange(withChange).ok).toBe(false); // already 3
    const p = planAgentChange({ ...withChange, newAgents: 4 });
    expect(p.ok && p.before).toBe(3);
  });
});

describe("resolveNewTotal", () => {
  const changes = [{ effective: d(2027, 1, 12), agentsAfter: 3 }];
  it("adds to and removes from the number working on that day", () => {
    expect(resolveNewTotal(2, [], "add", 1, d(2027, 1, 5))).toEqual({ ok: true, total: 3 });
    expect(resolveNewTotal(2, [], "remove", 1, d(2027, 2, 1))).toEqual({ ok: true, total: 1 });
    expect(resolveNewTotal(2, changes, "add", 2, d(2027, 1, 20))).toEqual({ ok: true, total: 5 });
    expect(resolveNewTotal(2, changes, "remove", 1, d(2027, 2, 1))).toEqual({ ok: true, total: 2 });
  });
  it("refuses removing everyone or more than there are, and silly counts", () => {
    expect(resolveNewTotal(2, [], "remove", 2, d(2027, 2, 1)).ok).toBe(false);
    expect(resolveNewTotal(2, [], "remove", 5, d(2027, 2, 1)).ok).toBe(false);
    expect(resolveNewTotal(2, [], "add", 0, d(2027, 2, 1)).ok).toBe(false);
    expect(resolveNewTotal(2, [], "add", 1.5, d(2027, 2, 1)).ok).toBe(false);
    expect(resolveNewTotal(499, [], "add", 2, d(2027, 2, 1)).ok).toBe(false);
  });
});

describe("planAgentChange: changes made out of order", () => {
  // The client has 2 now. One was added today and a drop to 1 is planned for Feb 1.
  const withPlanned: PlanInput = {
    ...base,
    changes: [{ effective: d(2027, 1, 10), agentsAfter: 3 }, { effective: d(2027, 2, 1), agentsAfter: 2 }],
    newAgents: 4,
    effective: d(2027, 1, 10),
    invoicedMonths: new Set(["2026-12", "2027-01"]),
  };
  it("a second change on the same day follows the first one", () => {
    const p = planAgentChange(withPlanned);
    expect(p.ok).toBe(true);
    if (p.ok) {
      expect(p.before).toBe(3);
      expect(p.after).toBe(4);
      expect(p.adjustment?.extraAgents).toBe(1);
    }
  });
  it("moves a change planned for a later day by the same amount, and says so", () => {
    const p = planAgentChange(withPlanned);
    expect(p.ok && p.later).toEqual([{ effective: d(2027, 2, 1), from: 2, to: 3 }]);
    expect(p.ok && p.lines.join(" ")).toContain("moves from 2 to 3");
    // The monthly total from next month is worked out with the moved number: 3 assistants from Feb 1.
    expect(p.ok && p.monthlyAfterCents).toBe(540000);
  });
  it("adding on an earlier day than a planned change is allowed", () => {
    const p = planAgentChange({ ...base, changes: [{ effective: d(2027, 2, 1), agentsAfter: 1 }], newAgents: 3, effective: d(2027, 1, 16) });
    expect(p.ok).toBe(true);
    expect(p.ok && p.later).toEqual([{ effective: d(2027, 2, 1), from: 1, to: 2 }]);
  });
  it("refuses a change that would push a planned change below 1", () => {
    // 3 assistants now, a drop to 1 on Feb 1. Removing 2 on Feb 1 first would make that planned change -1.
    const p = planAgentChange({
      ...base, base: 3, changes: [{ effective: d(2027, 3, 1), agentsAfter: 1 }], newAgents: 1, effective: d(2027, 2, 1), invoicedMonths: new Set(["2027-01"]),
    });
    expect(p.ok).toBe(false);
    expect(!p.ok && p.error).toContain("would drop");
  });
});

describe("the exact case from the live test", () => {
  // Started with 1. Added 1 today (Dec 3). Removed 1 from Jan 1. Then added 1 more today.
  const today = d(2026, 12, 3);
  const common = { status: "ACTIVE", billingMode: "ADVANCE", base: 1, rateCents: 180000, startDate: d(2026, 12, 1), endDate: null, today, invoicedMonths: new Set(["2026-12"]) };
  it("December has 3 assistants and January has 2", () => {
    const first = planAgentChange({ ...common, changes: [], newAgents: 2, effective: today });
    if (!first.ok) throw new Error(first.error);
    const second = planAgentChange({ ...common, changes: first.changesAfter, newAgents: 1, effective: d(2027, 1, 1) });
    if (!second.ok) throw new Error(second.error);
    expect(second.before).toBe(2);
    const third = planAgentChange({ ...common, changes: second.changesAfter, newAgents: 3, effective: today });
    if (!third.ok) throw new Error(third.error);
    expect(third.before).toBe(2);
    expect(third.adjustment?.extraAgents).toBe(1);
    expect(third.later).toEqual([{ effective: d(2027, 1, 1), from: 1, to: 2 }]);
    const list = third.changesAfter;
    expect(agentsAt(1, list, d(2026, 12, 2))).toBe(1);
    expect(agentsAt(1, list, d(2026, 12, 3))).toBe(3);
    expect(agentsAt(1, list, d(2026, 12, 31))).toBe(3);
    expect(agentsAt(1, list, d(2027, 1, 1))).toBe(2);
    expect(agentsAt(1, list, d(2027, 6, 1))).toBe(2);
  });
});

describe("any order of changes always adds up (compared with a plain day by day sum)", () => {
  // A small seeded random generator, so a failure can be repeated.
  const rng = (seed: number) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const today = d(2026, 12, 3);
  const days: CalDate[] = [];
  for (let n = 0, day = d(2026, 12, 1); n < 150; n++, day = addDays(day, 1)) days.push(day);

  it("500 random runs of up to 10 changes", () => {
    let accepted = 0;
    let moved = 0;
    for (let seed = 1; seed <= 500; seed++) {
      const next = rng(seed);
      let changes: ChangeRow[] = [];
      // The plain model: how many assistants on each day, changed by simple adding and subtracting.
      const model = new Map<string, number>(days.map((x) => [`${x.year}-${x.month}-${x.day}`, 1]));
      for (let step = 0; step < 10; step++) {
        const mode = next() < 0.6 ? "add" : "remove";
        const count = 1 + Math.floor(next() * 2);
        const effective = addDays(today, Math.floor(next() * 120));
        // Try the first of the month too, because removals need it.
        const day = next() < 0.4 ? { ...effective, day: 1 } : effective;
        const before = agentsAt(1, changes, day);
        const total = mode === "add" ? before + count : before - count;
        if (total < 1) continue;
        const plan = planAgentChange({
          status: "ACTIVE", billingMode: "ADVANCE", base: 1, changes, rateCents: 180000, startDate: d(2026, 12, 1),
          endDate: null, today, invoicedMonths: new Set(["2026-12"]), newAgents: total, effective: day,
        });
        if (!plan.ok) continue; // refused: nothing may change
        changes = plan.changesAfter;
        accepted += 1;
        if (plan.later.length > 0) moved += 1;
        const delta = mode === "add" ? count : -count;
        for (const x of days) if (compareCalDate(x, day) >= 0) model.set(`${x.year}-${x.month}-${x.day}`, model.get(`${x.year}-${x.month}-${x.day}`)! + delta);
        for (const x of days) {
          const got = agentsAt(1, changes, x);
          expect(got, `seed ${seed} step ${step} day ${x.year}-${x.month}-${x.day}`).toBe(model.get(`${x.year}-${x.month}-${x.day}`));
          expect(got).toBeGreaterThanOrEqual(1);
        }
      }
    }
    // Make sure the test really did work: many changes were saved, and many moved a planned change.
    expect(accepted).toBeGreaterThan(1000);
    expect(moved).toBeGreaterThan(100);
  });
});
