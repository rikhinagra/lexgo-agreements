import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "../db/client";
import { cleanupTestData, TEST_COMPANY_PREFIX } from "../testing/db-helpers";
import { parseAgentChange } from "../validation/agent-change";
import { parseCreateMou } from "../validation/mou";
import { previewAgentChange } from "./agent-changes";
import { runDailyJob } from "./daily-job";
import { ensureInvoices } from "./invoices";
import { createMou } from "./mou";
import { applyEnding, cancelEnding, previewEnding } from "./termination";
import { emailEndingChange } from "./termination-email";

const actor = { email: "zztest-actor@example.com", ip: null };
// 2099 only, so no real invoice number is used. The job is scoped to the agreements made here.
const at = (iso: string) => new Date(`${iso}T20:00:00Z`);
const day = (iso: string) => {
  const [year, month, d] = iso.split("-").map(Number);
  return { year, month, day: d };
};

async function agreement(name: string, start: string, status: "ACTIVE" | "SIGNED" = "ACTIVE", mode: "ADVANCE" | "ARREARS" = "ADVANCE") {
  const parsed = parseCreateMou({
    companyName: TEST_COMPANY_PREFIX + name, agents: "2", rate: "1800", clientEmail: `client-${name}@example.com`,
    ccEmails: [], billingMode: mode, paymentDueDays: "7", governingLaw: "State of California", paymentMethod: "Bank transfer",
  });
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.fieldErrors));
  const { mou } = await createMou(parsed.value, actor);
  await prisma.mou.update({ where: { id: mou.id }, data: { status, signedAt: at(start), startDate: new Date(`${start}T00:00:00Z`), signerName: "Maria Lopez" } });
  await ensureInvoices(mou.id, at(start));
  return mou;
}
async function end(mouId: string, notice: string, now: string) {
  const p = await previewEnding(mouId, day(notice), at(now));
  if (!p.ok) throw new Error(p.error);
  return applyEnding(mouId, day(notice), null, p.value.check, actor, at(now));
}

beforeAll(async () => {
  await cleanupTestData();
  await prisma.$queryRaw`select 1`;
});
afterAll(async () => {
  await cleanupTestData();
  await prisma.$disconnect();
});
beforeEach(() => {
  process.env.RESEND_API_KEY = "re_testkey";
  process.env.EMAIL_FROM = "LexGo Agreements <agreements@send.example.com>";
});
afterEach(() => vi.unstubAllGlobals());
function mockFetch() {
  const fn = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ id: "mail" }) });
  vi.stubGlobal("fetch", fn);
  return fn;
}

describe("ending an agreement", () => {
  it("sets the last day 30 days after the notice, writes history, and blocks assistant changes", async () => {
    const mou = await agreement("end1", "2099-01-03");
    const r = await end(mou.id, "2099-01-10", "2099-01-10");
    expect(r.ok).toBe(true);
    const row = await prisma.mou.findUniqueOrThrow({ where: { id: mou.id } });
    expect(row.endDate?.toISOString().slice(0, 10)).toBe("2099-02-09");
    expect(row.terminationNoticeAt).not.toBeNull();
    expect(row.status).toBe("ACTIVE"); // still working until the last day
    expect(await prisma.auditLog.count({ where: { entityId: mou.id, action: "mou.ending" } })).toBe(1);
    const change = parseAgentChange({ agents: "3", effective: "2099-01-20", note: "" });
    if (!change.ok) throw new Error("bad");
    expect((await previewAgentChange(mou.id, change.value, at("2099-01-10"))).ok).toBe(false);
    // Ending it again is refused.
    expect((await previewEnding(mou.id, day("2099-01-10"), at("2099-01-10"))).ok).toBe(false);
  });

  it("the last month gets a final part invoice, and the job ends the agreement after the last day", async () => {
    const mou = await agreement("end2", "2099-03-03");
    await end(mou.id, "2099-03-10", "2099-03-10"); // last day 2099-04-09
    const fn = mockFetch();
    const scope = { mouIds: [mou.id] };

    const apr = await runDailyJob(at("2099-04-01"), scope);
    expect(apr.drafted).toBe(1);
    const final = await prisma.invoice.findFirstOrThrow({ where: { mouId: mou.id, serviceMonth: 4 } });
    expect(final.kind).toBe("FINAL");
    expect(final.status).toBe("DRAFT");
    expect(final.daysBilled).toBe(9);
    expect(final.daysInMonth).toBe(30);
    expect(final.amountCents).toBe(108000); // 2 x 1800 x 9 / 30
    expect(final.periodEnd.toISOString().slice(0, 10)).toBe("2099-04-09");

    // The last day itself is still service. The day after, the agreement ends.
    expect((await runDailyJob(at("2099-04-09"), scope)).ended).toBe(0);
    expect((await prisma.mou.findUniqueOrThrow({ where: { id: mou.id } })).status).toBe("ACTIVE");
    fn.mockClear();
    const after = await runDailyJob(at("2099-04-10"), scope);
    expect(after.ended).toBe(1);
    expect((await prisma.mou.findUniqueOrThrow({ where: { id: mou.id } })).status).toBe("TERMINATED");
    expect(await prisma.auditLog.count({ where: { entityId: mou.id, action: "mou.terminated" } })).toBe(1);
    const mail = JSON.parse(fn.mock.calls[0][1].body);
    expect(mail.subject).toContain("1 ended");
    expect(mail.text).toContain(TEST_COMPANY_PREFIX + "end2");

    // Nothing more is ever made, and a second run changes nothing.
    fn.mockClear();
    const again = await runDailyJob(at("2099-05-01"), scope);
    expect(again).toMatchObject({ drafted: 0, ended: 0 });
    expect(await prisma.invoice.count({ where: { mouId: mou.id, serviceMonth: { gt: 4 } } })).toBe(0);
    expect(fn).not.toHaveBeenCalled();
  }, 180_000);

  it("if the last month is already invoiced, no final invoice is made and nothing is refunded", async () => {
    const mou2 = await agreement("end3b", "2099-07-01");
    // Notice on Jul 1 gives a last day of Jul 31, and July is already invoiced.
    const p = await previewEnding(mou2.id, day("2099-07-01"), at("2099-07-10"));
    expect(p.ok && p.value.plan.finalInvoice).toBeNull();
    expect(p.ok && p.value.plan.lines.join(" ")).toContain("nothing is refunded");
  });

  it("a signed agreement that never paid can be ended, and is marked Ended by the job", async () => {
    const mou = await agreement("end4", "2099-08-03", "SIGNED");
    expect((await end(mou.id, "2099-08-10", "2099-08-10")).ok).toBe(true);
    mockFetch();
    const r = await runDailyJob(at("2099-09-10"), { mouIds: [mou.id] });
    expect(r.ended).toBe(1);
    expect((await prisma.mou.findUniqueOrThrow({ where: { id: mou.id } })).status).toBe("TERMINATED");
  });
});

describe("safety", () => {
  it("a confirm that does not match what was reviewed saves nothing", async () => {
    const mou = await agreement("safe1", "2099-01-03");
    const p = await previewEnding(mou.id, day("2099-01-10"), at("2099-01-10"));
    if (!p.ok) throw new Error(p.error);
    expect((await applyEnding(mou.id, day("2099-01-11"), null, p.value.check, actor, at("2099-01-11"))).ok).toBe(false);
    expect((await applyEnding(mou.id, day("2099-01-10"), null, "wrong", actor, at("2099-01-10"))).ok).toBe(false);
    expect((await prisma.mou.findUniqueOrThrow({ where: { id: mou.id } })).endDate).toBeNull();
  });

  it("pressing confirm twice at the same moment ends it once", async () => {
    const mou = await agreement("safe2", "2099-01-03");
    const p = await previewEnding(mou.id, day("2099-01-10"), at("2099-01-10"));
    if (!p.ok) throw new Error(p.error);
    const results = await Promise.all([
      applyEnding(mou.id, day("2099-01-10"), null, p.value.check, actor, at("2099-01-10")),
      applyEnding(mou.id, day("2099-01-10"), null, p.value.check, actor, at("2099-01-10")),
    ]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(await prisma.auditLog.count({ where: { entityId: mou.id, action: "mou.ending" } })).toBe(1);
  });

  it("refuses a future notice, an agreement billed in arrears, an unknown agreement, and an ended one", async () => {
    const mou = await agreement("safe3", "2099-01-03");
    expect((await previewEnding(mou.id, day("2099-01-20"), at("2099-01-10"))).ok).toBe(false);
    const arrears = await agreement("safe4", "2099-01-03", "ACTIVE", "ARREARS");
    expect((await previewEnding(arrears.id, day("2099-01-10"), at("2099-01-10"))).ok).toBe(false);
    expect((await previewEnding("does-not-exist", day("2099-01-10"), at("2099-01-10"))).ok).toBe(false);
    await prisma.mou.update({ where: { id: mou.id }, data: { status: "TERMINATED" } });
    expect((await previewEnding(mou.id, day("2099-01-10"), at("2099-01-10"))).ok).toBe(false);
  });

  it("an invoice for days after the last day stops the ending", async () => {
    const mou = await agreement("safe5", "2099-01-03");
    await ensureInvoices(mou.id, at("2099-03-01")); // Feb and Mar drafts exist
    const p = await previewEnding(mou.id, day("2099-03-01"), at("2099-03-01")); // last day Mar 31, fine
    expect(p.ok).toBe(true);
    const bad = await previewEnding(mou.id, day("2099-02-02"), at("2099-03-01")); // last day Mar 4 would be fine
    expect(bad.ok).toBe(true);
    await prisma.invoice.create({
      data: {
        number: "INV-2099-09-777", mouId: mou.id, kind: "MONTHLY", status: "DRAFT", isTest: true, serviceYear: 2099, serviceMonth: 9,
        periodStart: new Date("2099-09-01T00:00:00Z"), periodEnd: new Date("2099-09-30T00:00:00Z"), daysBilled: 30, daysInMonth: 30,
        agents: 2, rateCents: 180000, amountCents: 360000, issueDate: new Date("2099-09-01T00:00:00Z"), dueDate: new Date("2099-09-08T00:00:00Z"),
      },
    });
    const refused = await previewEnding(mou.id, day("2099-03-01"), at("2099-03-01"));
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.error).toContain("INV-2099-09-777");
  });
});

describe("cancelling the ending", () => {
  it("works before a final invoice exists, and then the agreement carries on", async () => {
    const mou = await agreement("can1", "2099-01-03");
    await end(mou.id, "2099-01-10", "2099-01-10");
    expect((await cancelEnding(mou.id, actor)).ok).toBe(true);
    const row = await prisma.mou.findUniqueOrThrow({ where: { id: mou.id } });
    expect(row.endDate).toBeNull();
    expect(row.terminationNoticeAt).toBeNull();
    expect(await prisma.auditLog.count({ where: { entityId: mou.id, action: "mou.ending_cancelled" } })).toBe(1);
    // Monthly invoices go on as before, and it can be ended again later.
    expect((await ensureInvoices(mou.id, at("2099-02-01"))).map((d) => d.kind)).toEqual(["MONTHLY"]);
    expect((await cancelEnding(mou.id, actor)).ok).toBe(false); // not ending any more
  });

  it("is refused once the final invoice exists", async () => {
    const mou = await agreement("can2", "2099-03-03");
    await end(mou.id, "2099-03-10", "2099-03-10");
    await ensureInvoices(mou.id, at("2099-04-01")); // makes the FINAL invoice
    const r = await cancelEnding(mou.id, actor);
    expect(r.ok).toBe(false);
    expect((await prisma.mou.findUniqueOrThrow({ where: { id: mou.id } })).endDate).not.toBeNull();
  });
});

describe("confirmation emails", () => {
  const lastDay = new Date("2099-02-09T00:00:00Z");
  const noticeDay = new Date("2099-01-10T00:00:00Z");
  function fetchBodies(fn: ReturnType<typeof vi.fn>) {
    return fn.mock.calls.map((c) => JSON.parse(c[1].body));
  }

  it("emails the client the notice and last day, copies the contacts, tells the team, and writes history", async () => {
    const mou = await agreement("mail1", "2099-01-03");
    await prisma.mou.update({ where: { id: mou.id }, data: { ccEmails: ["copy@example.com"], signerEmail1: "signer-mail1@example.com" } });
    const fn = mockFetch();
    const r = await emailEndingChange({ mouId: mou.id, kind: "ending", lastDay, noticeDay, emailClient: true }, actor);
    expect(r).toBe("sent");
    const bodies = fetchBodies(fn);
    const client = bodies.find((b) => b.to.includes("client-mail1@example.com"));
    expect(client.cc).toEqual(expect.arrayContaining(["copy@example.com", "signer-mail1@example.com"]));
    expect(client.text).toContain("Feb 9, 2099");
    expect(client.text).toContain("Jan 10, 2099");
    expect(client.subject).toBe("Your notice to end the agreement with LexGo Solutions");
    // The team email is separate, so the client never sees the team addresses.
    for (const t of bodies.filter((b) => b !== client)) {
      expect(t.to).not.toContain("client-mail1@example.com");
      expect(t.cc ?? []).not.toContain("client-mail1@example.com");
      expect(t.subject).toContain("is ending their agreement");
    }
    expect(await prisma.auditLog.count({ where: { entityId: mou.id, action: "mou.ending_emailed" } })).toBe(1);
  });

  it("with the tick box off, the client gets nothing and the team still hears", async () => {
    const mou = await agreement("mail2", "2099-01-03");
    const fn = mockFetch();
    const r = await emailEndingChange({ mouId: mou.id, kind: "ending", lastDay, noticeDay, emailClient: false }, actor);
    expect(r).toBe("off");
    for (const b of fetchBodies(fn)) expect(b.to).not.toContain("client-mail2@example.com");
    expect(await prisma.auditLog.count({ where: { entityId: mou.id, action: "mou.ending_emailed" } })).toBe(0);
  });

  it("a failed client email is reported, written in the history, and never undoes the ending", async () => {
    const mou = await agreement("mail3", "2099-01-03");
    expect((await end(mou.id, "2099-01-10", "2099-01-10")).ok).toBe(true);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 500, json: async () => ({ message: "boom" }) }));
    const r = await emailEndingChange({ mouId: mou.id, kind: "ending", lastDay, noticeDay, emailClient: true }, actor);
    expect(r).toBe("failed");
    expect(await prisma.auditLog.count({ where: { entityId: mou.id, action: "mou.ending_email_failed" } })).toBe(1);
    expect((await prisma.mou.findUniqueOrThrow({ where: { id: mou.id } })).endDate).not.toBeNull();
  });

  it("cancelling can tell the client the agreement continues", async () => {
    const mou = await agreement("mail4", "2099-01-03");
    await end(mou.id, "2099-01-10", "2099-01-10");
    const c = await cancelEnding(mou.id, actor);
    if (!c.ok) throw new Error(c.error);
    expect(c.value.wasLastDay.toISOString().slice(0, 10)).toBe("2099-02-09");
    const fn = mockFetch();
    const r = await emailEndingChange({ mouId: mou.id, kind: "cancelled", lastDay: c.value.wasLastDay, emailClient: true }, actor);
    expect(r).toBe("sent");
    const client = fetchBodies(fn).find((b) => b.to.includes("client-mail4@example.com"));
    expect(client.subject).toBe("Your agreement with LexGo Solutions continues");
  });

  it("an unknown agreement sends nothing and does not throw", async () => {
    const fn = mockFetch();
    expect(await emailEndingChange({ mouId: "does-not-exist", kind: "ending", lastDay, noticeDay, emailClient: true }, actor)).toBe("off");
    expect(fn).not.toHaveBeenCalled();
  });
});
