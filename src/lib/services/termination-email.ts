import { formatDay } from "../format";
import { prisma } from "../db/client";
import { sendEmail } from "../email/resend";
import { adminEndingEmail, endingCancelledEmail, endingNoticeEmail } from "../email/templates";
import { getNotifyRecipients } from "./admins";
import { writeAudit } from "./audit";
import { invoiceRecipients } from "./invoice-send";

type Actor = { email: string; ip?: string | null };
export type EndingMailResult = "sent" | "failed" | "off";

function adminLink(mouId: string): string {
  const base = (process.env.APP_URL ?? "http://localhost:3000").replace(/\/+$/, "");
  return `${base}/admin/mous/${mouId}`;
}

async function note(mouId: string, actor: string, action: string, detail: Record<string, string | number>, ip?: string | null) {
  try {
    await prisma.$transaction((tx) => writeAudit(tx, { actor, action, entityType: "Mou", entityId: mouId, detail, ip: ip ?? null }));
  } catch {
    // The email result matters more than the history line.
  }
}

/**
 * Tells the client, and the team, that an ending was recorded or cancelled. It runs after the change is saved.
 * It never throws, and a failure here never undoes the change. The admin can switch the client email off.
 */
export async function emailEndingChange(
  input: { mouId: string; kind: "ending" | "cancelled"; lastDay: Date; noticeDay?: Date | null; emailClient: boolean },
  actor: Actor,
): Promise<EndingMailResult> {
  let clientResult: EndingMailResult = "off";
  try {
    const mou = await prisma.mou.findUnique({ where: { id: input.mouId }, include: { client: true } });
    if (!mou) return "off";
    const company = mou.client.companyName;
    const lastDay = formatDay(input.lastDay);
    const notice = input.noticeDay ? formatDay(input.noticeDay) : null;
    const tag = `${input.kind}-${input.mouId}-${input.lastDay.toISOString().slice(0, 10)}`;

    if (input.emailClient) {
      const { to, cc } = invoiceRecipients(mou);
      const mail = input.kind === "ending"
        ? endingNoticeEmail({ company, notice: notice ?? lastDay, lastDay })
        : endingCancelledEmail({ company, wasLastDay: lastDay });
      const r = await sendEmail({ to: [to], cc, ...mail, idempotencyKey: `mou-ending-client-${tag}` });
      clientResult = r.ok ? "sent" : "failed";
      await note(
        input.mouId,
        "system",
        r.ok ? "mou.ending_emailed" : "mou.ending_email_failed",
        r.ok ? { kind: input.kind, recipients: 1 + cc.length } : { kind: input.kind, error: r.error.slice(0, 200) },
      );
    }

    // The team always hears about it. This never changes the result for the admin.
    const team = await getNotifyRecipients("sign");
    if (team.length > 0) {
      const mail = adminEndingEmail({ company, kind: input.kind, notice, lastDay, by: actor.email, clientEmailed: clientResult === "sent", link: adminLink(mou.id) });
      await sendEmail({ to: team, ...mail, idempotencyKey: `mou-ending-team-${tag}` });
    }
  } catch (e) {
    console.error("emailEndingChange failed", e);
    return clientResult === "sent" ? "sent" : input.emailClient ? "failed" : "off";
  }
  return clientResult;
}
