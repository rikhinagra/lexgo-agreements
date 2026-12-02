import { notifyAdminsOfSigning } from "./admin-notify";
import { buildSignedPdf, emailSignedCopy, type SignedPdf } from "./mou-copy";

/**
 * Everything that is emailed once a client has signed: the signed PDF to the client,
 * and the team message with the same PDF. A problem here never reaches the client.
 */
export async function afterSigning(mouId: string): Promise<void> {
  let pdf: SignedPdf | null = null;
  try {
    pdf = await buildSignedPdf(mouId);
  } catch (e) {
    // The emails still go out, just without the attachment.
    console.error("buildSignedPdf failed", e);
  }
  await Promise.all([emailSignedCopy(mouId, pdf), notifyAdminsOfSigning(mouId, pdf)]);
}
