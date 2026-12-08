import { describe, expect, it } from "vitest";
import { parseWith } from "./mou";
import { settingsSchema } from "./settings";

const good = {
  providerLegalName: "LexGo Solutions LLC", providerSignatoryName: "Rikhi Singh", providerSignatoryTitle: "Director",
  defaultPaymentMethod: "Bank transfer (ACH or wire)", defaultGoverningLaw: "State of California", defaultRate: "1800", defaultPaymentDueDays: "7",
};

describe("settingsSchema", () => {
  it("accepts a good form and turns the rate into cents", () => {
    const r = parseWith(settingsSchema, good);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.defaultRate).toBe(180000);
      expect(r.value.defaultPaymentDueDays).toBe(7);
      expect(r.value.providerLegalName).toBe("LexGo Solutions LLC");
    }
    const withCents = parseWith(settingsSchema, { ...good, defaultRate: "1,800.50" });
    expect(withCents.ok && withCents.value.defaultRate).toBe(180050);
  });
  it("trims spaces and refuses empty words", () => {
    const r = parseWith(settingsSchema, { ...good, providerLegalName: "  Acme  " });
    expect(r.ok && r.value.providerLegalName).toBe("Acme");
    expect(parseWith(settingsSchema, { ...good, providerLegalName: "   " }).ok).toBe(false);
    expect(parseWith(settingsSchema, { ...good, defaultPaymentMethod: "" }).ok).toBe(false);
    expect(parseWith(settingsSchema, { ...good, providerSignatoryName: "x" }).ok).toBe(false);
  });
  it("refuses a rate that is too small, too big or not money, and bad days", () => {
    for (const rate of ["0", "0.5", "100001", "abc", ""]) expect(parseWith(settingsSchema, { ...good, defaultRate: rate }).ok, rate).toBe(false);
    for (const days of ["-1", "91", "1.5", "x", ""]) expect(parseWith(settingsSchema, { ...good, defaultPaymentDueDays: days }).ok, days).toBe(false);
    expect(parseWith(settingsSchema, { ...good, defaultPaymentDueDays: "0" }).ok).toBe(true);
  });
  it("refuses words that are too long", () => {
    expect(parseWith(settingsSchema, { ...good, providerLegalName: "x".repeat(121) }).ok).toBe(false);
    expect(parseWith(settingsSchema, { ...good, defaultPaymentMethod: "x".repeat(201) }).ok).toBe(false);
  });
});

describe("a blank days box on a new agreement", () => {
  it("is refused and does not quietly become zero", async () => {
    const { parseCreateMou } = await import("./mou");
    const base = { companyName: "Acme Co", agents: "1", rate: "1800", clientEmail: "a@example.com", ccEmails: [], billingMode: "ADVANCE", governingLaw: "State of California", paymentMethod: "Bank transfer" };
    expect(parseCreateMou({ ...base, paymentDueDays: "" }).ok).toBe(false);
    expect(parseCreateMou({ ...base, paymentDueDays: "  " }).ok).toBe(false);
    const zero = parseCreateMou({ ...base, paymentDueDays: "0" });
    expect(zero.ok && zero.value.paymentDueDays).toBe(0);
    const seven = parseCreateMou({ ...base, paymentDueDays: "7" });
    expect(seven.ok && seven.value.paymentDueDays).toBe(7);
  });
});
