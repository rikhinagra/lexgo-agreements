import { describe, expect, it } from "vitest";
import { parseInvoiceEdit } from "./invoice";

const dec = { year: 2026, month: 12 };
const good = { agents: "2", rate: "1800", periodStart: "2026-12-02", periodEnd: "2026-12-31", issueDate: "2026-12-02", dueDate: "2026-12-09" };

describe("parseInvoiceEdit", () => {
  it("accepts a good form", () => {
    const r = parseInvoiceEdit(good, dec);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.agents).toBe(2);
      expect(r.value.rate).toBe(180000);
      expect(r.value.periodStart).toEqual({ year: 2026, month: 12, day: 2 });
    }
  });
  it("accepts a due date on the invoice date", () => {
    expect(parseInvoiceEdit({ ...good, dueDate: "2026-12-02" }, dec).ok).toBe(true);
  });
  it("refuses people and rates that are out of range", () => {
    expect(parseInvoiceEdit({ ...good, agents: "0" }, dec).ok).toBe(false);
    expect(parseInvoiceEdit({ ...good, agents: "1.5" }, dec).ok).toBe(false);
    expect(parseInvoiceEdit({ ...good, agents: "501" }, dec).ok).toBe(false);
    expect(parseInvoiceEdit({ ...good, rate: "0.5" }, dec).ok).toBe(false);
    expect(parseInvoiceEdit({ ...good, rate: "abc" }, dec).ok).toBe(false);
  });
  it("refuses days outside the invoice month or in the wrong order", () => {
    const a = parseInvoiceEdit({ ...good, periodStart: "2026-11-30" }, dec);
    expect(!a.ok && a.fieldErrors.periodStart).toBeTruthy();
    const b = parseInvoiceEdit({ ...good, periodEnd: "2027-01-01" }, dec);
    expect(!b.ok && b.fieldErrors.periodEnd).toBeTruthy();
    const c = parseInvoiceEdit({ ...good, periodStart: "2026-12-20", periodEnd: "2026-12-10" }, dec);
    expect(!c.ok && c.fieldErrors.periodEnd).toBeTruthy();
  });
  it("refuses a due date before the invoice date and bad dates", () => {
    const a = parseInvoiceEdit({ ...good, dueDate: "2026-12-01" }, dec);
    expect(!a.ok && a.fieldErrors.dueDate).toBeTruthy();
    expect(parseInvoiceEdit({ ...good, issueDate: "2026-02-31" }, dec).ok).toBe(false);
    expect(parseInvoiceEdit({ ...good, issueDate: "" }, dec).ok).toBe(false);
    expect(parseInvoiceEdit({ ...good, issueDate: "12/02/2026" }, dec).ok).toBe(false);
  });
});
