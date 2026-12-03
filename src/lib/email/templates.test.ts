import { describe, expect, it } from "vitest";
import { adminSignedEmail, escapeHtml, mouInviteEmail } from "./templates";

describe("mouInviteEmail", () => {
  const mail = mouInviteEmail({ company: "Spectrum <b>MRI</b> & Co", link: "https://example.com/mou/abc", expiresOn: "Dec 31, 2026" });

  it("puts the link and the expiry in both versions", () => {
    expect(mail.html).toContain('href="https://example.com/mou/abc"');
    expect(mail.text).toContain("https://example.com/mou/abc");
    expect(mail.html).toContain("Dec 31, 2026");
    expect(mail.text).toContain("Dec 31, 2026");
  });
  it("escapes the company name in the HTML so it cannot inject markup", () => {
    expect(mail.html).not.toContain("<b>MRI</b>");
    expect(mail.html).toContain("Spectrum &lt;b&gt;MRI&lt;/b&gt; &amp; Co");
  });
  it("has a plain subject without dashes", () => {
    expect(mail.subject).not.toMatch(/[—–]/);
  });
});

describe("escapeHtml", () => {
  it("escapes the five special characters", () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;");
  });
});

describe("adminSignedEmail", () => {
  const base = {
    company: "Acme", signerName: "Maria", signerTitle: "Owner", signerEmail: "m@example.com", signerPhone: "555",
    startDate: "Dec 3, 2026", agents: 2, monthlyTotal: "$3,600.00", link: "https://example.com/admin/mous/1",
  };
  it("says a draft invoice is waiting and that it was not sent", () => {
    const mail = adminSignedEmail({ ...base, draftInvoice: { number: "INV-2026-12-001", amount: "$3,000.00" } });
    expect(mail.html).toContain("INV-2026-12-001");
    expect(mail.text).toContain("INV-2026-12-001");
    expect(mail.text).toContain("not been sent to the client");
  });
  it("has no invoice line when there is no draft", () => {
    expect(adminSignedEmail({ ...base }).text).not.toContain("draft invoice");
    expect(adminSignedEmail({ ...base, draftInvoice: null }).html).not.toContain("draft invoice");
  });
});
