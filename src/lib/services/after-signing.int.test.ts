import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "../db/client";
import { cleanupTestData, codeForToken, TEST_COMPANY_PREFIX } from "../testing/db-helpers";
import { parseCreateMou, parseWith, signMouSchema } from "../validation/mou";
import { afterSigning } from "./after-signing";
import { signMou } from "./client-mou";
import { buildSignedPdf, pdfFileName } from "./mou-copy";
import { createMou } from "./mou";

// Signing here is real time, so keep invoices out. Invoice numbers are tested in invoices.int.test.ts.
vi.mock("./invoices", () => ({ ensureInvoices: async () => [] }));

const actor = { email: "zztest-actor@example.com", ip: "9.9.9.9" };
const meta = { ip: "203.0.113.9", userAgent: "ZZTEST browser" };

async function signed(name: string, cc: string[] = []) {
  const parsed = parseCreateMou({
    companyName: TEST_COMPANY_PREFIX + name, agents: "2", rate: "1800", clientEmail: `client-${name}@example.com`,
    ccEmails: cc, billingMode: "ADVANCE", paymentDueDays: "7", governingLaw: "State of California", paymentMethod: "Bank transfer",
  });
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.fieldErrors));
  const { mou, token } = await createMou(parsed.value, actor);
  const code = await codeForToken(token);
  const sign = parseWith(signMouSchema, {
    signerName: "Maria Lopez", signerTitle: "Owner", signerEmail1: `maria-${name}@example.com`, signerPhone1: "555 123 4567",
    signerEmail2: `second-${name}@example.com`, signerPhone2: "", signatureTyped: "Maria Lopez", agree: "on", code,
  });
  if (!sign.ok) throw new Error(JSON.stringify(sign.fieldErrors));
  const r = await signMou(token, sign.value, meta);
  if (!r.ok) throw new Error(r.error);
  return mou;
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

describe("the signed PDF", () => {
  it("is a real PDF for a signed MOU, and nothing for an unsigned one", async () => {
    const mou = await signed("pdf-ok");
    const pdf = await buildSignedPdf(mou.id);
    expect(pdf).not.toBeNull();
    expect(Buffer.from(pdf!.bytes.slice(0, 5)).toString()).toBe("%PDF-");
    expect(pdf!.filename).toBe("Signed MOU - ZZTEST pdf-ok.pdf");
    expect(await buildSignedPdf("does-not-exist")).toBeNull();

    const parsed = parseCreateMou({
      companyName: TEST_COMPANY_PREFIX + "pdf-unsigned", agents: "1", rate: "1800", clientEmail: "x@example.com",
      ccEmails: [], billingMode: "ADVANCE", paymentDueDays: "7", governingLaw: "State of California", paymentMethod: "Bank transfer",
    });
    if (!parsed.ok) throw new Error("bad");
    const draft = await createMou(parsed.value, actor);
    expect(await buildSignedPdf(draft.mou.id)).toBeNull();
  });
  it("makes a safe file name", () => {
    expect(pdfFileName("Acme / Dental: \"A\" <B>")).toBe("Signed MOU - Acme Dental A B.pdf");
    expect(pdfFileName("你好")).toBe("Signed MOU - LexGo.pdf");
  });
});

describe("afterSigning", () => {
  it("emails the signed PDF to the signer with the others copied, and to the team", async () => {
    const mou = await signed("after-ok", ["copy@example.com"]);
    const fn = mockFetch(200, { id: "mail-1" });
    await afterSigning(mou.id);
    const bodies = fn.mock.calls.map((c) => JSON.parse(c[1].body));
    const client = bodies.find((b) => b.to.includes("maria-after-ok@example.com"));
    expect(client).toBeTruthy();
    expect(client.cc).toEqual(expect.arrayContaining(["second-after-ok@example.com", "client-after-ok@example.com", "copy@example.com"]));
    expect(client.attachments).toHaveLength(1);
    expect(Buffer.from(client.attachments[0].content, "base64").subarray(0, 5).toString()).toBe("%PDF-");
    // The team email carries the same attachment. Real admins get it only when their tick is on.
    const team = bodies.filter((b) => b !== client);
    for (const t of team) expect(t.attachments).toHaveLength(1);
    expect(await prisma.auditLog.count({ where: { entityId: mou.id, action: "mou.copy_emailed" } })).toBe(1);
  });

  it("a failed email writes a history line and does not throw", async () => {
    const mou = await signed("after-fail");
    mockFetch(500, { message: "boom" });
    await expect(afterSigning(mou.id)).resolves.toBeUndefined();
    expect(await prisma.auditLog.count({ where: { entityId: mou.id, action: "mou.copy_email_failed" } })).toBe(1);
  });
});
