import { agentsAt, billedFrom, type ChangeRow } from "./agent-change";
import { addDays, compareCalDate, computeServiceLine, formatCents, formatLongDate, yearMonthKey, type CalDate } from "./billing";

/** Either side ends the agreement with 30 days' written notice. */
export const NOTICE_DAYS = 30;

export interface InvoiceInfo {
  kind: string;
  status: string;
  serviceYear: number;
  serviceMonth: number;
  periodStart: CalDate;
  periodEnd: CalDate;
  number: string;
}

export interface EndInput {
  status: string;
  billingMode: string;
  base: number;
  changes: readonly ChangeRow[];
  rateCents: number;
  startDate: CalDate;
  existingEndDate: CalDate | null;
  today: CalDate;
  notice: CalDate;
  invoices: readonly InvoiceInfo[];
}

export interface FinalInvoicePreview {
  month: { year: number; month: number };
  from: CalDate;
  to: CalDate;
  days: number;
  daysInMonth: number;
  agents: number;
  amountCents: number;
}

export type EndPlan =
  | { ok: true; notice: CalDate; lastDay: CalDate; finalInvoice: FinalInvoicePreview | null; lines: string[] }
  | { ok: false; error: string };

const fail = (error: string): EndPlan => ({ ok: false, error });

/**
 * Works out what ending an agreement means, or why it cannot be done.
 * The last day is the notice day plus 30 days. Nothing is refunded for a month that is already invoiced.
 * If the last month has no invoice yet, a final invoice for the days up to the last day is made on the 1st.
 */
export function planEnding(i: EndInput): EndPlan {
  if (i.status === "TERMINATED") return fail("This agreement has already ended.");
  if (i.status !== "ACTIVE" && i.status !== "SIGNED") return fail("Only a signed agreement can be ended.");
  if (i.billingMode !== "ADVANCE") return fail("Ending an agreement is only built for agreements billed in advance.");
  if (i.existingEndDate) return fail(`This agreement is already ending on ${formatLongDate(i.existingEndDate)}. Cancel the ending first if you want to change it.`);
  if (compareCalDate(i.notice, i.today) > 0) return fail("The notice day cannot be in the future.");
  if (compareCalDate(i.notice, i.startDate) < 0) return fail("The notice cannot be before the agreement started.");

  const lastDay = addDays(i.notice, NOTICE_DAYS);
  if (compareCalDate(lastDay, i.today) < 0) {
    return fail(`With 30 days' notice from ${formatLongDate(i.notice)}, the last day would be ${formatLongDate(lastDay)}, which has passed. Check the notice day.`);
  }

  // An invoice that covers days after the last day would bill for service that never happens.
  const after = i.invoices.find((inv) => inv.status !== "VOID" && compareCalDate(inv.periodStart, lastDay) > 0);
  if (after) return fail(`Invoice ${after.number} covers days after ${formatLongDate(lastDay)}. Sort it out first (void it if it is a draft), then end the agreement.`);
  // A draft extra invoice that runs past the last day should be edited to stop on the last day.
  const runsOver = i.invoices.find((inv) => inv.kind === "ADJUSTMENT" && inv.status === "DRAFT" && compareCalDate(inv.periodEnd, lastDay) > 0);
  if (runsOver) return fail(`Draft invoice ${runsOver.number} runs past ${formatLongDate(lastDay)}. Edit it so it stops on the last day, then end the agreement.`);

  const endMonth = { year: lastDay.year, month: lastDay.month };
  const key = yearMonthKey(endMonth);
  const hasRegular = i.invoices.some((inv) => inv.kind !== "ADJUSTMENT" && yearMonthKey({ year: inv.serviceYear, month: inv.serviceMonth }) === key);

  const lines = [
    `Notice given on ${formatLongDate(i.notice)}.`,
    `The last day of service is ${formatLongDate(lastDay)}, which is 30 days later.`,
    `Invoices continue as normal until then.`,
  ];
  let finalInvoice: FinalInvoicePreview | null = null;
  if (hasRegular) {
    lines.push(`The invoice for the last month already exists, so nothing is refunded.`);
  } else {
    const from = billedFrom(endMonth, i.startDate);
    const agents = agentsAt(i.base, i.changes, from);
    const line = computeServiceLine({ agents, rateCents: i.rateCents, month: endMonth, startDate: from, endDate: lastDay });
    if (line.amountCents > 0) {
      finalInvoice = { month: endMonth, from: line.periodStart, to: line.periodEnd, days: line.daysBilled, daysInMonth: line.daysInMonth, agents, amountCents: line.amountCents };
      lines.push(`On the 1st of that month a final draft invoice is made for ${line.daysBilled} of ${line.daysInMonth} days, ${formatCents(line.amountCents)}. You check it and send it.`);
    }
  }
  lines.push(`After the last day no more invoices are made, and the agreement is marked Ended.`);
  return { ok: true, notice: i.notice, lastDay, finalInvoice, lines };
}
