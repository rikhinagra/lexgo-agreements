import { describe, expect, it } from "vitest";
import { escapeHtml, mouInviteEmail } from "./templates";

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
