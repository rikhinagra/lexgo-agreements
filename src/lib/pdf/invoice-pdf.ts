import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { pdfSafe, wrapText } from "./mou-pdf";

const BLUE = rgb(0x1f / 255, 0x3a / 255, 0x63 / 255);
const INK = rgb(0.07, 0.07, 0.09);
const GREY = rgb(0.38, 0.4, 0.45);
const TINT = rgb(0.945, 0.961, 0.98);
const RULE = rgb(0.86, 0.88, 0.91);

const PAGE_W = 595.28; // A4
const PAGE_H = 841.89;
const M = 50;
const W = PAGE_W - M * 2;

export interface InvoicePdfInput {
  number: string;
  issued: string;
  due: string;
  company: string;
  attention: string | null;
  email: string;
  description: string;
  detail: string;
  qty: string;
  period: string;
  rate: string;
  total: string;
  tax: string;
  paymentMethod: string | null;
}

/** A one page invoice laid out like the invoices the business already sends. */
export async function renderInvoicePdf(i: InvoicePdfInput): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(pdfSafe(`Invoice ${i.number}`));
  pdf.setAuthor("LexGo Solutions");
  pdf.setCreator("LexGo Agreements");
  pdf.setProducer("LexGo Agreements");
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const page: PDFPage = pdf.addPage([PAGE_W, PAGE_H]);

  const draw = (s: string, x: number, y: number, size: number, font: PDFFont, color = INK) =>
    page.drawText(pdfSafe(s), { x, y, size, font, color });
  const right = (s: string, xRight: number, y: number, size: number, font: PDFFont, color = INK) => {
    const t = pdfSafe(s);
    page.drawText(t, { x: xRight - font.widthOfTextAtSize(t, size), y, size, font, color });
  };
  const lines = (s: string, font: PDFFont, size: number, width: number) => wrapText(s, font, size, width);

  let y = PAGE_H - M - 30;
  draw("INVOICE", M, y, 30, bold, BLUE);

  // Number, date and due date
  y -= 52;
  const cols = [M, M + W / 3, M + (2 * W) / 3];
  const heads = ["INVOICE NUMBER", "INVOICE DATE", "PAYMENT DUE"];
  const vals = [i.number, i.issued, i.due];
  heads.forEach((h, n) => draw(h, cols[n], y, 8.5, bold, GREY));
  vals.forEach((v, n) => {
    const l = lines(v, bold, 11, W / 3 - 10)[0];
    draw(l, cols[n], y - 18, 11, bold);
  });

  // Billed to
  y -= 62;
  draw("BILLED TO", M, y, 8.5, bold, GREY);
  y -= 18;
  for (const l of lines(i.company, bold, 11.5, W)) { draw(l, M, y, 11.5, bold); y -= 15; }
  if (i.attention) for (const l of lines(`Attention: ${i.attention}`, regular, 10.5, W)) { draw(l, M, y, 10.5, regular); y -= 14; }
  for (const l of lines(i.email, regular, 10.5, W)) { draw(l, M, y, 10.5, regular); y -= 14; }

  // Table header
  y -= 24;
  const headH = 38;
  page.drawRectangle({ x: M, y: y - headH, width: W, height: headH, color: BLUE });
  const cDesc = M + 10;
  const cQty = M + W * 0.50;
  const cPer = M + W * 0.67;
  const cRate = M + W * 0.84;
  const cTot = M + W - 10;
  const white = rgb(1, 1, 1);
  draw("Description", cDesc, y - 23, 9.5, bold, white);
  right("Qty", cQty, y - 17, 9.5, bold, white);
  right("(People)", cQty, y - 29, 9.5, bold, white);
  right("Billing Period", cPer, y - 23, 9.5, bold, white);
  right("Monthly Rate /", cRate, y - 17, 9.5, bold, white);
  right("Person", cRate, y - 29, 9.5, bold, white);
  right("Total Amount", cTot, y - 23, 9.5, bold, white);

  // The one line item
  const detailLines = lines(`(${i.detail})`, regular, 8.5, W * 0.40);
  const rowH = Math.max(46, 30 + detailLines.length * 11);
  const rowTop = y - headH;
  page.drawRectangle({ x: M, y: rowTop - rowH, width: W, height: rowH, color: TINT });
  const textY = rowTop - 24;
  draw(i.description, cDesc, textY, 10.5, regular);
  detailLines.forEach((l, n) => draw(l, cDesc, textY - 13 - n * 11, 8.5, regular, GREY));
  right(i.qty, cQty, textY, 10.5, regular);
  right(i.period, cPer, textY, 10.5, regular);
  right(i.rate, cRate, textY, 10.5, regular);
  right(i.total, cTot, textY, 10.5, regular);
  page.drawLine({ start: { x: M, y: rowTop - rowH }, end: { x: M + W, y: rowTop - rowH }, thickness: 0.6, color: RULE });

  // Totals
  y = rowTop - rowH - 30;
  const lab = M + W * 0.62;
  right("Subtotal", lab + 70, y, 10.5, regular);
  right(i.total, cTot, y, 10.5, regular);
  y -= 20;
  right("Tax / Fees", lab + 70, y, 10.5, regular);
  right(i.tax, cTot, y, 10.5, regular);
  y -= 12;
  page.drawLine({ start: { x: M + W * 0.55, y }, end: { x: M + W, y }, thickness: 1, color: BLUE });
  y -= 22;
  right("TOTAL AMOUNT DUE", lab + 70, y, 11, bold);
  right(i.total, cTot, y, 11, bold);

  if (i.paymentMethod) {
    y -= 50;
    draw("PAYMENT METHOD", M, y, 8.5, bold, GREY);
    y -= 16;
    for (const l of lines(i.paymentMethod, regular, 10.5, W)) { draw(l, M, y, 10.5, regular); y -= 14; }
  }

  draw("LexGo Solutions", M, M - 10, 8.5, regular, GREY);
  return pdf.save();
}
