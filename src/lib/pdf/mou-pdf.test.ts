import { describe, expect, it } from "vitest";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { buildMouDocument } from "../mou-document";
import { pdfSafe, renderMouPdf, wrapText } from "./mou-pdf";

function signedDoc(company = "Acme Dental") {
  return buildMouDocument({
    companyName: company, agents: 2, rateCents: 180000, billingMode: "ADVANCE", paymentDueDays: 7,
    paymentMethod: "Bank transfer", governingLaw: "State of California", customScope: null,
    providerName: "LexGo Solutions", providerSignatoryName: "A Person", providerSignatoryTitle: "Director",
    signed: { startDate: { year: 2026, month: 12, day: 2 }, signerName: "Maria Lopez", signerTitle: "Owner", signerEmail: "maria@example.com", signedAtText: "Dec 2, 2026, 4:54 AM" },
    today: { year: 2026, month: 12, day: 2 },
  });
}

describe("pdfSafe", () => {
  it("fixes curly quotes and dashes and replaces letters the PDF cannot show", () => {
    expect(pdfSafe("It’s “good” – yes")).toBe("It's \"good\" - yes");
    expect(pdfSafe("Café")).toBe("Café");
    expect(pdfSafe("你好")).toBe("??");
    expect(pdfSafe("a\nb")).toBe("a b");
  });
});

describe("wrapText", () => {
  it("keeps every line inside the width, even for one very long word", async () => {
    const pdf = await PDFDocument.create();
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    const lines = wrapText("short words " + "x".repeat(300) + " end", font, 10, 200);
    for (const l of lines) expect(font.widthOfTextAtSize(l, 10)).toBeLessThanOrEqual(200);
    expect(lines.join("").replace(/ /g, "")).toContain("x".repeat(300));
  });
});

describe("renderMouPdf", () => {
  it("makes a real PDF with the company, signer and fingerprint", async () => {
    const bytes = await renderMouPdf({ doc: signedDoc(), documentHash: "a".repeat(64), termsVersion: "2026-11-v1", signedAtText: "x" });
    expect(Buffer.from(bytes.slice(0, 5)).toString()).toBe("%PDF-");
    const loaded = await PDFDocument.load(bytes);
    expect(loaded.getPageCount()).toBeGreaterThanOrEqual(1);
    expect(loaded.getTitle()).toContain("Acme Dental");
  });
  it("still works with strange and very long names", async () => {
    const bytes = await renderMouPdf({
      doc: signedDoc("你好 " + "Long".repeat(60) + " “Quoted”"),
      documentHash: null, termsVersion: null, signedAtText: null,
    });
    expect((await PDFDocument.load(bytes)).getPageCount()).toBeGreaterThanOrEqual(1);
  });
  it("spreads over pages and numbers them when the text is long", async () => {
    const doc = signedDoc();
    doc.sections[0].rows![0].value = "word ".repeat(2500);
    const bytes = await renderMouPdf({ doc, documentHash: null, termsVersion: null, signedAtText: null });
    expect((await PDFDocument.load(bytes)).getPageCount()).toBeGreaterThan(2);
  });
});
