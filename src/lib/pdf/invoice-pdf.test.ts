import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { renderInvoicePdf, type InvoicePdfInput } from "./invoice-pdf";

const base: InvoicePdfInput = {
  number: "INV-2026-12-001", issued: "Dec 2, 2026", due: "Dec 9, 2026", company: "Sunrise Dental Clinic", attention: "Maria Lopez",
  email: "maria@example.com", description: "Virtual Assistant Services", detail: "Dec 2, 2026 to Dec 31, 2026, 30 of 31 days",
  qty: "2", period: "30 of 31 days", rate: "$1,800.00", total: "$3,483.87", tax: "$0.00", paymentMethod: "Bank transfer",
};

describe("renderInvoicePdf", () => {
  it("makes a one page PDF titled with the number", async () => {
    const bytes = await renderInvoicePdf(base);
    expect(Buffer.from(bytes.slice(0, 5)).toString()).toBe("%PDF-");
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(1);
    expect(doc.getTitle()).toBe("Invoice INV-2026-12-001");
  });
  it("copes with no attention line, no payment method, odd letters and very long names", async () => {
    const bytes = await renderInvoicePdf({
      ...base, attention: null, paymentMethod: null,
      company: "你好 " + "Long".repeat(80), email: "a".repeat(120) + "@example.com", detail: "x ".repeat(80),
    });
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(1);
  });
});
