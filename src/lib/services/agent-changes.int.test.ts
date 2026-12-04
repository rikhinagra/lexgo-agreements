import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "../db/client";
import { cleanupTestData, TEST_COMPANY_PREFIX } from "../testing/db-helpers";
import { parseAgentChange } from "../validation/agent-change";
import { parseCreateMou } from "../validation/mou";
import { applyAgentChange, getAgentTimeline, previewAgentChange } from "./agent-changes";
import { ensureInvoices } from "./invoices";
import { createMou } from "./mou";

const actor = { email: "zztest-actor@example.com", ip: null };
// 2099 only, so no real invoice number is used.
const at = (iso: string) => new Date(`${iso}T20:00:00Z`);

async function active(name: string, start: string, opts: { status?: "ACTIVE" | "SIGNED"; mode?: "ADVANCE" | "ARREARS"; agents?: string } = {}) {
  const parsed = parseCreateMou({
    companyName: TEST_COMPANY_PREFIX + name, agents: opts.agents ?? "2", rate: "1800", clientEmail: `client-${name}@example.com`,
    ccEmails: [], billingMode: opts.mode ?? "ADVANCE", paymentDueDays: "7", governingLaw: "State of California", paymentMethod: "Bank transfer",
  });
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.fieldErrors));
  const { mou } = await createMou(parsed.value, actor);
  await prisma.mou.update({
    where: { id: mou.id },
    data: { status: opts.status ?? "ACTIVE", signedAt: at(start), startDate: new Date(`${start}T00:00:00Z`), signerName: "Maria Lopez" },
  });
  await ensureInvoices(mou.id, at(start));
  return mou;
}
const input = (agents: string, effective: string, note = "") => {
  const r = parseAgentChange({ agents, effective, note });
  if (!r.ok) throw new Error(JSON.stringify(r.fieldErrors));
  return r.value;
};
async function change(mouId: string, agents: string, effective: string, now: string) {
  const p = await previewAgentChange(mouId, input(agents, effective), at(now));
  if (!p.ok) throw new Error(p.error);
  return applyAgentChange(mouId, input(agents, effective), p.value.check, actor, at(now));
}

beforeAll(async () => {
  await cleanupTestData();
  await prisma.$queryRaw`select 1`;
});
afterAll(async () => {
  await cleanupTestData();
  await prisma.$disconnect();
});

describe("adding an assistant", () => {
  it("saves the change, makes one extra DRAFT invoice for the days, and writes history", async () => {
    const mou = await active("add1", "2099-01-03");
    const r = await change(mou.id, "3", "2099-01-16", "2099-01-10");
    expect(r.ok).toBe(true);
    const changes = await prisma.agentChange.findMany({ where: { mouId: mou.id } });
    expect(changes).toHaveLength(1);
    expect(changes[0].agentsAfter).toBe(3);
    expect(changes[0].createdBy).toBe(actor.email);
    const extra = await prisma.invoice.findFirstOrThrow({ where: { mouId: mou.id, kind: "ADJUSTMENT" } });
    expect(extra.status).toBe("DRAFT");
    expect(extra.agents).toBe(1);
    expect(extra.daysBilled).toBe(16);
    expect(extra.amountCents).toBe(92903);
    expect(extra.changeId).toBe(changes[0].id);
    expect(extra.number).toMatch(/^INV-2099-01-\d{3}$/);
    expect(extra.periodStart.toISOString().slice(0, 10)).toBe("2099-01-16");
    expect(extra.periodEnd.toISOString().slice(0, 10)).toBe("2099-01-31");
    expect(await prisma.auditLog.count({ where: { entityId: mou.id, action: "agents.changed" } })).toBe(1);
    const t = await getAgentTimeline(mou.id, at("2099-01-20"));
    expect(t?.initial).toBe(2);
    expect(t?.current).toBe(3);
  });

  it("two additions in the same month make two extra invoices", async () => {
    const mou = await active("add2", "2099-02-03");
    expect((await change(mou.id, "3", "2099-02-10", "2099-02-05")).ok).toBe(true);
    expect((await change(mou.id, "4", "2099-02-20", "2099-02-05")).ok).toBe(true);
    const extras = await prisma.invoice.findMany({ where: { mouId: mou.id, kind: "ADJUSTMENT" }, orderBy: { amountCents: "desc" } });
    expect(extras).toHaveLength(2);
    expect(new Set(extras.map((e) => e.number)).size).toBe(2);
  });

  it("the next monthly invoice bills the new number, and extra invoices never block a month", async () => {
    const mou = await active("add3", "2099-03-03");
    await change(mou.id, "3", "2099-04-10", "2099-03-20"); // in the middle of a month that has no invoice yet
    // The extra invoice for April exists, but April's normal invoice must still be made, with the old number.
    const april = await ensureInvoices(mou.id, at("2099-04-01"));
    expect(april.map((d) => d.serviceMonth)).toEqual(["2099-04"]);
    const aprilInvoice = await prisma.invoice.findFirstOrThrow({ where: { mouId: mou.id, serviceMonth: 4, kind: "MONTHLY" } });
    expect(aprilInvoice.agents).toBe(2);
    expect(aprilInvoice.amountCents).toBe(360000);
    const may = await ensureInvoices(mou.id, at("2099-05-01"));
    expect(may).toHaveLength(1);
    const mayInvoice = await prisma.invoice.findFirstOrThrow({ where: { mouId: mou.id, serviceMonth: 5 } });
    expect(mayInvoice.agents).toBe(3);
    expect(mayInvoice.amountCents).toBe(540000);
  });

  it("adding on the 1st of a month with no invoice yet needs no extra invoice, and that month bills the new number", async () => {
    const mou = await active("add4", "2099-06-03");
    expect((await change(mou.id, "3", "2099-07-01", "2099-06-20")).ok).toBe(true);
    expect(await prisma.invoice.count({ where: { mouId: mou.id, kind: "ADJUSTMENT" } })).toBe(0);
    await ensureInvoices(mou.id, at("2099-07-01"));
    expect((await prisma.invoice.findFirstOrThrow({ where: { mouId: mou.id, serviceMonth: 7 } })).amountCents).toBe(540000);
  });
});

describe("removing an assistant", () => {
  it("takes effect from the 1st of next month with no refund and no extra invoice", async () => {
    const mou = await active("rem1", "2099-08-03", { agents: "3" });
    expect((await change(mou.id, "2", "2099-09-01", "2099-08-10")).ok).toBe(true);
    expect(await prisma.invoice.count({ where: { mouId: mou.id, kind: "ADJUSTMENT" } })).toBe(0);
    await ensureInvoices(mou.id, at("2099-09-01"));
    const sep = await prisma.invoice.findFirstOrThrow({ where: { mouId: mou.id, serviceMonth: 9 } });
    expect(sep.agents).toBe(2);
    expect(sep.amountCents).toBe(360000);
    const aug = await prisma.invoice.findFirstOrThrow({ where: { mouId: mou.id, serviceMonth: 8 } });
    expect(aug.agents).toBe(3);
  });
  it("refuses this month, a month that has an invoice, and a day that is not the 1st", async () => {
    const mou = await active("rem2", "2099-10-03", { agents: "3" });
    for (const [eff, why] of [["2099-10-20", "mid"], ["2099-10-01", "this month"], ["2099-11-15", "not first"]] as const) {
      const p = await previewAgentChange(mou.id, input("2", eff), at("2099-10-10"));
      expect(p.ok, why).toBe(false);
    }
    await ensureInvoices(mou.id, at("2099-11-01"));
    expect((await previewAgentChange(mou.id, input("2", "2099-11-01"), at("2099-11-02"))).ok).toBe(false);
  });
});

describe("safety", () => {
  it("only an Active agreement billed in advance can be changed", async () => {
    const signed = await active("safe1", "2099-01-03", { status: "SIGNED" });
    expect((await previewAgentChange(signed.id, input("3", "2099-01-16"), at("2099-01-10"))).ok).toBe(false);
    const arrears = await active("safe2", "2099-01-03", { mode: "ARREARS" });
    expect((await previewAgentChange(arrears.id, input("3", "2099-01-16"), at("2099-01-10"))).ok).toBe(false);
    expect((await previewAgentChange("does-not-exist", input("3", "2099-01-16"), at("2099-01-10"))).ok).toBe(false);
  });

  it("a confirm that does not match what was reviewed saves nothing", async () => {
    const mou = await active("safe3", "2099-01-03");
    const p = await previewAgentChange(mou.id, input("3", "2099-01-16"), at("2099-01-10"));
    expect(p.ok).toBe(true);
    // The admin changes the day after reviewing: the check no longer matches.
    const r = await applyAgentChange(mou.id, input("3", "2099-01-20"), p.ok ? p.value.check : "", actor, at("2099-01-10"));
    expect(r.ok).toBe(false);
    const bad = await applyAgentChange(mou.id, input("3", "2099-01-16"), "wrong", actor, at("2099-01-10"));
    expect(bad.ok).toBe(false);
    expect(await prisma.agentChange.count({ where: { mouId: mou.id } })).toBe(0);
    expect(await prisma.invoice.count({ where: { mouId: mou.id, kind: "ADJUSTMENT" } })).toBe(0);
  });

  it("pressing confirm twice at the same moment saves the change once", async () => {
    const mou = await active("safe4", "2099-01-03");
    const p = await previewAgentChange(mou.id, input("3", "2099-01-16"), at("2099-01-10"));
    if (!p.ok) throw new Error(p.error);
    const results = await Promise.all([
      applyAgentChange(mou.id, input("3", "2099-01-16"), p.value.check, actor, at("2099-01-10")),
      applyAgentChange(mou.id, input("3", "2099-01-16"), p.value.check, actor, at("2099-01-10")),
    ]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(await prisma.agentChange.count({ where: { mouId: mou.id } })).toBe(1);
    expect(await prisma.invoice.count({ where: { mouId: mou.id, kind: "ADJUSTMENT" } })).toBe(1);
  });

  it("the live case: start with 1, add 1 today, remove 1 next month, add 1 more today, then add on another day", async () => {
    const mou = await active("safe6", "2099-01-03", { agents: "1" });
    expect((await change(mou.id, "2", "2099-01-10", "2099-01-10")).ok).toBe(true); // add 1 today
    expect((await change(mou.id, "1", "2099-02-01", "2099-01-10")).ok).toBe(true); // remove 1 from Feb 1
    expect((await change(mou.id, "3", "2099-01-10", "2099-01-10")).ok).toBe(true); // add 1 more today
    // A random later day in January, then a day in March.
    expect((await change(mou.id, "4", "2099-01-25", "2099-01-10")).ok).toBe(true);
    expect((await change(mou.id, "5", "2099-03-14", "2099-01-10")).ok).toBe(true);
    const t = await getAgentTimeline(mou.id, at("2099-01-10"));
    expect(t?.current).toBe(3); // January 10 onwards
    const counts = (d: string) => prisma.agentChange.findMany({ where: { mouId: mou.id, effectiveDate: { lte: new Date(`${d}T00:00:00Z`) } }, orderBy: [{ effectiveDate: "desc" }, { createdAt: "desc" }], take: 1 }).then((r) => r[0]?.agentsAfter ?? 1);
    expect(await counts("2099-01-09")).toBe(1);
    expect(await counts("2099-01-10")).toBe(3);
    expect(await counts("2099-01-31")).toBe(4);
    expect(await counts("2099-02-01")).toBe(3); // the removal moved up by the two that were added
    expect(await counts("2099-03-14")).toBe(5);
    // Four extra invoices, one per addition, each for the extra people only (the last one went from 3 to 5).
    const extras = await prisma.invoice.findMany({ where: { mouId: mou.id, kind: "ADJUSTMENT" }, orderBy: { createdAt: "asc" } });
    expect(extras.map((e) => e.agents)).toEqual([1, 1, 1, 2]);
    // Each month bills the number working on its first day.
    await ensureInvoices(mou.id, at("2099-02-01"));
    await ensureInvoices(mou.id, at("2099-03-01"));
    await ensureInvoices(mou.id, at("2099-04-01"));
    const regular = await prisma.invoice.findMany({ where: { mouId: mou.id, kind: { not: "ADJUSTMENT" } }, orderBy: { issueDate: "asc" } });
    expect(regular.map((i) => [i.serviceMonth, i.agents])).toEqual([[1, 1], [2, 3], [3, 3], [4, 5]]);
  });

  it("a change made before an already planned one moves the planned one, and nothing goes wrong", async () => {
    // The real case: one added today, a drop planned for the 1st of next month, then another added today.
    const mou = await active("safe5", "2099-01-03");
    expect((await change(mou.id, "3", "2099-01-10", "2099-01-10")).ok).toBe(true); // add 1 today: 2 to 3
    expect((await change(mou.id, "2", "2099-02-01", "2099-01-10")).ok).toBe(true); // drop to 2 on Feb 1
    const r = await change(mou.id, "4", "2099-01-10", "2099-01-10"); // add 1 more today: 3 to 4
    expect(r.ok).toBe(true);
    const rows = await prisma.agentChange.findMany({ where: { mouId: mou.id }, orderBy: [{ effectiveDate: "asc" }, { createdAt: "asc" }] });
    expect(rows.map((c) => [c.effectiveDate.toISOString().slice(0, 10), c.agentsAfter])).toEqual([
      ["2099-01-10", 3], ["2099-01-10", 4], ["2099-02-01", 3],
    ]);
    const extras = await prisma.invoice.findMany({ where: { mouId: mou.id, kind: "ADJUSTMENT" } });
    expect(extras).toHaveLength(2);
    // February bills 3 assistants, which is the original 2, plus the two added.
    await ensureInvoices(mou.id, at("2099-02-01"));
    const feb = await prisma.invoice.findFirstOrThrow({ where: { mouId: mou.id, serviceMonth: 2, kind: "MONTHLY" } });
    expect(feb.agents).toBe(3);
  });
});
