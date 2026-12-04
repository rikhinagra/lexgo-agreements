import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "../../app/api/cron/daily/route";
import { prisma } from "../db/client";
import { cleanupTestData, TEST_COMPANY_PREFIX } from "../testing/db-helpers";
import { parseCreateMou } from "../validation/mou";
import { runDailyJob } from "./daily-job";
import { ensureInvoices, markInvoicePaid } from "./invoices";
import { createMou } from "./mou";

const actor = { email: "zztest-actor@example.com", ip: null };
// 2099 only, so no real invoice number is used. The job is scoped to the agreements made here.
const at = (iso: string) => new Date(`${iso}T20:00:00Z`);

async function agreement(name: string, start: string, status: "SIGNED" | "ACTIVE") {
  const parsed = parseCreateMou({
    companyName: TEST_COMPANY_PREFIX + name, agents: "2", rate: "1800", clientEmail: `client-${name}@example.com`,
    ccEmails: [], billingMode: "ADVANCE", paymentDueDays: "7", governingLaw: "State of California", paymentMethod: "Bank transfer",
  });
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.fieldErrors));
  const { mou } = await createMou(parsed.value, actor);
  await prisma.mou.update({ where: { id: mou.id }, data: { status, signedAt: at(start), startDate: new Date(`${start}T00:00:00Z`), signerName: "Maria Lopez" } });
  await ensureInvoices(mou.id, at(start));
  return mou;
}
const statusOf = async (mouId: string) => (await prisma.invoice.findMany({ where: { mouId }, orderBy: { issueDate: "asc" } })).map((i) => i.status);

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

describe("overdue", () => {
  it("a sent invoice turns overdue the day after its due date, once, and the team is told", async () => {
    const mou = await agreement("od1", "2099-01-03", "SIGNED");
    await prisma.invoice.updateMany({ where: { mouId: mou.id }, data: { status: "SENT", sentAt: new Date() } }); // due 2099-01-10
    const scope = { mouIds: [mou.id] };
    const fn = mockFetch();

    expect((await runDailyJob(at("2099-01-10"), scope)).overdue).toBe(0); // the due day is still on time
    expect(await statusOf(mou.id)).toEqual(["SENT"]);
    expect(fn).not.toHaveBeenCalled();

    const r = await runDailyJob(at("2099-01-11"), scope);
    expect(r.overdue).toBe(1);
    expect(await statusOf(mou.id)).toEqual(["OVERDUE"]);
    expect(await prisma.auditLog.count({ where: { entityId: mou.id, action: "invoice.overdue" } })).toBe(1);
    const mail = JSON.parse(fn.mock.calls[0][1].body);
    expect(mail.subject).toContain("1 overdue");
    expect(mail.text).toContain(TEST_COMPANY_PREFIX + "od1");

    // The same day again: nothing changes and no second email.
    const again = await runDailyJob(at("2099-01-11"), scope);
    expect(again.overdue).toBe(0);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("drafts, paid and voided invoices are never marked overdue", async () => {
    const mou = await agreement("od2", "2099-02-03", "SIGNED"); // draft, due 2099-02-10
    const m2 = await agreement("od3", "2099-02-03", "SIGNED");
    await prisma.invoice.updateMany({ where: { mouId: m2.id }, data: { status: "PAID", paidAt: new Date() } });
    const m3 = await agreement("od4", "2099-02-03", "SIGNED");
    await prisma.invoice.updateMany({ where: { mouId: m3.id }, data: { status: "VOID", voidedAt: new Date() } });
    mockFetch();
    const r = await runDailyJob(at("2099-03-20"), { mouIds: [mou.id, m2.id, m3.id] });
    expect(r.overdue).toBe(0);
    expect(await statusOf(mou.id)).toEqual(["DRAFT"]);
    expect(await statusOf(m2.id)).toEqual(["PAID"]);
    expect(await statusOf(m3.id)).toEqual(["VOID"]);
  });

  it("an overdue invoice can still be paid, and then the agreement becomes Active", async () => {
    const mou = await agreement("od5", "2099-04-03", "SIGNED");
    await prisma.invoice.updateMany({ where: { mouId: mou.id }, data: { status: "SENT", sentAt: new Date() } });
    mockFetch();
    await runDailyJob(at("2099-04-20"), { mouIds: [mou.id] });
    const [inv] = await prisma.invoice.findMany({ where: { mouId: mou.id } });
    expect(inv.status).toBe("OVERDUE");
    const paid = await markInvoicePaid(inv.id, actor);
    expect(paid.ok && paid.value.activated).toBe(true);
    expect(await statusOf(mou.id)).toEqual(["PAID"]);
  });
});

describe("monthly drafts", () => {
  it("only an Active agreement gets next month's draft, and the team gets one email", async () => {
    const active = await agreement("md1", "2099-05-05", "ACTIVE");
    const unpaid = await agreement("md2", "2099-05-05", "SIGNED");
    const fn = mockFetch();
    const r = await runDailyJob(at("2099-06-01"), { mouIds: [active.id, unpaid.id] });
    expect(r.drafted).toBe(1);
    expect(await statusOf(active.id)).toEqual(["DRAFT", "DRAFT"]);
    expect(await statusOf(unpaid.id)).toEqual(["DRAFT"]);
    expect(fn).toHaveBeenCalledTimes(1);
    const mail = JSON.parse(fn.mock.calls[0][1].body);
    expect(mail.subject).toContain("1 new draft invoice");
    expect(mail.text).toContain("Nothing was sent to any client");
    expect(mail.text).not.toContain(TEST_COMPANY_PREFIX + "md2");
    // Only drafts were made. No email went to a client.
    for (const call of fn.mock.calls) expect(JSON.parse(call[1].body).to).not.toContain("client-md1@example.com");
  });

  it("running the job again the same day makes nothing new and sends nothing", async () => {
    const active = await agreement("md3", "2099-07-05", "ACTIVE");
    const fn = mockFetch();
    const scope = { mouIds: [active.id] };
    expect((await runDailyJob(at("2099-08-01"), scope)).drafted).toBe(1);
    const again = await runDailyJob(at("2099-08-01"), scope);
    expect(again.drafted).toBe(0);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(await prisma.invoice.count({ where: { mouId: active.id } })).toBe(2);
  });

  it("a missed day is caught up the next time, and a failed email does not undo the drafts", async () => {
    const active = await agreement("md4", "2099-09-05", "ACTIVE");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 500, json: async () => ({ message: "boom" }) }));
    const r = await runDailyJob(at("2099-11-20"), { mouIds: [active.id] });
    expect(r.drafted).toBe(2);
    expect(r.emailed).toBe(false);
    expect(await prisma.invoice.count({ where: { mouId: active.id } })).toBe(3);
  });

  it("does nothing, and sends nothing, when there is nothing to do", async () => {
    const active = await agreement("md5", "2099-12-05", "ACTIVE");
    const fn = mockFetch();
    const r = await runDailyJob(at("2099-12-20"), { mouIds: [active.id] });
    expect(r).toEqual({ overdue: 0, drafted: 0, ended: 0, problems: 0, emailed: false });
    expect(fn).not.toHaveBeenCalled();
  });
});

describe("the daily web address", () => {
  const call = (auth?: string) => GET(new Request("http://localhost/api/cron/daily", { headers: auth ? { authorization: auth } : {} }));
  const original = process.env.CRON_SECRET;
  afterEach(() => {
    if (original === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = original;
  });

  it("refuses to run when no secret is set", async () => {
    delete process.env.CRON_SECRET;
    expect((await call("Bearer anything-at-all-123456")).status).toBe(503);
  });
  it("refuses a short secret", async () => {
    process.env.CRON_SECRET = "short";
    expect((await call("Bearer short")).status).toBe(503);
  });
  it("refuses a missing or wrong secret", async () => {
    process.env.CRON_SECRET = "a-long-test-secret-value-1234";
    expect((await call()).status).toBe(401);
    expect((await call("Bearer wrong-secret-value-123456")).status).toBe(401);
    expect((await call("a-long-test-secret-value-1234")).status).toBe(401);
  });
});
