import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "../db/client";
import { cleanupTestData, TEST_COMPANY_PREFIX } from "../testing/db-helpers";
import { parseCreateMou } from "../validation/mou";
import { createMou, getHistoryPage, getMouDetail, HISTORY_PAGE_SIZE } from "./mou";

const actor = { email: "zztest-actor@example.com", ip: "9.9.9.9" };

async function makeMou(name: string) {
  const r = parseCreateMou({
    companyName: TEST_COMPANY_PREFIX + name, agents: "1", rate: "1800", clientEmail: `client-${name}@example.com`,
    ccEmails: [], billingMode: "ADVANCE", paymentDueDays: "7", governingLaw: "California", paymentMethod: "Bank",
  });
  if (!r.ok) throw new Error("bad");
  return (await createMou(r.value, actor)).mou;
}

beforeAll(async () => {
  await cleanupTestData();
  await prisma.$queryRaw`select 1`;
});
afterAll(async () => {
  await cleanupTestData();
  await prisma.$disconnect();
});

describe("history paging", () => {
  it("returns every line once, newest first, in pages of 10, even when times are equal", async () => {
    const mou = await makeMou("paging");
    await prisma.auditLog.deleteMany({ where: { entityType: "Mou", entityId: mou.id } });
    const base = Date.now() - 3_600_000;
    // 27 lines. Some share the exact same time, to prove the order is stable.
    await prisma.auditLog.createMany({
      data: Array.from({ length: 27 }, (_, i) => ({
        actor: "zztest", action: "question.asked", entityType: "Mou", entityId: mou.id,
        createdAt: new Date(base + Math.floor(i / 3) * 1000),
      })),
    });

    const detail = await getMouDetail(mou.id);
    expect(detail!.history).toHaveLength(HISTORY_PAGE_SIZE);
    expect(detail!.historyTotal).toBe(27);

    const seen: string[] = detail!.history.map((h) => h.id);
    let hasMore = detail!.historyTotal > seen.length;
    let guard = 0;
    while (hasMore && guard++ < 10) {
      const page = await getHistoryPage(mou.id, seen[seen.length - 1]);
      seen.push(...page.items.map((h) => h.id));
      hasMore = page.hasMore;
    }
    expect(seen).toHaveLength(27);
    expect(new Set(seen).size).toBe(27);

    const all = await prisma.auditLog.findMany({ where: { id: { in: seen } } });
    const byId = new Map(all.map((r) => [r.id, r.createdAt.getTime()]));
    const times = seen.map((id) => byId.get(id)!);
    expect([...times].sort((a, b) => b - a)).toEqual(times);
  });

  it("says there is nothing more when the history fits on one page", async () => {
    const mou = await makeMou("short");
    const page = await getHistoryPage(mou.id);
    expect(page.items.length).toBeGreaterThan(0);
    expect(page.hasMore).toBe(false);
    expect((await getHistoryPage(mou.id, page.items[page.items.length - 1].id)).items).toHaveLength(0);
  });

  it("never mixes in another MOU's history", async () => {
    const a = await makeMou("mix-a");
    const b = await makeMou("mix-b");
    const pageA = await getHistoryPage(a.id);
    const pageB = await getHistoryPage(b.id);
    const idsB = new Set(pageB.items.map((h) => h.id));
    expect(pageA.items.some((h) => idsB.has(h.id))).toBe(false);
    expect(pageA.items.every((h) => h.entityId === a.id)).toBe(true);
  });
});
