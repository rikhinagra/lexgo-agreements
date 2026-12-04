import { describe, expect, it } from "vitest";
import { agentsAt, billedFrom, planAgentChange, resolveNewTotal, type PlanInput } from "./agent-change";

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
  it("refuses the same number, a silly number, and a change on or before an earlier change", () => {
    expect(planAgentChange({ ...base, newAgents: 2 }).ok).toBe(false);
    expect(planAgentChange({ ...base, newAgents: 0 }).ok).toBe(false);
    expect(planAgentChange({ ...base, newAgents: 501 }).ok).toBe(false);
    expect(planAgentChange({ ...base, newAgents: 1.5 }).ok).toBe(false);
    const withChange = { ...base, changes: [{ effective: d(2027, 1, 20), agentsAfter: 3 }], newAgents: 4 };
    expect(planAgentChange({ ...withChange, effective: d(2027, 1, 20) }).ok).toBe(false);
    expect(planAgentChange({ ...withChange, effective: d(2027, 1, 18) }).ok).toBe(false);
    expect(planAgentChange({ ...withChange, effective: d(2027, 1, 25) }).ok).toBe(true);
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
