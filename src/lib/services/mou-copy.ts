import { prisma } from "../db/client";
import { sendEmail } from "../email/resend";
import { signedCopyEmail } from "../email/templates";
import { formatDay } from "../format";
import { renderMouPdf } from "../pdf/mou-pdf";
import { writeAudit } from "./audit";
import { documentForMou } from "./client-mou";

export type SignedPdf = { filename: string; bytes: Uint8Array };

/** A file name that is safe in every mail program. */
export function pdfFileName(company: string): string {
  const clean = company.replace(/[^A-Za-z0-9 ._-]/g, "").replace(/\s+/g, " ").trim().slice(0, 60);
  return `Signed MOU - ${clean || "LexGo"}.pdf`;
}

/** Builds the PDF of a signed MOU from what was saved at signing. Returns null if it is not signed. */
export async function buildSignedPdf(mouId: string): Promise<SignedPdf | null> {
  const mou = await prisma.mou.findUnique({ where: { id: mouId }, include: { client: true } });
  if (!mou || !mou.signedAt) return null;
  const doc = await documentForMou(mou);
  const bytes = await renderMouPdf({
    doc,
    documentHash: mou.documentHash,
    termsVersion: mou.termsVersion,
    signedAtText: null,
  });
  return { filename: pdfFileName(mou.client.companyName), bytes };
}

async function record(mouId: string, ok: boolean, recipients: number, error?: string) {
  try {
    await prisma.$transaction((tx) =>
      writeAudit(tx, {
        actor: "system",
        action: ok ? "mou.copy_emailed" : "mou.copy_email_failed",
        entityType: "Mou",
        entityId: mouId,
        detail: ok ? { recipients } : { recipients, error: (error ?? "").slice(0, 200) },
      }),
    );
  } catch {
    // The email result matters more than the history line.
  }
}

/**
 * Emails the signed copy to the person who signed, with the contact and the copy people in CC.
 * It runs after the signing is saved and never throws.
 */
export async function emailSignedCopy(mouId: string, pdf: SignedPdf | null): Promise<void> {
  try {
    const mou = await prisma.mou.findUnique({ where: { id: mouId }, include: { client: true } });
    if (!mou || !mou.signedAt || !mou.signerEmail1) return;
    const everyone = [mou.signerEmail1, mou.signerEmail2, mou.clientEmail, ...mou.ccEmails].filter((e): e is string => Boolean(e));
    const [to, ...cc] = everyone;
    const mail = signedCopyEmail({
      company: mou.client.companyName,
      signerName: mou.signerName ?? "",
      startDate: mou.startDate ? formatDay(mou.startDate) : "",
    });
    const result = await sendEmail({
      to: [to],
      cc,
      ...mail,
      ...(pdf ? { attachments: [{ filename: pdf.filename, content: pdf.bytes }] } : {}),
      idempotencyKey: `mou-signed-copy-${mou.id}`,
    });
    await record(mou.id, result.ok, new Set(everyone.map((e) => e.toLowerCase())).size, result.ok ? undefined : result.error);
  } catch (e) {
    console.error("emailSignedCopy failed", e);
  }
}
