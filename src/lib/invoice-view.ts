import { formatCents } from "./billing";
import { formatDay } from "./format";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export interface InvoiceViewInput {
  serviceYear: number;
  serviceMonth: number;
  periodStart: Date;
  periodEnd: Date;
  daysBilled: number;
  daysInMonth: number;
  agents: number;
  rateCents: number;
  amountCents: number;
  issueDate: Date;
  dueDate: Date;
  /** ADJUSTMENT is the extra invoice for assistants added in the middle of a month. */
  kind?: string;
}

/** The words and numbers shown on an invoice. The page and the PDF both use this, so they always match. */
export function invoiceView(i: InvoiceViewInput) {
  const full = i.daysBilled === i.daysInMonth;
  const monthName = MONTHS[i.serviceMonth - 1];
  const extra = i.kind === "ADJUSTMENT";
  const days = `${formatDay(i.periodStart)} to ${formatDay(i.periodEnd)}, ${i.daysBilled} of ${i.daysInMonth} days`;
  return {
    description: extra ? "Additional Virtual Assistant Services" : "Virtual Assistant Services",
    detail: extra ? `Added in ${monthName}, ${days}` : full ? `Full Month of ${monthName}` : days,
    qty: String(i.agents),
    period: full ? "Full Month" : `${i.daysBilled} of ${i.daysInMonth} days`,
    rate: formatCents(i.rateCents),
    total: formatCents(i.amountCents),
    tax: formatCents(0),
    issued: formatDay(i.issueDate),
    due: i.issueDate.getTime() === i.dueDate.getTime() ? "Due Upon Receipt" : formatDay(i.dueDate),
  };
}
