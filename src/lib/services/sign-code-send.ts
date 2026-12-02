import { prisma } from "../db/client";
import { sendEmail } from "../email/resend";
import { signCodeEmail } from "../email/templates";
import {
  CODE_LIFETIME_MINUTES, CODE_LIMIT_PER_IP_PER_HOUR, CODE_LIMIT_PER_MOU_PER_HOUR,
  CODE_RESEND_SECONDS, maskEmail,
} from "../sign-code";
import { writeAudit } from "./audit";
import { lookupByToken } from "./client-mou";
import type { ServiceResult } from "./mou";
import { createSignCode } from "./sign-code";

/** The client asks for a code. It goes to the contact the agreement was sent to. */
export async function sendSignCode(
  token: string,
  ip: string | null,
  now = new Date(),
): Promise<ServiceResult<{ maskedTo: string; resendSeconds: number }>> {
  const found = await lookupByToken(token, now);
  if (found.state !== "open") return { ok: false, error: "This link is no longer available." };
  const mou = found.mou;

  const hourAgo = new Date(now.getTime() - 3_600_000);
  const [last, forMou, forIp] = await Promise.all([
    prisma.signCode.findFirst({ where: { mouId: mou.id }, orderBy: { createdAt: "desc" }, select: { createdAt: true } }),
    prisma.signCode.count({ where: { mouId: mou.id, createdAt: { gte: hourAgo } } }),
    ip ? prisma.signCode.count({ where: { ip, createdAt: { gte: hourAgo } } }) : Promise.resolve(0),
  ]);
  if (last && now.getTime() - last.createdAt.getTime() < CODE_RESEND_SECONDS * 1000) {
    return { ok: false, error: `Please wait a minute before asking for another code.` };
  }
  if (forMou >= CODE_LIMIT_PER_MOU_PER_HOUR || forIp >= CODE_LIMIT_PER_IP_PER_HOUR) {
    return { ok: false, error: "You have asked for several codes already. Please try again in an hour, or write to hello@lexgosolutions.com." };
  }

  const { id, code } = await createSignCode(mou, ip, now);
  const mail = signCodeEmail({ company: mou.client.companyName, code, minutes: CODE_LIFETIME_MINUTES });
  const sent = await sendEmail({ to: [mou.clientEmail], ...mail, idempotencyKey: `sign-code-${id}` });

  try {
    await prisma.$transaction((tx) =>
      writeAudit(tx, {
        actor: "client",
        action: sent.ok ? "mou.code_sent" : "mou.code_send_failed",
        entityType: "Mou",
        entityId: mou.id,
        detail: sent.ok ? undefined : { error: sent.error.slice(0, 200) },
        ip,
      }),
    );
  } catch {
    // The email result matters more than the history line.
  }

  if (!sent.ok) {
    // A code nobody received is useless, and must not block the next try.
    await prisma.signCode.delete({ where: { id } }).catch(() => undefined);
    return { ok: false, error: "We could not send the code. Please try again in a moment." };
  }
  return { ok: true, value: { maskedTo: maskEmail(mou.clientEmail), resendSeconds: CODE_RESEND_SECONDS } };
}
