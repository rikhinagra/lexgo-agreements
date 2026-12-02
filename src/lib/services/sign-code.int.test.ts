import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "../db/client";
import { CODE_MAX_WRONG_TRIES } from "../sign-code";
import { cleanupTestData, TEST_COMPANY_PREFIX } from "../testing/db-helpers";
import { parseCreateMou, parseWith, signMouSchema } from "../validation/mou";
import { signMou } from "./client-mou";
import { createMou } from "./mou";
import { createSignCode } from "./sign-code";
import { sendSignCode } from "./sign-code-send";

const actor = { email: "zztest-actor@example.com", ip: "9.9.9.9" };
const meta = { ip: "203.0.113.8", userAgent: "ZZTEST browser" };

async function makeMou(name: string) {
  const parsed = parseCreateMou({
    companyName: TEST_COMPANY_PREFIX + name, agents: "2", rate: "1800", clientEmail: `client-${name}@example.com`,
    ccEmails: [], billingMode: "ADVANCE", paymentDueDays: "7", governingLaw: "State of California", paymentMethod: "Bank transfer",
  });
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.fieldErrors));
  return createMou(parsed.value, actor);
}

function input(code: string) {
  const r = parseWith(signMouSchema, {
    signerName: "Maria Lopez", signerTitle: "Owner", signerEmail1: "maria@example.com", signerPhone1: "555 123 4567",
    signerEmail2: "", signerPhone2: "", signatureTyped: "Maria Lopez", agree: "on", code,
  });
  if (!r.ok) throw new Error(JSON.stringify(r.fieldErrors));
  return r.value;
}

const wrongOf = (code: string) => (code === "000000" ? "111111" : "000000");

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

function mockFetch(status: number, json: unknown) {
  const fn = vi.fn().mockResolvedValue({ ok: status < 300, status, json: async () => json });
  vi.stubGlobal("fetch", fn);
  return fn;
}

describe("the schema", () => {
  it("needs six digits and ignores spaces", () => {
    const base = {
      signerName: "Maria Lopez", signerTitle: "Owner", signerEmail1: "maria@example.com", signerPhone1: "555 123 4567",
      signerEmail2: "", signerPhone2: "", signatureTyped: "Maria Lopez", agree: "on",
    };
    expect(parseWith(signMouSchema, { ...base, code: "" }).ok).toBe(false);
    expect(parseWith(signMouSchema, { ...base, code: "12345" }).ok).toBe(false);
    expect(parseWith(signMouSchema, { ...base, code: "12a456" }).ok).toBe(false);
    const ok = parseWith(signMouSchema, { ...base, code: "123 456" });
    expect(ok.ok && ok.value.code).toBe("123456");
  });
});

describe("signing with a code", () => {
  it("the right code signs, marks the email verified, and cannot be used twice", async () => {
    const { mou, token } = await makeMou("code-ok");
    const { code } = await createSignCode(mou, null);
    const r = await signMou(token, input(code), meta);
    expect(r.ok).toBe(true);
    const row = await prisma.mou.findUniqueOrThrow({ where: { id: mou.id } });
    expect(row.emailVerifiedAt).not.toBeNull();
    const used = await prisma.signCode.findFirstOrThrow({ where: { mouId: mou.id } });
    expect(used.usedAt).not.toBeNull();
    const again = await signMou(token, input(code), meta);
    expect(again.ok).toBe(false);
  });

  it("a wrong code does not sign, and is counted", async () => {
    const { mou, token } = await makeMou("code-wrong");
    const { code } = await createSignCode(mou, null);
    const r = await signMou(token, input(wrongOf(code)), meta);
    expect(r.ok).toBe(false);
    expect((await prisma.mou.findUniqueOrThrow({ where: { id: mou.id } })).status).not.toBe("SIGNED");
    expect((await prisma.signCode.findFirstOrThrow({ where: { mouId: mou.id } })).attempts).toBe(1);
    // The right code still works after one wrong try.
    expect((await signMou(token, input(code), meta)).ok).toBe(true);
  });

  it("no code asked for means nothing is signed", async () => {
    const { mou, token } = await makeMou("code-none");
    const r = await signMou(token, input("123456"), meta);
    expect(r.ok).toBe(false);
    expect((await prisma.mou.findUniqueOrThrow({ where: { id: mou.id } })).status).not.toBe("SIGNED");
  });

  it("an old code stops working when a new one is made", async () => {
    const { mou, token } = await makeMou("code-old");
    const first = await createSignCode(mou, null);
    const second = await createSignCode(mou, null);
    if (first.code !== second.code) expect((await signMou(token, input(first.code), meta)).ok).toBe(false);
    expect((await signMou(token, input(second.code), meta)).ok).toBe(true);
  });

  it("an expired code is refused", async () => {
    const { mou, token } = await makeMou("code-expired");
    const { code } = await createSignCode(mou, null);
    const later = new Date(Date.now() + 11 * 60_000);
    const r = await signMou(token, input(code), meta, later);
    expect(r.ok).toBe(false);
    // Still fine inside the 10 minutes.
    const soon = new Date(Date.now() + 9 * 60_000);
    expect((await signMou(token, input(code), meta, soon)).ok).toBe(true);
  });

  it("after too many wrong tries even the right code is locked", async () => {
    const { mou, token } = await makeMou("code-lock");
    const { code } = await createSignCode(mou, null);
    for (let i = 0; i < CODE_MAX_WRONG_TRIES; i++) expect((await signMou(token, input(wrongOf(code)), meta)).ok).toBe(false);
    const r = await signMou(token, input(code), meta);
    expect(r.ok).toBe(false);
    expect((await prisma.mou.findUniqueOrThrow({ where: { id: mou.id } })).status).not.toBe("SIGNED");
    // A new code clears the lock.
    const fresh = await createSignCode(mou, null);
    expect((await signMou(token, input(fresh.code), meta)).ok).toBe(true);
  });

  it("a code from one MOU does not work on another", async () => {
    const a = await makeMou("code-a");
    const b = await makeMou("code-b");
    await createSignCode(b.mou, null);
    const mine = await createSignCode(a.mou, null);
    const r = await signMou(b.token, input(mine.code), meta);
    expect(r.ok).toBe(false);
  });

  it("many guesses at the same moment cannot beat the limit", async () => {
    const { mou, token } = await makeMou("code-parallel");
    const { code } = await createSignCode(mou, null);
    const guesses = Array.from({ length: 20 }, (_, i) => String(i).padStart(6, "0")).filter((g) => g !== code);
    await Promise.all(guesses.map((g) => signMou(token, input(g), meta)));
    const row = await prisma.signCode.findFirstOrThrow({ where: { mouId: mou.id } });
    expect(row.attempts).toBeLessThanOrEqual(CODE_MAX_WRONG_TRIES);
  });
});

describe("sending the code", () => {
  it("emails the main contact with the code, and the code works", async () => {
    const { mou, token } = await makeMou("send-ok");
    const fn = mockFetch(200, { id: "mail-1" });
    const r = await sendSignCode(token, "198.51.100.1");
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value.maskedTo).toBe("c***@example.com");
    const body = JSON.parse(fn.mock.calls[0][1].body);
    expect(body.to).toEqual(["client-send-ok@example.com"]);
    const code = String(body.text).match(/\b(\d{6})\b/)?.[1];
    expect(code).toBeTruthy();
    expect(body.subject).toContain(code);
    expect(await prisma.auditLog.count({ where: { entityId: mou.id, action: "mou.code_sent" } })).toBe(1);
    expect((await signMou(token, input(code!), meta)).ok).toBe(true);
  });

  it("asking again too fast is refused", async () => {
    const { token } = await makeMou("send-fast");
    mockFetch(200, { id: "mail-1" });
    expect((await sendSignCode(token, "198.51.100.2")).ok).toBe(true);
    expect((await sendSignCode(token, "198.51.100.2")).ok).toBe(false);
    const later = new Date(Date.now() + 90_000);
    expect((await sendSignCode(token, "198.51.100.2", later)).ok).toBe(true);
  });

  it("stops after five codes in an hour", async () => {
    const { token } = await makeMou("send-limit");
    mockFetch(200, { id: "mail-1" });
    const t0 = Date.now();
    for (let i = 0; i < 5; i++) expect((await sendSignCode(token, null, new Date(t0 + i * 90_000))).ok).toBe(true);
    expect((await sendSignCode(token, null, new Date(t0 + 5 * 90_000))).ok).toBe(false);
  });

  it("a failed email gives an error and does not block the next try", async () => {
    const { mou, token } = await makeMou("send-fail");
    mockFetch(500, { message: "boom" });
    const r = await sendSignCode(token, "198.51.100.3");
    expect(r.ok).toBe(false);
    expect(await prisma.signCode.count({ where: { mouId: mou.id } })).toBe(0);
    expect(await prisma.auditLog.count({ where: { entityId: mou.id, action: "mou.code_send_failed" } })).toBe(1);
    mockFetch(200, { id: "mail-2" });
    expect((await sendSignCode(token, "198.51.100.3")).ok).toBe(true);
  });

  it("refuses a bad link", async () => {
    mockFetch(200, { id: "x" });
    expect((await sendSignCode("q".repeat(43), null)).ok).toBe(false);
  });
});
