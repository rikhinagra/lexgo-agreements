import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "../db/client";
import { cleanupTestData, TEST_COMPANY_PREFIX } from "../testing/db-helpers";
import { parseCreateMou } from "../validation/mou";
import { createMou, sendToClient } from "./mou";
import { emailMouInvite } from "./mou-email";

const actor = { email: "zztest-actor@example.com", ip: "9.9.9.9" };

async function makeMou(name: string, cc: string[]) {
  const parsed = parseCreateMou({
    companyName: TEST_COMPANY_PREFIX + name, agents: "1", rate: "1800", clientEmail: `client-${name}@example.com`,
    ccEmails: cc, billingMode: "ADVANCE", paymentDueDays: "7", governingLaw: "State of California", paymentMethod: "Bank transfer",
  });
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.fieldErrors));
  return createMou(parsed.value, actor);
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

function mockFetch(status: number, json: unknown) {
  const fn = vi.fn().mockResolvedValue({ ok: status < 300, status, json: async () => json });
  vi.stubGlobal("fetch", fn);
  return fn;
}

describe("emailMouInvite", () => {
  it("emails the main contact, copies the others, and writes a history line", async () => {
    const { mou } = await makeMou("invite-ok", ["copy1@example.com", "copy2@example.com"]);
    const sent = await sendToClient(mou.id, actor);
    if (!sent.ok) throw new Error(sent.error);
    const fn = mockFetch(200, { id: "mail-1" });
    const r = await emailMouInvite(
      { mouId: mou.id, company: sent.value.company, emails: sent.value.emails, link: "https://example.com/mou/tok", expiresAt: sent.value.expiresAt },
      actor,
    );
    expect(r).toEqual({ ok: true });
    const body = JSON.parse(fn.mock.calls[0][1].body);
    expect(body.to).toEqual(["client-invite-ok@example.com"]);
    expect(body.cc).toEqual(["copy1@example.com", "copy2@example.com"]);
    expect(body.html).toContain("https://example.com/mou/tok");
    expect(sent.value.company).toBe(TEST_COMPANY_PREFIX + "invite-ok");
    expect(await prisma.auditLog.count({ where: { entityId: mou.id, action: "mou.emailed" } })).toBe(1);
  });

  it("reports a failure, still writes a history line, and does not throw", async () => {
    const { mou } = await makeMou("invite-fail", []);
    const sent = await sendToClient(mou.id, actor);
    if (!sent.ok) throw new Error(sent.error);
    mockFetch(422, { message: "The domain is not verified." });
    const r = await emailMouInvite(
      { mouId: mou.id, company: sent.value.company, emails: sent.value.emails, link: "https://example.com/mou/tok", expiresAt: sent.value.expiresAt },
      actor,
    );
    expect(r).toEqual({ ok: false, error: "The domain is not verified." });
    expect(await prisma.auditLog.count({ where: { entityId: mou.id, action: "mou.email_failed" } })).toBe(1);
    // The link made by sendToClient stays valid even though the email failed.
    const row = await prisma.mou.findUniqueOrThrow({ where: { id: mou.id } });
    expect(row.status).toBe("SENT");
  });
});
