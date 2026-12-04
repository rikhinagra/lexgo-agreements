import { describe, expect, it } from "vitest";
import { planEnding, type EndInput, type InvoiceInfo } from "./termination";

const d = (y: number, m: number, day: number) => ({ year: y, month: m, day });
const inv = (over: Partial<InvoiceInfo> = {}): InvoiceInfo => ({
  kind: "MONTHLY", status: "SENT", serviceYear: 2027, serviceMonth: 1, periodStart: d(2027, 1, 1), periodEnd: d(2027, 1, 31), number: "INV-2027-01-001", ...over,
});
const base: EndInput = {
  status: "ACTIVE", billingMode: "ADVANCE", base: 2, changes: [], rateCents: 180000, startDate: d(2026, 12, 2),
  existingEndDate: null, today: d(2027, 1, 10), notice: d(2027, 1, 10),
  invoices: [inv({ serviceYear: 2026, serviceMonth: 12, periodStart: d(2026, 12, 2), periodEnd: d(2026, 12, 31), number: "INV-2026-12-001" }), inv()],
};

describe("planEnding", () => {
  it("the last day is 30 days after the notice, and the last month gets a final part invoice", () => {
    const p = planEnding(base);
    expect(p.ok).toBe(true);
    if (p.ok) {
      expect(p.lastDay).toEqual(d(2027, 2, 9)); // Jan 10 plus 30 days
      expect(p.finalInvoice?.days).toBe(9);
      expect(p.finalInvoice?.daysInMonth).toBe(28);
      expect(p.finalInvoice?.agents).toBe(2);
      expect(p.finalInvoice?.amountCents).toBe(115714); // 2 x 1800 x 9 / 28
      expect(p.lines.join(" ")).toContain("February 9, 2027");
    }
  });
  it("uses the number of assistants working on the first day of the last month", () => {
    const p = planEnding({ ...base, changes: [{ effective: d(2027, 2, 1), agentsAfter: 3 }] });
    expect(p.ok && p.finalInvoice?.agents).toBe(3);
  });
  it("if the last month is already invoiced there is no final invoice and nothing is refunded", () => {
    const p = planEnding({ ...base, notice: d(2026, 12, 20), today: d(2026, 12, 20), invoices: [base.invoices[0]] });
    // last day Jan 19, January not invoiced yet, so a final invoice exists
    expect(p.ok && p.finalInvoice?.days).toBe(19);
    const q = planEnding({ ...base, notice: d(2027, 1, 1), today: d(2027, 1, 10) });
    // last day Jan 31, January is invoiced
    expect(q.ok && q.finalInvoice).toBeNull();
    expect(q.ok && q.lines.join(" ")).toContain("nothing is refunded");
  });
  it("a notice given in the past is fine while the last day has not passed", () => {
    expect(planEnding({ ...base, notice: d(2027, 1, 1) }).ok).toBe(true);
    expect(planEnding({ ...base, notice: d(2026, 12, 11) }).ok).toBe(true); // last day Jan 10, today
    expect(planEnding({ ...base, notice: d(2026, 12, 10) }).ok).toBe(false); // last day Jan 9 has passed
  });
  it("refuses a future notice, a notice before the start, and bad states", () => {
    expect(planEnding({ ...base, notice: d(2027, 1, 11) }).ok).toBe(false);
    expect(planEnding({ ...base, notice: d(2026, 12, 1), today: d(2026, 12, 15) }).ok).toBe(false);
    expect(planEnding({ ...base, status: "TERMINATED" }).ok).toBe(false);
    expect(planEnding({ ...base, status: "DRAFT" }).ok).toBe(false);
    expect(planEnding({ ...base, billingMode: "ARREARS" }).ok).toBe(false);
    expect(planEnding({ ...base, existingEndDate: d(2027, 2, 9) }).ok).toBe(false);
  });
  it("a signed agreement that has not paid can be ended too", () => {
    expect(planEnding({ ...base, status: "SIGNED" }).ok).toBe(true);
  });
  it("refuses when an invoice covers days after the last day, or a draft extra invoice runs past it", () => {
    const march = inv({ serviceMonth: 3, periodStart: d(2027, 3, 1), periodEnd: d(2027, 3, 31), number: "INV-2027-03-001" });
    expect(planEnding({ ...base, invoices: [...base.invoices, march] }).ok).toBe(false);
    // A voided one does not matter.
    expect(planEnding({ ...base, invoices: [...base.invoices, { ...march, status: "VOID" }] }).ok).toBe(true);
    const extra = inv({ kind: "ADJUSTMENT", status: "DRAFT", serviceMonth: 2, periodStart: d(2027, 2, 5), periodEnd: d(2027, 2, 28), number: "INV-2027-02-002" });
    expect(planEnding({ ...base, invoices: [...base.invoices, extra] }).ok).toBe(false);
    expect(planEnding({ ...base, invoices: [...base.invoices, { ...extra, status: "SENT" }] }).ok).toBe(true);
  });
});
