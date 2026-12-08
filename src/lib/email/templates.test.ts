import { describe, expect, it } from "vitest";
import { adminEndingEmail, adminInvoiceSentEmail, adminSignedEmail, endingCancelledEmail, endingNoticeEmail, escapeHtml, invoiceEmail, mouInviteEmail } from "./templates";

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

describe("invoice emails", () => {
  const input = { company: "Spectrum <b>MRI</b>", number: "INV-2026-12-001", amount: "$3,483.87", due: "Dec 9, 2026", detail: "Full Month of December", paymentMethod: "Bank transfer" };
  it("the client email shows the amount, due date and number, and escapes the company", () => {
    const m = invoiceEmail(input);
    expect(m.subject).toBe("Invoice INV-2026-12-001 from LexGo Solutions");
    expect(m.html).toContain("$3,483.87");
    expect(m.html).toContain("Dec 9, 2026");
    expect(m.html).toContain("Spectrum &lt;b&gt;MRI&lt;/b&gt;");
    expect(m.text).toContain("Payment method: Bank transfer");
    expect(m.html).not.toContain("Spectrum <b>");
  });
  it("leaves out the payment method when there is none", () => {
    expect(invoiceEmail({ ...input, paymentMethod: null }).text).not.toContain("Payment method");
  });
  it("the team email names who sent it", () => {
    const m = adminInvoiceSentEmail({ company: "Acme", number: "INV-1", amount: "$1.00", sentBy: "baba@example.com", to: "c@example.com", link: "https://example.com/x" });
    expect(m.text).toContain("Sent by: baba@example.com");
    expect(m.html).toContain("https://example.com/x");
  });
});

describe("ending emails", () => {
  it("the client confirmation shows the notice day and last day, and keeps wording plain", () => {
    const m = endingNoticeEmail({ company: "Spectrum <b>MRI</b>", notice: "Dec 7, 2026", lastDay: "Jan 6, 2027" });
    expect(m.subject).toBe("Your notice to end the agreement with LexGo Solutions");
    expect(m.text).toContain("Notice received: Dec 7, 2026");
    expect(m.text).toContain("Last day of service: Jan 6, 2027");
    expect(m.text).toContain("not refunded");
    expect(m.html).toContain("Spectrum &lt;b&gt;MRI&lt;/b&gt;");
    expect(m.html).not.toContain("Spectrum <b>");
    expect(m.text).not.toMatch(/[\u2014\u2013;]/);
  });
  it("the cancel email says the agreement carries on", () => {
    const m = endingCancelledEmail({ company: "Acme", wasLastDay: "Jan 6, 2027" });
    expect(m.subject).toBe("Your agreement with LexGo Solutions continues");
    expect(m.text).toContain("Jan 6, 2027");
    expect(m.text).not.toMatch(/[\u2014\u2013;]/);
  });
  it("the team email says who recorded it and whether the client was emailed", () => {
    const e = adminEndingEmail({ company: "Acme", kind: "ending", notice: "Dec 7, 2026", lastDay: "Jan 6, 2027", by: "baba@example.com", clientEmailed: false, link: "https://example.com/x" });
    expect(e.subject).toBe("Acme is ending their agreement");
    expect(e.text).toContain("Recorded by: baba@example.com");
    expect(e.text).toContain("Client emailed: No");
    const c = adminEndingEmail({ company: "Acme", kind: "cancelled", notice: null, lastDay: "Jan 6, 2027", by: "baba@example.com", clientEmailed: true, link: "https://example.com/x" });
    expect(c.subject).toBe("Acme will carry on after all");
    expect(c.text).toContain("Client emailed: Yes");
    expect(c.text).not.toContain("Notice day");
  });
});
