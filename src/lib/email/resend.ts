// Sends email through Resend using a plain HTTPS call, so no extra package is needed.
// It never throws. The caller always gets { ok, ... } and decides what to do on a failure.

export type EmailInput = {
  to: string[];
  cc?: string[];
  subject: string;
  html: string;
  text: string;
  /** Files to attach. The content is raw bytes, they are encoded here. */
  attachments?: { filename: string; content: Uint8Array }[];
  /** Stops the same email being sent twice if a call is retried. */
  idempotencyKey?: string;
};

export type EmailResult = { ok: true; id: string } | { ok: false; error: string };

const RESEND_URL = "https://api.resend.com/emails";
const TIMEOUT_MS = 15_000;

function clean(list: string[] | undefined): string[] {
  const seen = new Set<string>();
  for (const raw of list ?? []) {
    const email = raw.trim().toLowerCase();
    if (email) seen.add(email);
  }
  return [...seen];
}

export function emailIsConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM);
}

export async function sendEmail(input: EmailInput): Promise<EmailResult> {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  if (!apiKey || !from) return { ok: false, error: "Email is not set up on this server." };

  const to = clean(input.to);
  // Someone who is already in To must not be copied a second time.
  const cc = clean(input.cc).filter((e) => !to.includes(e));
  if (to.length === 0) return { ok: false, error: "There is nobody to send this email to." };

  const headers: Record<string, string> = {
    Authorization: `Bearer ${apiKey}`,
    "Content-Type": "application/json",
  };
  if (input.idempotencyKey) headers["Idempotency-Key"] = input.idempotencyKey;

  const body = {
    from,
    to,
    ...(cc.length ? { cc } : {}),
    ...(process.env.EMAIL_REPLY_TO ? { reply_to: process.env.EMAIL_REPLY_TO } : {}),
    subject: input.subject,
    html: input.html,
    text: input.text,
    ...(input.attachments?.length
      ? { attachments: input.attachments.map((a) => ({ filename: a.filename, content: Buffer.from(a.content).toString("base64") })) }
      : {}),
  };

  try {
    const res = await fetch(RESEND_URL, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const data = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
    if (!res.ok || !data.id) {
      return { ok: false, error: data.message ?? `The email service answered with status ${res.status}.` };
    }
    return { ok: true, id: data.id };
  } catch {
    return { ok: false, error: "Could not reach the email service. Please try again." };
  }
}
