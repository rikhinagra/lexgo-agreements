import { createHash } from "node:crypto";
import { formatCents, toBusinessDate } from "../billing";
import { prisma } from "../db/client";
import { sendEmail } from "../email/resend";
import { dailyJobEmail } from "../email/templates";
import { formatDay } from "../format";
import { getNotifyRecipients } from "./admins";
import { writeAudit } from "./audit";
import { ensureInvoices } from "./invoices";
import { getSettings } from "./settings";

export type DailyJobResult = {
  overdue: number;
  drafted: number;
  problems: number;
  emailed: boolean;
};

/**
 * What the app does by itself every day.
 * 1. A sent invoice that is past its due date becomes Overdue.
 * 2. Every Active agreement gets the invoices that are due as DRAFTS. Nothing is sent to a client.
 * 3. The team gets one email listing the new drafts and the overdue invoices.
 * Running it again the same day changes nothing and sends no second email.
 */
export async function runDailyJob(now = new Date(), scope?: { mouIds: string[] }): Promise<DailyJobResult> {
  // The real job looks at everything. Tests pass a scope, so they only touch their own agreements.
  const onlyThese = scope ? { id: { in: scope.mouIds } } : {};
  const settings = await getSettings();
  const today = toBusinessDate(now, settings.businessTimezone);
  const todayDb = new Date(Date.UTC(today.year, today.month - 1, today.day));

  // 1. Overdue. The due day itself is still on time.
  const late = await prisma.invoice.findMany({
    where: { status: "SENT", dueDate: { lt: todayDb }, mou: onlyThese },
    include: { mou: { include: { client: true } } },
    orderBy: { dueDate: "asc" },
  });
  const overdue: { company: string; number: string; amount: string; due: string }[] = [];
  for (const inv of late) {
    const changed = await prisma.$transaction(async (tx) => {
      const r = await tx.invoice.updateMany({ where: { id: inv.id, status: "SENT" }, data: { status: "OVERDUE" } });
      if (r.count !== 1) return false;
      await writeAudit(tx, {
        actor: "system",
        action: "invoice.overdue",
        entityType: "Mou",
        entityId: inv.mouId,
        detail: { number: inv.number, amount: formatCents(inv.amountCents), due: formatDay(inv.dueDate) },
      });
      return true;
    });
    if (changed) {
      overdue.push({ company: inv.mou.client.companyName, number: inv.number, amount: formatCents(inv.amountCents), due: formatDay(inv.dueDate) });
    }
  }

  // 2. Drafts for Active agreements. One agreement failing never stops the others.
  const active = await prisma.mou.findMany({
    where: { status: "ACTIVE", ...onlyThese },
    select: { id: true, client: { select: { companyName: true } } },
    orderBy: { createdAt: "asc" },
  });
  const drafts: { company: string; number: string; amount: string }[] = [];
  let problems = 0;
  for (const mou of active) {
    try {
      for (const d of await ensureInvoices(mou.id, now)) {
        drafts.push({ company: mou.client.companyName, number: d.number, amount: formatCents(d.amountCents) });
      }
    } catch (e) {
      problems += 1;
      console.error("daily job: could not check an agreement", mou.id, e);
    }
  }

  // 3. One summary for the team, only when there is something to say.
  let emailed = false;
  if (drafts.length > 0 || overdue.length > 0 || problems > 0) {
    try {
      const to = await getNotifyRecipients("sign");
      if (to.length > 0) {
        const base = (process.env.APP_URL ?? "http://localhost:3000").replace(/\/+$/, "");
        const mail = dailyJobEmail({ drafts, overdue, problems, link: `${base}/admin/mous` });
        const key = createHash("sha256").update(JSON.stringify([drafts, overdue, problems])).digest("hex").slice(0, 16);
        const r = await sendEmail({ to, ...mail, idempotencyKey: `daily-job-${today.year}-${today.month}-${today.day}-${key}` });
        emailed = r.ok;
        if (!r.ok) console.error("daily job: summary email failed", r.error);
      }
    } catch (e) {
      console.error("daily job: summary email failed", e);
    }
  }

  return { overdue: overdue.length, drafted: drafts.length, problems, emailed };
}
