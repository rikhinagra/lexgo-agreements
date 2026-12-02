import { describe, expect, it } from "vitest";
import { cleanCode, codeMatches, generateCode, hashCode, maskEmail, CODE_LENGTH } from "./sign-code";

describe("sign code helpers", () => {
  it("makes six digit codes", () => {
    for (let i = 0; i < 200; i++) expect(generateCode()).toMatch(new RegExp(`^\\d{${CODE_LENGTH}}$`));
  });
  it("matches only the same code on the same MOU", () => {
    const h = hashCode("mou1", "012345");
    expect(codeMatches("mou1", "012345", h)).toBe(true);
    expect(codeMatches("mou1", "012346", h)).toBe(false);
    expect(codeMatches("mou2", "012345", h)).toBe(false);
  });
  it("cleans spaces from a pasted code", () => {
    expect(cleanCode(" 123 456 ")).toBe("123456");
  });
  it("hides most of the email", () => {
    expect(maskEmail("jane.doe@acme.com")).toBe("j***@acme.com");
    expect(maskEmail("nonsense")).toBe("your email");
  });
});
