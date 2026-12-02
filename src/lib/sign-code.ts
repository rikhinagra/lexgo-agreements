import { createHash, randomInt, timingSafeEqual } from "node:crypto";

// Rules for the email code a client types before signing.
export const CODE_LENGTH = 6;
export const CODE_LIFETIME_MINUTES = 10;
export const CODE_MAX_WRONG_TRIES = 5;
export const CODE_RESEND_SECONDS = 60;
export const CODE_LIMIT_PER_MOU_PER_HOUR = 5;
export const CODE_LIMIT_PER_IP_PER_HOUR = 10;

/** Six random digits. Leading zeros are kept. */
export function generateCode(): string {
  return String(randomInt(0, 10 ** CODE_LENGTH)).padStart(CODE_LENGTH, "0");
}

/** The code is tied to one MOU, so a code from one agreement never works on another. */
export function hashCode(mouId: string, code: string): string {
  return createHash("sha256").update(`${mouId}:${code}`).digest("hex");
}

export function codeMatches(mouId: string, code: string, storedHash: string): boolean {
  const a = Buffer.from(hashCode(mouId, code), "hex");
  const b = Buffer.from(storedHash, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

/** People paste the code with spaces. Keep only the digits. */
export function cleanCode(raw: string): string {
  return raw.replace(/\s+/g, "");
}

/** jane.doe@acme.com becomes j***@acme.com */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf("@");
  if (at < 1) return "your email";
  return `${email[0]}***${email.slice(at)}`;
}
