// Email wording. Each function returns the subject, plain HTML and plain text.

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const NAVY = "#0b1f3a";
const SLATE = "#5b6778";

function shell(bodyHtml: string): string {
  return `<!doctype html>
<html><body style="margin:0;padding:24px;background:#f4f5f7;font-family:Arial,Helvetica,sans-serif;color:${NAVY};">
<div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:12px;padding:32px;">
<p style="margin:0 0 24px;font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:${SLATE};">LexGo Solutions</p>
${bodyHtml}
<p style="margin:32px 0 0;font-size:12px;color:${SLATE};line-height:1.5;">Questions? Just reply to this email and our team will get back to you.</p>
</div></body></html>`;
}

export function mouInviteEmail(input: { company: string; link: string; expiresOn: string }) {
  const { company, link, expiresOn } = input;
  const subject = `Your agreement with LexGo Solutions is ready to review`;
  const html = shell(`
<h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;">Your agreement is ready</h1>
<p style="margin:0 0 16px;font-size:15px;line-height:1.6;">LexGo Solutions has prepared a Memorandum of Understanding for <strong>${escapeHtml(company)}</strong>. Please read it and, if everything looks right, sign it online. It takes a few minutes.</p>
<p style="margin:24px 0;"><a href="${escapeHtml(link)}" style="display:inline-block;background:#c9a227;color:${NAVY};text-decoration:none;font-weight:bold;padding:14px 26px;border-radius:8px;font-size:15px;">Review and sign</a></p>
<p style="margin:0 0 8px;font-size:13px;line-height:1.6;color:${SLATE};">If the button does not work, copy this address into your browser:</p>
<p style="margin:0 0 16px;font-size:13px;line-height:1.5;word-break:break-all;"><a href="${escapeHtml(link)}" style="color:${NAVY};">${escapeHtml(link)}</a></p>
<p style="margin:0;font-size:13px;line-height:1.6;color:${SLATE};">This link is private to you and works until ${escapeHtml(expiresOn)}. Please do not forward it. If you have a question, you can ask it on the page before you sign.</p>`);
  const text = [
    `Your agreement is ready`,
    ``,
    `LexGo Solutions has prepared a Memorandum of Understanding for ${company}. Please read it and, if everything looks right, sign it online. It takes a few minutes.`,
    ``,
    `Review and sign: ${link}`,
    ``,
    `This link is private to you and works until ${expiresOn}. Please do not forward it. If you have a question, you can ask it on the page before you sign.`,
    ``,
    `Questions? Just reply to this email and our team will get back to you.`,
  ].join("\n");
  return { subject, html, text };
}
