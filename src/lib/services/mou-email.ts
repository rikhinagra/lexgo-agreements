import { prisma } from "../db/client";
import { sendEmail } from "../email/resend";
import { mouInviteEmail } from "../email/templates";
import { formatDate } from "../format";
import { writeAudit } from "./audit";

type Actor = { email: string; ip?: string | null };

export type InviteResult = { ok: true } | { ok: false; error: string };

/**
 * Emails the signing link to the main contact, with the copy people in CC.
 * The link was already made, so a failure here never undoes that. The admin can still copy the link.
 */
export async function emailMouInvite(
  input: { mouId: string; company: string; emails: string[]; link: string; expiresAt: Date },
  actor: Actor,
): Promise<InviteResult> {
  const [main, ...copies] = input.emails;
  const mail = mouInviteEmail({ company: input.company, link: input.link, expiresOn: formatDate(input.expiresAt) });
  const result = await sendEmail({
    to: [main],
    cc: copies,
    ...mail,
    // The same send can be retried safely, a new link gets a new key.
    idempotencyKey: `mou-invite-${input.mouId}-${input.expiresAt.getTime()}`,
  });

  try {
    await prisma.$transaction((tx) =>
      writeAudit(tx, {
        actor: actor.email,
        action: result.ok ? "mou.emailed" : "mou.email_failed",
        entityType: "Mou",
        entityId: input.mouId,
        detail: result.ok ? { recipients: input.emails.length } : { recipients: input.emails.length, error: result.error.slice(0, 200) },
        ip: actor.ip ?? null,
      }),
    );
  } catch {
    // The email result still matters more than the history line.
  }
  return result.ok ? { ok: true } : { ok: false, error: result.error };
}
