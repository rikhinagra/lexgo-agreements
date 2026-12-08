import { BUSINESS_TIMEZONE } from "./billing/constants";

/** "Nov 13, 2026" in the business timezone. */
export function formatDate(d: Date): string {
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: BUSINESS_TIMEZONE });
}

/** For calendar days stored as DATE (start date, due date). They have no time, so no timezone shift. */
export function formatDay(d: Date): string {
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

/** "Nov 13, 2026, 2:05 PM" in the business timezone. */
export function formatDateTime(d: Date): string {
  return d.toLocaleString("en-US", {
    month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: BUSINESS_TIMEZONE,
  });
}

const ACTION_LABELS: Record<string, string> = {
  "mou.created": "MOU created",
  "mou.link_regenerated": "New client link made",
  "mou.cancelled": "MOU cancelled",
  "mou.sent": "Sent to the client",
  "mou.emailed": "Email sent to the client",
  "mou.team_emailed": "Team notified by email",
  "mou.copy_emailed": "Signed copy emailed to client",
  "mou.copy_email_failed": "Signed copy email failed",
  "mou.code_sent": "Signing code emailed to client",
  "mou.code_send_failed": "Signing code email failed",
  "mou.team_email_failed": "Email to the team failed",
  "admin.created": "Admin added",
  "admin.updated": "Admin changed",
  "mou.email_failed": "Email to the client failed",
  "invoice.drafted": "Draft invoice made",
  "invoice.sent": "Invoice emailed to the client",
  "invoice.email_failed": "Invoice email failed",
  "invoice.team_emailed": "Team told the invoice was sent",
  "invoice.team_email_failed": "Email to the team about the invoice failed",
  "settings.updated": "Settings changed",
  "mou.ending": "Agreement set to end",
  "mou.ending_cancelled": "Ending cancelled",
  "mou.ending_emailed": "Ending confirmation emailed to the client",
  "mou.ending_email_failed": "Ending confirmation email failed",
  "mou.terminated": "Agreement ended",
  "agents.changed": "Number of assistants changed",
  "invoice.overdue": "Invoice is overdue",
  "invoice.edited": "Invoice edited",
  "invoice.paid": "Invoice marked as paid",
  "invoice.voided": "Invoice cancelled",
  "mou.edited": "MOU edited",
  "mou.viewed": "Client opened the MOU",
  "mou.signed": "Client signed the MOU",
  "question.asked": "Client asked a question",
  "login.success": "Signed in",
  "login.failed": "Failed sign in",
  "login.locked": "Account locked",
};

export function actionLabel(action: string): string {
  return ACTION_LABELS[action] ?? action.replace(/[._]/g, " ");
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase() || "?";
}
