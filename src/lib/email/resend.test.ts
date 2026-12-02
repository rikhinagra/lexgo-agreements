import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emailIsConfigured, sendEmail } from "./resend";

const base = { subject: "Hello", html: "<p>Hi</p>", text: "Hi" };

beforeEach(() => {
  process.env.RESEND_API_KEY = "re_testkey";
  process.env.EMAIL_FROM = "LexGo Agreements <agreements@send.example.com>";
  process.env.EMAIL_REPLY_TO = "hello@example.com";
});
afterEach(() => {
  vi.unstubAllGlobals();
});

function mockFetch(status: number, json: unknown) {
  const fn = vi.fn().mockResolvedValue({ ok: status >= 200 && status < 300, status, json: async () => json });
  vi.stubGlobal("fetch", fn);
  return fn;
}

describe("sendEmail", () => {
  it("attaches files as base64, and sends no attachments key when there are none", async () => {
    const fn = mockFetch(200, { id: "abc" });
    await sendEmail({ ...base, to: ["a@example.com"], attachments: [{ filename: "x.pdf", content: new Uint8Array([37, 80, 68, 70]) }] });
    expect(JSON.parse(fn.mock.calls[0][1].body).attachments).toEqual([{ filename: "x.pdf", content: Buffer.from("%PDF").toString("base64") }]);
    await sendEmail({ ...base, to: ["a@example.com"] });
    expect(JSON.parse(fn.mock.calls[1][1].body).attachments).toBeUndefined();
  });

  it("sends the right request and returns the id", async () => {
    const fn = mockFetch(200, { id: "abc123" });
    const r = await sendEmail({ ...base, to: ["Maria@Example.com "], cc: ["copy@example.com"], idempotencyKey: "k1" });
    expect(r).toEqual({ ok: true, id: "abc123" });
    const [url, init] = fn.mock.calls[0];
    expect(url).toBe("https://api.resend.com/emails");
    expect(init.headers.Authorization).toBe("Bearer re_testkey");
    expect(init.headers["Idempotency-Key"]).toBe("k1");
    const body = JSON.parse(init.body);
    expect(body.to).toEqual(["maria@example.com"]);
    expect(body.cc).toEqual(["copy@example.com"]);
    expect(body.reply_to).toBe("hello@example.com");
    expect(body.from).toContain("agreements@send.example.com");
  });

  it("does not copy someone who is already in To, and drops duplicates", async () => {
    const fn = mockFetch(200, { id: "x" });
    await sendEmail({ ...base, to: ["a@example.com", "A@example.com"], cc: ["a@example.com", "b@example.com", "b@example.com"] });
    const body = JSON.parse(fn.mock.calls[0][1].body);
    expect(body.to).toEqual(["a@example.com"]);
    expect(body.cc).toEqual(["b@example.com"]);
  });

  it("leaves cc out when there is nobody to copy", async () => {
    const fn = mockFetch(200, { id: "x" });
    await sendEmail({ ...base, to: ["a@example.com"], cc: [] });
    expect("cc" in JSON.parse(fn.mock.calls[0][1].body)).toBe(false);
  });

  it("returns an error and does not call the service when nobody is listed", async () => {
    const fn = mockFetch(200, { id: "x" });
    const r = await sendEmail({ ...base, to: ["  "] });
    expect(r.ok).toBe(false);
    expect(fn).not.toHaveBeenCalled();
  });

  it("returns an error when email is not set up", async () => {
    delete process.env.RESEND_API_KEY;
    const fn = mockFetch(200, { id: "x" });
    const r = await sendEmail({ ...base, to: ["a@example.com"] });
    expect(r.ok).toBe(false);
    expect(fn).not.toHaveBeenCalled();
    expect(emailIsConfigured()).toBe(false);
  });

  it("returns the service message on a refusal and never throws", async () => {
    mockFetch(422, { message: "The domain is not verified." });
    expect(await sendEmail({ ...base, to: ["a@example.com"] })).toEqual({ ok: false, error: "The domain is not verified." });
  });

  it("returns a plain error when the network fails", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("boom")));
    const r = await sendEmail({ ...base, to: ["a@example.com"] });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).not.toContain("boom");
  });
});
