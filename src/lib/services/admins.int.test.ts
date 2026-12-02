import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "../db/client";
import { cleanupTestData, codeForToken, makeTestAdmin, TEST_COMPANY_PREFIX, TEST_EMAIL_PREFIX } from "../testing/db-helpers";
import { parseCreateMou, signMouSchema, parseWith } from "../validation/mou";
import { createAdmin, getNotifyRecipients, listAdmins, updateAdmin } from "./admins";
import { notifyAdminsOfQuestion, notifyAdminsOfSigning } from "./admin-notify";
import { askQuestion, signMou } from "./client-mou";
import { createMou, sendToClient } from "./mou";

const meta = { ip: "203.0.113.7", userAgent: "ZZTEST browser" };
const input = (over: Partial<{ name: string; email: string; notifyOnSign: boolean; notifyOnQuestion: boolean; active: boolean }> = {}) => ({
  name: "ZZTEST Person", email: `${TEST_EMAIL_PREFIX}p-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`,
  notifyOnSign: true, notifyOnQuestion: true, active: true, ...over,
});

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
  process.env.APP_URL = "https://app.example.com";
});
afterEach(() => vi.unstubAllGlobals());

// Every email in these tests goes to a fake service. Nothing real is ever sent.
function mockFetch() {
  const fn = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ id: "mail-x" }) });
  vi.stubGlobal("fetch", fn);
  return fn;
}

describe("admins", () => {
  it("adds an admin with the two ticks and lists them without a password", async () => {
    const me = await makeTestAdmin("addme");
    const r = await createAdmin(input({ notifyOnQuestion: false }), { id: me.id, email: me.email });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const row = (await listAdmins()).find((a) => a.id === r.value.id)!;
    expect(row.notifyOnSign).toBe(true);
    expect(row.notifyOnQuestion).toBe(false);
    expect(row.canSignIn).toBe(false);
    expect(await prisma.auditLog.count({ where: { entityType: "Admin", entityId: r.value.id, action: "admin.created" } })).toBe(1);
  });

  it("refuses a second admin with the same email, in any letter case", async () => {
    const me = await makeTestAdmin("dup");
    const first = input();
    expect((await createAdmin(first, { id: me.id, email: me.email })).ok).toBe(true);
    const again = await createAdmin({ ...first, email: first.email.toUpperCase().toLowerCase() }, { id: me.id, email: me.email });
    expect(again).toEqual({ ok: false, error: "An admin with this email already exists." });
  });

  it("changes ticks and writes what changed to the history", async () => {
    const me = await makeTestAdmin("edit");
    const created = await createAdmin(input(), { id: me.id, email: me.email });
    if (!created.ok) throw new Error(created.error);
    const id = created.value.id;
    const before = (await listAdmins()).find((a) => a.id === id)!;
    const r = await updateAdmin(id, { name: before.name, email: before.email, active: true, notifyOnSign: true, notifyOnQuestion: false }, { id: me.id, email: me.email });
    expect(r.ok).toBe(true);
    const log = await prisma.auditLog.findFirstOrThrow({ where: { entityId: id, action: "admin.updated" } });
    expect(log.detail).toEqual({ notifyOnQuestion: { from: true, to: false } });
  });

  it("does not let you switch yourself off", async () => {
    const me = await makeTestAdmin("self");
    const r = await updateAdmin(me.id, { name: me.name, email: me.email, active: false, notifyOnSign: true, notifyOnQuestion: true }, { id: me.id, email: me.email });
    expect(r).toEqual({ ok: false, error: "You cannot switch yourself off." });
    expect((await prisma.admin.findUniqueOrThrow({ where: { id: me.id } })).active).toBe(true);
  });

  it("switching someone off signs them out and removes them from the email lists", async () => {
    const me = await makeTestAdmin("off");
    const other = await makeTestAdmin("off-other");
    await prisma.session.create({ data: { adminId: other.id, tokenHash: `zz-${Date.now()}-${Math.random()}`, expiresAt: new Date(Date.now() + 3_600_000) } });
    expect(await getNotifyRecipients("sign")).toContain(other.email);
    const r = await updateAdmin(other.id, { name: other.name, email: other.email, active: false, notifyOnSign: true, notifyOnQuestion: true }, { id: me.id, email: me.email });
    expect(r.ok).toBe(true);
    expect(await prisma.session.count({ where: { adminId: other.id } })).toBe(0);
    expect(await getNotifyRecipients("sign")).not.toContain(other.email);
    expect(await getNotifyRecipients("question")).not.toContain(other.email);
  });

  it("only lists people who ticked the right box", async () => {
    const me = await makeTestAdmin("lists");
    const a = await createAdmin(input({ notifyOnSign: true, notifyOnQuestion: false }), { id: me.id, email: me.email });
    const b = await createAdmin(input({ notifyOnSign: false, notifyOnQuestion: true }), { id: me.id, email: me.email });
    if (!a.ok || !b.ok) throw new Error("setup");
    const emailOf = async (id: string) => (await prisma.admin.findUniqueOrThrow({ where: { id } })).email;
    const sign = await getNotifyRecipients("sign");
    const question = await getNotifyRecipients("question");
    expect(sign).toContain(await emailOf(a.value.id));
    expect(sign).not.toContain(await emailOf(b.value.id));
    expect(question).toContain(await emailOf(b.value.id));
    expect(question).not.toContain(await emailOf(a.value.id));
  });
});

async function signedMou(name: string) {
  const parsed = parseCreateMou({
    companyName: TEST_COMPANY_PREFIX + name, agents: "2", rate: "1800", clientEmail: `client-${name}@example.com`,
    ccEmails: [], billingMode: "ADVANCE", paymentDueDays: "7", governingLaw: "State of California", paymentMethod: "Bank transfer",
  });
  if (!parsed.ok) throw new Error("bad");
  const { mou, token } = await createMou(parsed.value, { email: "zztest-actor@example.com", ip: null });
  void sendToClient;
  const code = await codeForToken(token);
  const sign = parseWith(signMouSchema, {
    signerName: "Maria Lopez", signerTitle: "Owner", signerEmail1: "maria@example.com", signerPhone1: "555 123 4567",
    signerEmail2: "", signerPhone2: "", signatureTyped: "Maria Lopez", agree: "on", code,
  });
  if (!sign.ok) throw new Error("bad sign");
  const r = await signMou(token, sign.value, meta);
  if (!r.ok) throw new Error(r.error);
  return { mou, token };
}

describe("team emails", () => {
  it("emails the ticked admins when a client signs, with the details, and writes a history line", async () => {
    const me = await makeTestAdmin("notify-sign");
    const yes = await createAdmin(input({ notifyOnSign: true }), { id: me.id, email: me.email });
    const no = await createAdmin(input({ notifyOnSign: false }), { id: me.id, email: me.email });
    if (!yes.ok || !no.ok) throw new Error("setup");
    const { mou } = await signedMou("notify-sign");
    const fn = mockFetch();
    await notifyAdminsOfSigning(mou.id);
    expect(fn).toHaveBeenCalledTimes(1);
    const body = JSON.parse(fn.mock.calls[0][1].body);
    const yesEmail = (await prisma.admin.findUniqueOrThrow({ where: { id: yes.value.id } })).email;
    const noEmail = (await prisma.admin.findUniqueOrThrow({ where: { id: no.value.id } })).email;
    expect(body.to).toContain(yesEmail);
    expect(body.to).not.toContain(noEmail);
    expect(body.subject).toContain(TEST_COMPANY_PREFIX + "notify-sign");
    expect(body.html).toContain("Maria Lopez");
    expect(body.html).toContain("$3,600.00");
    expect(body.html).toContain(`https://app.example.com/admin/mous/${mou.id}`);
    expect(fn.mock.calls[0][1].headers["Idempotency-Key"]).toBe(`admins-signed-${mou.id}`);
    expect(await prisma.auditLog.count({ where: { entityId: mou.id, action: "mou.team_emailed" } })).toBe(1);
  });

  it("emails the ticked admins with the question text, and never throws when the service is down", async () => {
    const me = await makeTestAdmin("notify-q");
    const yes = await createAdmin(input({ notifyOnQuestion: true }), { id: me.id, email: me.email });
    if (!yes.ok) throw new Error("setup");
    const { mou, token } = await signedMou("notify-q");
    void token;
    const q = await prisma.question.create({ data: { mouId: mou.id, body: "Can we start on the 5th? <b>thanks</b>", replyEmail: "maria@example.com" } });
    const fn = mockFetch();
    await notifyAdminsOfQuestion({ mouId: mou.id, questionId: q.id, body: q.body, replyEmail: q.replyEmail });
    const body = JSON.parse(fn.mock.calls[0][1].body);
    expect(body.html).toContain("Can we start on the 5th? &lt;b&gt;thanks&lt;/b&gt;");
    expect(body.html).not.toContain("<b>thanks</b>");
    expect(body.text).toContain("maria@example.com");

    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("down")));
    await expect(notifyAdminsOfQuestion({ mouId: mou.id, questionId: q.id + "x", body: q.body, replyEmail: q.replyEmail })).resolves.toBeUndefined();
    expect(await prisma.auditLog.count({ where: { entityId: mou.id, action: "mou.team_email_failed" } })).toBe(1);
  });

  it("askQuestion returns the ids needed for the email", async () => {
    const { mou, token } = await (async () => {
      const parsed = parseCreateMou({
        companyName: TEST_COMPANY_PREFIX + "ask-ids", agents: "1", rate: "1800", clientEmail: "client-ask@example.com",
        ccEmails: [], billingMode: "ADVANCE", paymentDueDays: "7", governingLaw: "State of California", paymentMethod: "Bank transfer",
      });
      if (!parsed.ok) throw new Error("bad");
      return createMou(parsed.value, { email: "zztest-actor@example.com", ip: null });
    })();
    const r = await askQuestion(token, { body: "A real question here" }, meta);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.mouId).toBe(mou.id);
      expect(r.value.replyEmail).toBe("client-ask@example.com");
      expect(await prisma.question.findUnique({ where: { id: r.value.questionId } })).not.toBeNull();
    }
  });
});
