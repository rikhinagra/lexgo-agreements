import type { Prisma } from "../../generated/prisma/client";
import { formatCents } from "../billing";
import { prisma } from "../db/client";
import type { SettingsInput } from "../validation/settings";
import { writeAudit } from "./audit";

type Db = Prisma.TransactionClient;
export type SettingChange = { field: string; from: string; to: string };

// Which saved key each field uses.
const ROWS: { field: string; key: string; read: (cur: Map<string, string>) => string; write: (i: SettingsInput) => string; show: (v: string) => string }[] = [
  { field: "Company name", key: "provider_legal_name", read: (m) => m.get("provider_legal_name") ?? "", write: (i) => i.providerLegalName, show: (v) => v },
  { field: "Signer's name", key: "provider_signatory_name", read: (m) => m.get("provider_signatory_name") ?? "", write: (i) => i.providerSignatoryName, show: (v) => v },
  { field: "Signer's title", key: "provider_signatory_title", read: (m) => m.get("provider_signatory_title") ?? "", write: (i) => i.providerSignatoryTitle, show: (v) => v },
  { field: "Payment method", key: "default_payment_method", read: (m) => m.get("default_payment_method") ?? "", write: (i) => i.defaultPaymentMethod, show: (v) => v },
  { field: "Governing law", key: "default_governing_law", read: (m) => m.get("default_governing_law") ?? "", write: (i) => i.defaultGoverningLaw, show: (v) => v },
  { field: "Rate per assistant", key: "default_rate_cents", read: (m) => m.get("default_rate_cents") ?? "", write: (i) => String(i.defaultRate), show: (v) => (/^\d+$/.test(v) ? formatCents(Number(v)) : v) },
  { field: "Payment due days", key: "default_payment_due_days", read: (m) => m.get("default_payment_due_days") ?? "", write: (i) => String(i.defaultPaymentDueDays), show: (v) => v },
];

/**
 * Saves the settings. Only what really changed is written, and the history keeps the old and new words.
 * It takes a database handle so a test can run it inside a transaction that is rolled back.
 */
export async function applySettings(db: Db, input: SettingsInput, actorEmail: string, ip?: string | null): Promise<SettingChange[]> {
  const current = new Map((await db.setting.findMany()).map((r) => [r.key, r.value]));
  const changes: SettingChange[] = [];
  for (const row of ROWS) {
    const before = row.read(current);
    const after = row.write(input);
    if (before === after) continue;
    await db.setting.upsert({ where: { key: row.key }, create: { key: row.key, value: after }, update: { value: after } });
    changes.push({ field: row.field, from: row.show(before) || "none", to: row.show(after) });
  }
  if (changes.length > 0) {
    await writeAudit(db, { actor: actorEmail, action: "settings.updated", entityType: "Setting", entityId: "app", detail: { changes }, ip: ip ?? null });
  }
  return changes;
}

export async function updateSettings(input: SettingsInput, actor: { email: string; ip?: string | null }): Promise<SettingChange[]> {
  return prisma.$transaction((tx) => applySettings(tx, input, actor.email, actor.ip), { maxWait: 15_000, timeout: 20_000 });
}
