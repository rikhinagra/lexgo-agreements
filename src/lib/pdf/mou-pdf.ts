import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import type { MouDocument } from "../mou-document";

const NAVY = rgb(0x0b / 255, 0x1f / 255, 0x3a / 255);
const SLATE = rgb(0x5b / 255, 0x67 / 255, 0x78 / 255);
const LINE = rgb(0.86, 0.88, 0.91);

const PAGE_W = 595.28; // A4
const PAGE_H = 841.89;
const MARGIN = 54;
const CONTENT_W = PAGE_W - MARGIN * 2;
const LABEL_W = 150;

/**
 * The standard PDF fonts only know Western European letters. Anything else becomes a question mark
 * so the PDF is always made, and curly quotes and dashes are turned into plain ones first.
 */
export function pdfSafe(text: string): string {
  return text
    .replace(/[‘’‛]/g, "'")
    .replace(/[“”‟]/g, '"')
    .replace(/[–—−]/g, "-")
    .replace(/…/g, "...")
    .replace(/[   ]/g, " ")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/[^\x20-\x7E¡-ÿ]/g, "?");
}

/** Splits text into lines that fit the width. A single very long word is cut so it never runs off the page. */
export function wrapText(text: string, font: PDFFont, size: number, width: number): string[] {
  const words = pdfSafe(text).split(" ").filter(Boolean);
  const lines: string[] = [];
  let current = "";
  const fits = (s: string) => font.widthOfTextAtSize(s, size) <= width;
  for (const word of words) {
    let w = word;
    while (!fits(w) && w.length > 1) {
      // cut the word where it stops fitting
      let cut = w.length - 1;
      while (cut > 1 && !fits(w.slice(0, cut))) cut--;
      if (current) { lines.push(current); current = ""; }
      lines.push(w.slice(0, cut));
      w = w.slice(cut);
    }
    const next = current ? `${current} ${w}` : w;
    if (fits(next)) current = next;
    else { lines.push(current); current = w; }
  }
  if (current) lines.push(current);
  return lines.length ? lines : [""];
}

export interface MouPdfInput {
  doc: MouDocument;
  /** The fingerprint saved when the client signed. Shown on every page so the copy can be checked. */
  documentHash: string | null;
  termsVersion: string | null;
  signedAtText: string | null;
}

export async function renderMouPdf(input: MouPdfInput): Promise<Uint8Array> {
  const { doc } = input;
  const pdf = await PDFDocument.create();
  pdf.setTitle(pdfSafe(`${doc.title} - ${doc.signatures.client.company}`));
  pdf.setAuthor("LexGo Solutions");
  pdf.setCreator("LexGo Agreements");
  pdf.setProducer("LexGo Agreements");
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const italic = await pdf.embedFont(StandardFonts.TimesRomanItalic);

  let page: PDFPage = pdf.addPage([PAGE_W, PAGE_H]);
  let y = PAGE_H - MARGIN;

  const newPage = () => {
    page = pdf.addPage([PAGE_W, PAGE_H]);
    y = PAGE_H - MARGIN;
  };
  const need = (height: number) => {
    if (y - height < MARGIN + 24) newPage();
  };

  function text(s: string, opts: { x?: number; size?: number; font?: PDFFont; color?: ReturnType<typeof rgb>; width?: number; gap?: number; lineHeight?: number; center?: boolean }) {
    const size = opts.size ?? 10;
    const font = opts.font ?? regular;
    const width = opts.width ?? CONTENT_W;
    const x0 = opts.x ?? MARGIN;
    const lh = opts.lineHeight ?? size * 1.45;
    for (const line of wrapText(s, font, size, width)) {
      need(lh);
      y -= lh;
      const x = opts.center ? x0 + (width - font.widthOfTextAtSize(line, size)) / 2 : x0;
      page.drawText(line, { x, y: y + (lh - size) / 2, size, font, color: opts.color ?? NAVY });
    }
    y -= opts.gap ?? 0;
  }

  // Header
  text("LEXGO SOLUTIONS", { size: 9, font: bold, color: SLATE, gap: 10 });
  text(doc.title.toUpperCase(), { size: 20, font: bold, center: true });
  text(doc.subtitle, { size: 11, color: SLATE, center: true, gap: 6 });
  page.drawLine({ start: { x: MARGIN, y: y - 4 }, end: { x: PAGE_W - MARGIN, y: y - 4 }, thickness: 0.7, color: LINE });
  y -= 18;
  text(doc.intro, { size: 10, gap: 12 });

  for (const section of doc.sections) {
    // Keep the heading together with the start of its section.
    need(110);
    text(section.heading, { size: 12.5, font: bold, gap: 6 });
    for (const p of section.paragraphs ?? []) text(p, { size: 10, gap: 4 });
    for (const b of section.bullets ?? []) {
      const lines = wrapText(b, regular, 10, CONTENT_W - 16);
      need(14.5);
      page.drawText("-", { x: MARGIN + 4, y: y - 14.5 + 2.2, size: 10, font: bold, color: NAVY });
      text(b, { size: 10, x: MARGIN + 16, width: CONTENT_W - 16, gap: lines.length ? 2 : 0 });
    }
    for (const row of section.rows ?? []) {
      const labelLines = wrapText(row.label, bold, 9.5, LABEL_W - 10);
      const valueLines = wrapText(row.value, regular, 9.5, CONTENT_W - LABEL_W);
      const lh = 13.5;
      const height = Math.max(labelLines.length, valueLines.length) * lh + 8;
      need(Math.min(height, lh * 3 + 8));
      const top = y;
      let ly = top;
      for (const l of labelLines) {
        if (ly - lh < MARGIN + 24) break;
        ly -= lh;
        page.drawText(l, { x: MARGIN, y: ly + 2.5, size: 9.5, font: bold, color: NAVY });
      }
      // The value column may run onto the next page, so it is written line by line.
      const startPage = page;
      let vy = top;
      for (const l of valueLines) {
        if (vy - lh < MARGIN + 24) {
          newPage();
          vy = y;
        }
        vy -= lh;
        page.drawText(l, { x: MARGIN + LABEL_W, y: vy + 2.5, size: 9.5, font: regular, color: SLATE });
      }
      void startPage;
      y = Math.min(ly, vy) - 4;
      page.drawLine({ start: { x: MARGIN, y }, end: { x: PAGE_W - MARGIN, y }, thickness: 0.4, color: LINE });
      y -= 4;
    }
    if (section.note) {
      y -= 2;
      text(section.note, { size: 9, font: italic, color: SLATE, gap: 2 });
    }
    y -= 10;
  }

  // Signatures
  need(150);
  text("6. Signatures", { size: 12.5, font: bold, gap: 8 });
  const boxW = (CONTENT_W - 16) / 2;
  const boxH = 100;
  const boxTop = y;
  const boxes = [
    { x: MARGIN, head: "FOR THE SERVICE PROVIDER", company: doc.signatures.provider.company, name: doc.signatures.provider.name, title: doc.signatures.provider.title, note: null as string | null, signature: false },
    {
      x: MARGIN + boxW + 16,
      head: "FOR THE CLIENT",
      company: doc.signatures.client.company,
      name: doc.signatures.client.name ?? "",
      title: doc.signatures.client.title ?? "",
      note: doc.signatures.client.date ? `Signed ${doc.signatures.client.date}` : null,
      signature: true,
    },
  ];
  for (const b of boxes) {
    page.drawRectangle({ x: b.x, y: boxTop - boxH, width: boxW, height: boxH, color: rgb(0.97, 0.96, 0.93) });
    let by = boxTop - 16;
    page.drawText(b.head, { x: b.x + 12, y: by, size: 8, font: bold, color: SLATE });
    by -= 18;
    const company = wrapText(b.company, bold, 10, boxW - 24)[0];
    page.drawText(company, { x: b.x + 12, y: by, size: 10, font: bold, color: NAVY });
    by -= 18;
    const name = wrapText(b.name, b.signature ? italic : regular, b.signature ? 16 : 10, boxW - 24)[0];
    page.drawText(name, { x: b.x + 12, y: by, size: b.signature ? 16 : 10, font: b.signature ? italic : regular, color: NAVY });
    by -= 15;
    page.drawText(wrapText(b.title, regular, 9.5, boxW - 24)[0], { x: b.x + 12, y: by, size: 9.5, font: regular, color: SLATE });
    if (b.note) {
      by -= 14;
      page.drawText(wrapText(b.note, regular, 9, boxW - 24)[0], { x: b.x + 12, y: by, size: 9, font: regular, color: SLATE });
    }
  }
  y = boxTop - boxH - 16;

  // Proof line, then footer on every page
  const proof = [
    input.termsVersion ? `Terms version ${input.termsVersion}` : null,
    input.documentHash ? `Document fingerprint ${input.documentHash}` : null,
  ].filter(Boolean).join("   ");
  if (proof) text(proof, { size: 7.5, color: SLATE });

  const pages = pdf.getPages();
  pages.forEach((p, i) => {
    const label = `${pdfSafe(doc.signatures.client.company)}  |  Page ${i + 1} of ${pages.length}`;
    p.drawText(label, { x: MARGIN, y: MARGIN - 20, size: 8, font: regular, color: SLATE });
  });

  return pdf.save();
}
