import { describe, expect, it } from "vitest";
import { leavesNoSigner } from "./admin-rules";
import { adminSchema } from "./validation/admin";

describe("leavesNoSigner", () => {
  it("refuses when the last signer would be removed", () => {
    expect(leavesNoSigner({ wasSigner: true, willBeSigner: false, othersCount: 0 })).toBe(true);
  });
  it("allows it when someone else is still told", () => {
    expect(leavesNoSigner({ wasSigner: true, willBeSigner: false, othersCount: 1 })).toBe(false);
  });
  it("allows changes that keep this person as a signer", () => {
    expect(leavesNoSigner({ wasSigner: true, willBeSigner: true, othersCount: 0 })).toBe(false);
  });
  it("allows changes to someone who was not a signer anyway", () => {
    expect(leavesNoSigner({ wasSigner: false, willBeSigner: false, othersCount: 0 })).toBe(false);
  });
});

describe("adminSchema", () => {
  it("reads ticked boxes as on and missing boxes as off", () => {
    const r = adminSchema.parse({ name: " Baba ", email: " BABA@Example.com ", notifyOnSign: "on" });
    expect(r).toEqual({ name: "Baba", email: "baba@example.com", notifyOnSign: true, notifyOnQuestion: false, active: false });
  });
  it("rejects a bad email and an empty name", () => {
    const r = adminSchema.safeParse({ name: " ", email: "nope" });
    expect(r.success).toBe(false);
  });
});
