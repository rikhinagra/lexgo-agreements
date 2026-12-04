import { describe, expect, it } from "vitest";
import { invoiceView } from "./invoice-view";

const d = (iso: string) => new Date(`${iso}T00:00:00Z`);
const base = {
  serviceYear: 2026, serviceMonth: 11, periodStart: d("2026-11-01"), periodEnd: d("2026-11-30"), daysBilled: 30, daysInMonth: 30,
  agents: 2, rateCents: 160000, amountCents: 320000, issueDate: d("2026-12-01"), dueDate: d("2026-12-01"),
};

describe("invoiceView", () => {
  it("matches the Spectrum sample for a full month due on receipt", () => {
    const v = invoiceView(base);
    expect(v.detail).toBe("Full Month of November");
    expect(v.period).toBe("Full Month");
    expect(v.qty).toBe("2");
    expect(v.rate).toBe("$1,600.00");
    expect(v.total).toBe("$3,200.00");
    expect(v.tax).toBe("$0.00");
    expect(v.issued).toBe("Dec 1, 2026");
    expect(v.due).toBe("Due Upon Receipt");
  });
  it("shows the days for a part month and a real due date", () => {
    const v = invoiceView({ ...base, serviceMonth: 12, periodStart: d("2026-12-02"), periodEnd: d("2026-12-31"), daysBilled: 30, daysInMonth: 31, dueDate: d("2026-12-09"), issueDate: d("2026-12-02") });
    expect(v.period).toBe("30 of 31 days");
    expect(v.detail).toBe("Dec 2, 2026 to Dec 31, 2026, 30 of 31 days");
    expect(v.due).toBe("Dec 9, 2026");
  });
  it("names the extra invoice for added assistants", () => {
    const v = invoiceView({ ...base, kind: "ADJUSTMENT", serviceMonth: 1, periodStart: d("2027-01-16"), periodEnd: d("2027-01-31"), daysBilled: 16, daysInMonth: 31, agents: 1, amountCents: 92903 });
    expect(v.description).toBe("Additional Virtual Assistant Services");
    expect(v.detail).toBe("Added in January, Jan 16, 2027 to Jan 31, 2027, 16 of 31 days");
    expect(v.period).toBe("16 of 31 days");
  });
});
