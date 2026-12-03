import { formatCents } from "../billing";
import { notifyAdminsOfSigning } from "./admin-notify";
import { ensureInvoices, type DraftInvoice } from "./invoices";
import { buildSignedPdf, emailSignedCopy, type SignedPdf } from "./mou-copy";

/**
 * Everything that happens once a client has signed: the first invoice is made as a DRAFT,
 * the signed PDF goes to the client, and the team message goes out with the same PDF.
 * The invoice is never sent to the client. A problem here never reaches the client.
 */
export async function afterSigning(mouId: string): Promise<void> {
  let drafts: DraftInvoice[] = [];
  try {
    drafts = await ensureInvoices(mouId);
  } catch (e) {
    // The daily job makes any missing invoice later.
    console.error("ensureInvoices failed", e);
  }

  let pdf: SignedPdf | null = null;
  try {
    pdf = await buildSignedPdf(mouId);
  } catch (e) {
    // The emails still go out, just without the attachment.
    console.error("buildSignedPdf failed", e);
  }
  await Promise.all([emailSignedCopy(mouId, pdf), notifyAdminsOfSigning(mouId, pdf, drafts[0] ? { number: drafts[0].number, amount: formatCents(drafts[0].amountCents) } : null)]);
}
