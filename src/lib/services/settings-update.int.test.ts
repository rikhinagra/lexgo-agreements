import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "../db/client";
import { parseWith } from "../validation/mou";
import { settingsSchema } from "../validation/settings";
import { applySettings } from "./settings-update";

// These tests share the real database, so every change is rolled back. Real settings are never changed.
class Rollback extends Error {}
async function inRollback<T>(fn: (tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0]) => Promise<T>): Promise<T> {
  let result!: T;
  await prisma.$transaction(async (tx) => {
    result = await fn(tx);
    throw new Rollback();
  }).catch((e) => {
    if (!(e instanceof Rollback)) throw e;
  });
  return result;
}
const form = (extra: Record<string, string> = {}) => {
  const r = parseWith(settingsSchema, {
    providerLegalName: "ZZTEST Company LLC", providerSignatoryName: "ZZTEST Signer", providerSignatoryTitle: "ZZTEST Title",
    defaultPaymentMethod: "ZZTEST payment words", defaultGoverningLaw: "ZZTEST law", defaultRate: "2000", defaultPaymentDueDays: "14", ...extra,
  });
  if (!r.ok) throw new Error(JSON.stringify(r.fieldErrors));
  return r.value;
};

beforeAll(async () => {
  await prisma.$queryRaw`select 1`;
});
afterAll(async () => {
  await prisma.$disconnect();
});

describe("applySettings", () => {
  it("saves what changed, shows old and new in the history, and writes a history line", async () => {
    const before = JSON.stringify(await prisma.setting.findMany({ orderBy: { key: "asc" } }));
    const out = await inRollback(async (tx) => {
      const changes = await applySettings(tx, form(), "zztest-actor@example.com", null);
      const saved = new Map((await tx.setting.findMany()).map((r) => [r.key, r.value]));
      const audit = await tx.auditLog.findFirst({ where: { entityType: "Setting", action: "settings.updated" }, orderBy: { createdAt: "desc" } });
      return { changes, saved, audit };
    });
    expect(out.saved.get("provider_legal_name")).toBe("ZZTEST Company LLC");
    expect(out.saved.get("default_rate_cents")).toBe("200000");
    expect(out.saved.get("default_payment_due_days")).toBe("14");
    const rate = out.changes.find((c) => c.field === "Rate per assistant");
    expect(rate?.to).toBe("$2,000.00");
    expect(out.changes.length).toBe(7);
    expect(out.audit?.actor).toBe("zztest-actor@example.com");
    // Nothing leaked out of the rolled back transaction.
    expect(JSON.stringify(await prisma.setting.findMany({ orderBy: { key: "asc" } }))).toBe(before);
  });

  it("no change means nothing is written and no history line", async () => {
    await inRollback(async (tx) => {
      await applySettings(tx, form(), "zztest-actor@example.com", null);
      const count = await tx.auditLog.count({ where: { entityType: "Setting" } });
      const again = await applySettings(tx, form(), "zztest-actor@example.com", null);
      expect(again).toEqual([]);
      expect(await tx.auditLog.count({ where: { entityType: "Setting" } })).toBe(count);
      // Changing just one thing changes just that one thing.
      const one = await applySettings(tx, form({ defaultGoverningLaw: "ZZTEST other law" }), "zztest-actor@example.com", null);
      expect(one.map((c) => c.field)).toEqual(["Governing law"]);
    });
  });
});
