import { prisma } from "../db/client";
import { formatCents } from "../billing";
import { sendEmail } from "../email/resend";
import { adminQuestionEmail, adminSignedEmail } from "../email/templates";
import { formatDay } from "../format";
import { getNotifyRecipients } from "./admins";
import { writeAudit } from "./audit";
import type { SignedPdf } from "./mou-copy";

function adminLink(mouId: string): string {
  const base = (process.env.APP_URL ?? "http://localhost:3000").replace(/\/+$/, "");
  return `${base}/admin/mous/${mouId}`;
}

async function record(mouId: string, kind: "signed" | "question", ok: boolean, recipients: number, error?: string) {
  try {
    await prisma.$transaction((tx) =>
      writeAudit(tx, {
        actor: "system",
        action: ok ? "mou.team_emailed" : "mou.team_email_failed",
        entityType: "Mou",
        entityId: mouId,
        detail: ok ? { kind, recipients } : { kind, recipients, error: (error ?? "").slice(0, 200) },
      }),
    );
  } catch {
    // The email result matters more than the history line.
  }
}

/**
 * Tells the team a client has signed. It runs after the signing is saved, never throws,
 * and a failure here never affects the client.
 */
export async function notifyAdminsOfSigning(mouId: string, attachment?: SignedPdf | null, draftInvoice?: { number: string; amount: string } | null): Promise<void> {
  try {
    const to = await getNotifyRecipients("sign");
    if (to.length === 0) return;
    const mou = await prisma.mou.findUnique({ where: { id: mouId }, include: { client: true } });
    if (!mou || !mou.signedAt) return;
    const mail = adminSignedEmail({
      company: mou.client.companyName,
      signerName: mou.signerName ?? "",
      signerTitle: mou.signerTitle ?? "",
      signerEmail: mou.signerEmail1 ?? "",
      signerPhone: mou.signerPhone1 ?? "",
      startDate: mou.startDate ? formatDay(mou.startDate) : "",
      agents: mou.agents,
      monthlyTotal: formatCents(mou.agents * mou.rateCents),
      link: adminLink(mou.id),
      draftInvoice: draftInvoice ?? null,
    });
    const result = await sendEmail({
      to,
      ...mail,
      ...(attachment ? { attachments: [{ filename: attachment.filename, content: attachment.bytes }] } : {}),
      idempotencyKey: `admins-signed-${mou.id}`,
    });
    await record(mou.id, "signed", result.ok, to.length, result.ok ? undefined : result.error);
  } catch (e) {
    console.error("notifyAdminsOfSigning failed", e);
  }
}

/** Tells the team a client asked a question. Same rules as above. */
export async function notifyAdminsOfQuestion(
  input: { mouId: string; questionId: string; body: string; replyEmail: string },
): Promise<void> {
  try {
    const to = await getNotifyRecipients("question");
    if (to.length === 0) return;
    const mou = await prisma.mou.findUnique({ where: { id: input.mouId }, include: { client: true } });
    if (!mou) return;
    const mail = adminQuestionEmail({
      company: mou.client.companyName,
      question: input.body,
      replyEmail: input.replyEmail,
      link: adminLink(mou.id),
    });
    const result = await sendEmail({ to, ...mail, idempotencyKey: `admins-question-${input.questionId}` });
    await record(mou.id, "question", result.ok, to.length, result.ok ? undefined : result.error);
  } catch (e) {
    console.error("notifyAdminsOfQuestion failed", e);
  }
}
