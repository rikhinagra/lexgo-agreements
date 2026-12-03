import { createHash } from "node:crypto";
import { formatCents } from "../billing";
import { prisma } from "../db/client";
import { sendEmail } from "../email/resend";
import { adminInvoiceSentEmail, invoiceEmail } from "../email/templates";
import { invoiceView } from "../invoice-view";
import { renderInvoicePdf } from "../pdf/invoice-pdf";
import { getNotifyRecipients } from "./admins";
import { writeAudit } from "./audit";
import { getInvoiceDetail } from "./invoices";
import type { ServiceResult } from "./mou";

type Actor = { email: string; ip?: string | null };
export type InvoiceWithMou = NonNullable<Awaited<ReturnType<typeof getInvoiceDetail>>>;

export type InvoicePdf = { filename: string; bytes: Uint8Array };

export function invoiceFileName(number: string): string {
  return `Invoice ${number.replace(/[^A-Za-z0-9._-]/g, "")}.pdf`;
}

/** The PDF of an invoice, made from what is saved now. */
export async function buildInvoicePdf(invoice: InvoiceWithMou): Promise<InvoicePdf> {
  const v = invoiceView(invoice);
  const bytes = await renderInvoicePdf({
    number: invoice.number,
    issued: v.issued,
    due: v.due,
    company: invoice.mou.client.companyName,
    attention: invoice.mou.signerName,
    email: invoice.mou.clientEmail,
    description: v.description,
    detail: v.detail,
    qty: v.qty,
    period: v.period,
    rate: v.rate,
    total: v.total,
    tax: v.tax,
    paymentMethod: invoice.mou.paymentMethod,
  });
  return { filename: invoiceFileName(invoice.number), bytes };
}

/**
 * Who gets the invoice. The main contact is the To address. The copy people and the person
 * who signed (who may be a different person) are copied, with no address listed twice.
 */
export function invoiceRecipients(mou: { clientEmail: string; ccEmails: string[]; signerEmail1: string | null; signerEmail2: string | null }) {
  const main = mou.clientEmail.trim().toLowerCase();
  const seen = new Set([main]);
  const cc: string[] = [];
  for (const raw of [...mou.ccEmails, mou.signerEmail1, mou.signerEmail2]) {
    const e = raw?.trim().toLowerCase();
    if (e && !seen.has(e)) {
      seen.add(e);
      cc.push(e);
    }
  }
  return { to: main, cc };
}

function adminLink(invoiceId: string): string {
  const base = (process.env.APP_URL ?? "http://localhost:3000").replace(/\/+$/, "");
  return `${base}/admin/invoices/${invoiceId}`;
}

/** Same invoice with the same details gives the same key, so a retry cannot send it twice. */
function sendKey(i: InvoiceWithMou, to: string, cc: string[]): string {
  const fingerprint = createHash("sha256")
    .update(JSON.stringify([i.number, i.amountCents, i.agents, i.rateCents, i.issueDate, i.dueDate, i.periodStart, i.periodEnd, to, cc]))
    .digest("hex")
    .slice(0, 16);
  return `invoice-send-${i.id}-${fingerprint}`;
}

async function note(mouId: string, actor: string, action: string, detail: Record<string, string | number>, ip?: string | null) {
  try {
    await prisma.$transaction((tx) => writeAudit(tx, { actor, action, entityType: "Mou", entityId: mouId, detail, ip: ip ?? null }));
  } catch {
    // The email result matters more than the history line.
  }
}

/**
 * An admin has checked the draft and sends it. The draft is marked Sent first, so it cannot be edited or
 * sent twice while the email goes out. If the email fails, it goes back to Draft and nothing is lost.
 */
export async function sendInvoice(id: string, actor: Actor, now = new Date()): Promise<ServiceResult<{ number: string; recipients: number }>> {
  const claimed = await prisma.invoice.updateMany({ where: { id, status: "DRAFT" }, data: { status: "SENT", sentAt: now } });
  if (claimed.count !== 1) {
    const row = await prisma.invoice.findUnique({ where: { id }, select: { status: true } });
    if (!row) return { ok: false, error: "This invoice was not found." };
    if (row.status === "VOID") return { ok: false, error: "A voided invoice cannot be sent." };
    return { ok: false, error: "This invoice has already been sent." };
  }

  const revert = () => prisma.invoice.updateMany({ where: { id, status: "SENT", paidAt: null }, data: { status: "DRAFT", sentAt: null } });

  const invoice = await getInvoiceDetail(id);
  if (!invoice) return { ok: false, error: "This invoice was not found." };
  const { to, cc } = invoiceRecipients(invoice.mou);

  let pdf: InvoicePdf;
  try {
    pdf = await buildInvoicePdf(invoice);
  } catch (e) {
    console.error("buildInvoicePdf failed", e);
    await revert();
    return { ok: false, error: "The invoice PDF could not be made, so nothing was sent. Please try again." };
  }

  const v = invoiceView(invoice);
  const mail = invoiceEmail({
    company: invoice.mou.client.companyName,
    number: invoice.number,
    amount: v.total,
    due: v.due,
    detail: v.detail,
    paymentMethod: invoice.mou.paymentMethod,
  });
  const result = await sendEmail({
    to: [to],
    cc,
    ...mail,
    attachments: [{ filename: pdf.filename, content: pdf.bytes }],
    idempotencyKey: sendKey(invoice, to, cc),
  });

  if (!result.ok) {
    await revert();
    await note(invoice.mouId, actor.email, "invoice.email_failed", { number: invoice.number, error: result.error.slice(0, 200) }, actor.ip);
    return { ok: false, error: `The email could not be sent, so the invoice is still a draft. ${result.error}` };
  }

  const recipients = 1 + cc.length;
  await note(invoice.mouId, actor.email, "invoice.sent", { number: invoice.number, amount: formatCents(invoice.amountCents), recipients }, actor.ip);

  // A copy for the team. It never changes the result for the admin.
  try {
    const team = await getNotifyRecipients("sign");
    if (team.length > 0) {
      const teamMail = adminInvoiceSentEmail({
        company: invoice.mou.client.companyName,
        number: invoice.number,
        amount: v.total,
        sentBy: actor.email,
        to,
        link: adminLink(invoice.id),
      });
      const t = await sendEmail({
        to: team,
        ...teamMail,
        attachments: [{ filename: pdf.filename, content: pdf.bytes }],
        idempotencyKey: `invoice-team-${invoice.id}-${sendKey(invoice, to, cc).slice(-16)}`,
      });
      await note(invoice.mouId, "system", t.ok ? "invoice.team_emailed" : "invoice.team_email_failed", t.ok ? { number: invoice.number, recipients: team.length } : { number: invoice.number, error: t.error.slice(0, 200) });
    }
  } catch (e) {
    console.error("team invoice email failed", e);
  }
  return { ok: true, value: { number: invoice.number, recipients } };
}
