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

const CLIENT_FOOTER = "Questions? Just reply to this email and our team will get back to you.";
const TEAM_FOOTER = "This is an automatic message from LexGo Agreements. You get it because it is switched on for you on the Admins page.";

function shell(bodyHtml: string, footer: string = CLIENT_FOOTER): string {
  return `<!doctype html>
<html><body style="margin:0;padding:24px;background:#f4f5f7;font-family:Arial,Helvetica,sans-serif;color:${NAVY};">
<div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:12px;padding:32px;">
<p style="margin:0 0 28px;line-height:1;"><span style="display:block;font-size:26px;font-weight:800;letter-spacing:-.02em;color:${NAVY};">LexGo</span><span style="display:block;margin-top:5px;font-size:10px;font-weight:700;letter-spacing:.32em;text-transform:uppercase;color:#b8942a;">Agreements</span></p>
${bodyHtml}
<p style="margin:32px 0 0;font-size:12px;color:${SLATE};line-height:1.5;">${escapeHtml(footer)}</p>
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

function detailRows(rows: [string, string][]): { html: string; text: string } {
  const html = `<table role="presentation" style="width:100%;border-collapse:collapse;margin:0 0 20px;">${rows
    .map(
      ([k, v]) =>
        `<tr><td style="padding:8px 12px 8px 0;font-size:13px;color:${SLATE};vertical-align:top;width:38%;border-bottom:1px solid #eceef2;">${escapeHtml(k)}</td><td style="padding:8px 0;font-size:14px;border-bottom:1px solid #eceef2;">${escapeHtml(v)}</td></tr>`,
    )
    .join("")}</table>`;
  const text = rows.map(([k, v]) => `${k}: ${v}`).join("\n");
  return { html, text };
}

function openButton(link: string, label: string) {
  return `<p style="margin:24px 0;"><a href="${escapeHtml(link)}" style="display:inline-block;background:${NAVY};color:#ffffff;text-decoration:none;font-weight:bold;padding:13px 24px;border-radius:8px;font-size:15px;">${escapeHtml(label)}</a></p>`;
}

/** Sent to the team when a client signs. */
export function adminSignedEmail(input: {
  company: string;
  signerName: string;
  signerTitle: string;
  signerEmail: string;
  signerPhone: string;
  startDate: string;
  agents: number;
  monthlyTotal: string;
  link: string;
  /** The draft invoice made at signing, if any. It has not been sent to the client. */
  draftInvoice?: { number: string; amount: string } | null;
}) {
  const rows: [string, string][] = [
    ["Company", input.company],
    ["Signed by", `${input.signerName}, ${input.signerTitle}`],
    ["Email", input.signerEmail],
    ["Phone", input.signerPhone],
    ["Start date", input.startDate],
    ["Agents", String(input.agents)],
    ["Monthly total", input.monthlyTotal],
  ];
  const d = detailRows(rows);
  const subject = `${input.company} signed their MOU`;
  const html = shell(`
<h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;">${escapeHtml(input.company)} signed</h1>
<p style="margin:0 0 20px;font-size:15px;line-height:1.6;">The client has signed the MOU. Here are the details. The signed copy is attached as a PDF.</p>
${d.html}
${input.draftInvoice ? `<p style="margin:0 0 8px;padding:14px 16px;background:#f4f5f7;border-radius:8px;font-size:14px;line-height:1.6;">A draft invoice <strong>${escapeHtml(input.draftInvoice.number)}</strong> for <strong>${escapeHtml(input.draftInvoice.amount)}</strong> is ready for you to check. It has <strong>not</strong> been sent to the client.</p>` : ""}
${openButton(input.link, "Open in LexGo Agreements")}`, TEAM_FOOTER);
  const text = [`${input.company} signed`, ``, `The client has signed the MOU. Here are the details. The signed copy is attached as a PDF.`, ``, d.text, ``, ...(input.draftInvoice ? [`A draft invoice ${input.draftInvoice.number} for ${input.draftInvoice.amount} is ready for you to check. It has not been sent to the client.`, ``] : []), `Open: ${input.link}`, ``, TEAM_FOOTER].join("\n");
  return { subject, html, text };
}

/** Sent to the team when a client asks a question. */
export function adminQuestionEmail(input: { company: string; question: string; replyEmail: string; link: string }) {
  const d = detailRows([
    ["Company", input.company],
    ["Reply to", input.replyEmail],
  ]);
  const subject = `${input.company} has a question about their MOU`;
  const html = shell(`
<h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;">A question from ${escapeHtml(input.company)}</h1>
${d.html}
<p style="margin:0 0 8px;font-size:13px;color:${SLATE};">Their question</p>
<p style="margin:0 0 20px;padding:14px 16px;background:#f4f5f7;border-radius:8px;font-size:15px;line-height:1.6;white-space:pre-wrap;">${escapeHtml(input.question)}</p>
<p style="margin:0 0 8px;font-size:13px;line-height:1.6;color:${SLATE};">Please answer them at the address above. Replying to this email goes to our shared inbox, not to the client.</p>
${openButton(input.link, "Open in LexGo Agreements")}`, TEAM_FOOTER);
  const text = [
    `A question from ${input.company}`,
    ``,
    d.text,
    ``,
    `Their question:`,
    input.question,
    ``,
    `Please answer them at ${input.replyEmail}. Replying to this email goes to our shared inbox, not to the client.`,
    ``,
    `Open: ${input.link}`,
    ``,
    TEAM_FOOTER,
  ].join("\n");
  return { subject, html, text };
}

/** Sent to the client when they ask for a signing code. */
export function signCodeEmail(input: { company: string; code: string; minutes: number }) {
  const subject = `Your signing code is ${input.code}`;
  const html = shell(`
<h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;">Your signing code</h1>
<p style="margin:0 0 16px;font-size:15px;line-height:1.6;">Type this code on the agreement page for <strong>${escapeHtml(input.company)}</strong> to confirm it is you.</p>
<p style="margin:24px 0;font-size:34px;letter-spacing:.35em;font-weight:bold;font-family:'Courier New',monospace;">${escapeHtml(input.code)}</p>
<p style="margin:0;font-size:13px;line-height:1.6;color:${SLATE};">The code works for ${input.minutes} minutes. If you did not ask for it, you can ignore this email and nothing will be signed.</p>`);
  const text = [
    `Your signing code`,
    ``,
    `Type this code on the agreement page for ${input.company} to confirm it is you.`,
    ``,
    input.code,
    ``,
    `The code works for ${input.minutes} minutes. If you did not ask for it, you can ignore this email and nothing will be signed.`,
    ``,
    CLIENT_FOOTER,
  ].join("\n");
  return { subject, html, text };
}

/** Sent to the client (and the people copied) after signing, with the signed MOU attached. */
export function signedCopyEmail(input: { company: string; signerName: string; startDate: string }) {
  const subject = `Your signed agreement with LexGo Solutions`;
  const html = shell(`
<h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;">Thank you, your agreement is signed</h1>
<p style="margin:0 0 16px;font-size:15px;line-height:1.6;">${escapeHtml(input.signerName)} signed the Memorandum of Understanding for <strong>${escapeHtml(input.company)}</strong>. The service start date is <strong>${escapeHtml(input.startDate)}</strong>.</p>
<p style="margin:0 0 16px;font-size:15px;line-height:1.6;">A copy of the signed agreement is attached as a PDF. Please keep it for your records.</p>
<p style="margin:0;font-size:13px;line-height:1.6;color:${SLATE};">You can also open the signed copy any time from the link we sent you earlier.</p>`);
  const text = [
    `Thank you, your agreement is signed`,
    ``,
    `${input.signerName} signed the Memorandum of Understanding for ${input.company}. The service start date is ${input.startDate}.`,
    ``,
    `A copy of the signed agreement is attached as a PDF. Please keep it for your records.`,
    ``,
    `You can also open the signed copy any time from the link we sent you earlier.`,
    ``,
    CLIENT_FOOTER,
  ].join("\n");
  return { subject, html, text };
}

/** Sent to the client when an admin sends an invoice, with the PDF attached. */
export function invoiceEmail(input: { company: string; number: string; amount: string; due: string; detail: string; paymentMethod: string | null }) {
  const rows: [string, string][] = [
    ["Invoice", input.number],
    ["For", input.detail],
    ["Amount due", input.amount],
    ["Payment due", input.due],
    ...(input.paymentMethod ? ([["Payment method", input.paymentMethod]] as [string, string][]) : []),
  ];
  const d = detailRows(rows);
  const subject = `Invoice ${input.number} from LexGo Solutions`;
  const html = shell(`
<h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;">Your invoice is ready</h1>
<p style="margin:0 0 20px;font-size:15px;line-height:1.6;">Here is the invoice for <strong>${escapeHtml(input.company)}</strong>. The PDF is attached.</p>
${d.html}
<p style="margin:0;font-size:13px;line-height:1.6;color:${SLATE};">Thank you for working with LexGo Solutions.</p>`);
  const text = [
    `Your invoice is ready`,
    ``,
    `Here is the invoice for ${input.company}. The PDF is attached.`,
    ``,
    d.text,
    ``,
    `Thank you for working with LexGo Solutions.`,
    ``,
    CLIENT_FOOTER,
  ].join("\n");
  return { subject, html, text };
}

/** Sent to the team when an invoice has gone to a client. */
export function adminInvoiceSentEmail(input: { company: string; number: string; amount: string; sentBy: string; to: string; link: string }) {
  const d = detailRows([
    ["Company", input.company],
    ["Invoice", input.number],
    ["Amount", input.amount],
    ["Sent to", input.to],
    ["Sent by", input.sentBy],
  ]);
  const subject = `Invoice ${input.number} was sent to ${input.company}`;
  const html = shell(`
<h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;">Invoice sent</h1>
<p style="margin:0 0 20px;font-size:15px;line-height:1.6;">An invoice has gone to the client. The PDF is attached.</p>
${d.html}
${openButton(input.link, "Open the invoice")}`, TEAM_FOOTER);
  const text = [`Invoice sent`, ``, `An invoice has gone to the client. The PDF is attached.`, ``, d.text, ``, `Open: ${input.link}`, ``, TEAM_FOOTER].join("\n");
  return { subject, html, text };
}

/** The daily summary for the team: new draft invoices to check and invoices that are now overdue. */
export function dailyJobEmail(input: {
  drafts: { company: string; number: string; amount: string }[];
  overdue: { company: string; number: string; amount: string; due: string }[];
  ended: { company: string; lastDay: string }[];
  problems: number;
  link: string;
}) {
  const list = (items: string[][]) => items.map((row) => row.join("  |  "));
  const draftLines = list(input.drafts.map((d) => [d.company, d.number, d.amount]));
  const overdueLines = list(input.overdue.map((o) => [o.company, o.number, o.amount, `due ${o.due}`]));
  const endedLines = list(input.ended.map((e) => [e.company, `last day ${e.lastDay}`]));
  const bits: string[] = [];
  if (input.drafts.length) bits.push(`${input.drafts.length} new draft ${input.drafts.length === 1 ? "invoice" : "invoices"}`);
  if (input.overdue.length) bits.push(`${input.overdue.length} overdue`);
  if (input.ended.length) bits.push(`${input.ended.length} ended`);
  if (input.problems) bits.push(`${input.problems} ${input.problems === 1 ? "problem" : "problems"}`);
  const subject = `Invoices to check: ${bits.join(", ")}`;

  const block = (title: string, note: string, rows: string[]) =>
    rows.length === 0
      ? ""
      : `<h2 style="margin:24px 0 6px;font-size:16px;">${escapeHtml(title)}</h2><p style="margin:0 0 10px;font-size:13px;line-height:1.5;color:${SLATE};">${escapeHtml(note)}</p><ul style="margin:0;padding:0 0 0 18px;font-size:14px;line-height:1.7;">${rows.map((r) => `<li>${escapeHtml(r)}</li>`).join("")}</ul>`;
  const html = shell(`
<h1 style="margin:0 0 8px;font-size:22px;line-height:1.3;">Invoices to check</h1>
<p style="margin:0;font-size:15px;line-height:1.6;">Nothing was sent to any client. Please open each one and check it.</p>
${block("New draft invoices", "Open each draft, check it, then press Send invoice.", draftLines)}
${block("Overdue invoices", "These were sent and are past their due date. Please follow up with the client.", overdueLines)}
${block("Agreements that ended", "The last day has passed. No more invoices are made for these.", endedLines)}
${input.problems ? `<p style="margin:24px 0 0;padding:12px 14px;background:#fdecec;border-radius:8px;font-size:14px;line-height:1.5;">${input.problems} ${input.problems === 1 ? "agreement" : "agreements"} could not be checked today. The job tries again tomorrow.</p>` : ""}
${openButton(input.link, "Open LexGo Agreements")}`, TEAM_FOOTER);
  const text = [
    `Invoices to check`,
    ``,
    `Nothing was sent to any client. Please open each one and check it.`,
    ...(draftLines.length ? [``, `New draft invoices (check, then press Send invoice):`, ...draftLines.map((l) => `- ${l}`)] : []),
    ...(overdueLines.length ? [``, `Overdue invoices (please follow up):`, ...overdueLines.map((l) => `- ${l}`)] : []),
    ...(endedLines.length ? [``, `Agreements that ended (no more invoices):`, ...endedLines.map((l) => `- ${l}`)] : []),
    ...(input.problems ? [``, `${input.problems} agreement(s) could not be checked today. The job tries again tomorrow.`] : []),
    ``,
    `Open: ${input.link}`,
    ``,
    TEAM_FOOTER,
  ].join("\n");
  return { subject, html, text };
}

/** Sent to the client to confirm their notice. It says the notice day, the last day and what happens with the money. */
export function endingNoticeEmail(input: { company: string; notice: string; lastDay: string }) {
  const rows: [string, string][] = [
    ["Agreement", input.company],
    ["Notice received", input.notice],
    ["Last day of service", input.lastDay],
  ];
  const d = detailRows(rows);
  const subject = `Your notice to end the agreement with LexGo Solutions`;
  const html = shell(`
<h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;">We have your notice</h1>
<p style="margin:0 0 20px;font-size:15px;line-height:1.6;">This is to confirm that we received your notice to end the agreement for <strong>${escapeHtml(input.company)}</strong>. The agreement asks for 30 days' written notice, so the last day of service is <strong>${escapeHtml(input.lastDay)}</strong>.</p>
${d.html}
<p style="margin:0 0 12px;font-size:14px;line-height:1.6;">Your assistants keep working until the last day, and invoices continue as usual until then. A month that has already been invoiced is not refunded, as set out in the agreement.</p>
<p style="margin:0;font-size:13px;line-height:1.6;color:${SLATE};">If any of these dates are not what you expect, please reply to this email as soon as you can.</p>`);
  const text = [
    `We have your notice`,
    ``,
    `This is to confirm that we received your notice to end the agreement for ${input.company}. The agreement asks for 30 days' written notice, so the last day of service is ${input.lastDay}.`,
    ``,
    d.text,
    ``,
    `Your assistants keep working until the last day, and invoices continue as usual until then. A month that has already been invoiced is not refunded, as set out in the agreement.`,
    ``,
    `If any of these dates are not what you expect, please reply to this email as soon as you can.`,
    ``,
    CLIENT_FOOTER,
  ].join("\n");
  return { subject, html, text };
}

/** Sent to the client when the planned ending is cancelled. */
export function endingCancelledEmail(input: { company: string; wasLastDay: string }) {
  const subject = `Your agreement with LexGo Solutions continues`;
  const html = shell(`
<h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;">Your agreement continues</h1>
<p style="margin:0 0 16px;font-size:15px;line-height:1.6;">The planned ending of the agreement for <strong>${escapeHtml(input.company)}</strong> has been cancelled. The last day that was planned, ${escapeHtml(input.wasLastDay)}, no longer applies. Your assistants and your invoices carry on as before.</p>
<p style="margin:0;font-size:13px;line-height:1.6;color:${SLATE};">If this is not what you expect, please reply to this email as soon as you can.</p>`);
  const text = [
    `Your agreement continues`,
    ``,
    `The planned ending of the agreement for ${input.company} has been cancelled. The last day that was planned, ${input.wasLastDay}, no longer applies. Your assistants and your invoices carry on as before.`,
    ``,
    `If this is not what you expect, please reply to this email as soon as you can.`,
    ``,
    CLIENT_FOOTER,
  ].join("\n");
  return { subject, html, text };
}

/** Sent to the team when an ending is recorded or cancelled. */
export function adminEndingEmail(input: { company: string; kind: "ending" | "cancelled"; notice: string | null; lastDay: string; by: string; clientEmailed: boolean; link: string }) {
  const rows: [string, string][] = [
    ["Company", input.company],
    ...(input.notice ? ([["Notice day", input.notice]] as [string, string][]) : []),
    [input.kind === "ending" ? "Last day of service" : "Planned last day (cancelled)", input.lastDay],
    ["Recorded by", input.by],
    ["Client emailed", input.clientEmailed ? "Yes" : "No"],
  ];
  const d = detailRows(rows);
  const subject = input.kind === "ending" ? `${input.company} is ending their agreement` : `${input.company} will carry on after all`;
  const lead = input.kind === "ending" ? "An agreement has been set to end." : "A planned ending was cancelled. The agreement carries on.";
  const html = shell(`
<h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;">${escapeHtml(subject)}</h1>
<p style="margin:0 0 20px;font-size:15px;line-height:1.6;">${escapeHtml(lead)}</p>
${d.html}
${openButton(input.link, "Open in LexGo Agreements")}`, TEAM_FOOTER);
  const text = [subject, ``, lead, ``, d.text, ``, `Open: ${input.link}`, ``, TEAM_FOOTER].join("\n");
  return { subject, html, text };
}
