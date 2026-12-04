import { z } from "zod";
import { daysInMonth, dollarsToCents, isValidCalDate, type CalDate } from "../billing";
import type { FieldErrors } from "./mou";

/** Reads "2026-12-02" without throwing. Returns null for anything that is not a real day. */
export function readDay(v: string): CalDate | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (!m) return null;
  const d = { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
  return isValidCalDate(d) ? d : null;
}

const isoDay = (label: string) =>
  z
    .string()
    .trim()
    .transform((v, ctx) => {
      const d = readDay(v);
      if (!d) {
        ctx.addIssue({ code: "custom", message: `Enter a valid date for ${label}.` });
        return z.NEVER;
      }
      return d;
    });

export const invoiceEditSchema = z.object({
  agents: z.coerce
    .number({ message: "Enter the number of people." })
    .int("Use a whole number.")
    .min(1, "At least 1 person.")
    .max(500, "At most 500 people."),
  rate: z.string().trim().transform((value, ctx) => {
    try {
      const cents = dollarsToCents(value);
      if (cents < 100 || cents > 10_000_000) {
        ctx.addIssue({ code: "custom", message: "Rate must be between $1 and $100,000." });
        return z.NEVER;
      }
      return cents;
    } catch {
      ctx.addIssue({ code: "custom", message: "Enter a dollar amount such as 1800 or 1800.50." });
      return z.NEVER;
    }
  }),
  periodStart: isoDay("the first day"),
  periodEnd: isoDay("the last day"),
  issueDate: isoDay("the invoice date"),
  dueDate: isoDay("the due date"),
});

export type InvoiceEditInput = z.infer<typeof invoiceEditSchema>;

const key = (d: CalDate) => d.year * 10000 + d.month * 100 + d.day;

/** The form fields, checked. The service month cannot change, so the days must stay inside it. */
export function parseInvoiceEdit(
  data: Record<string, unknown>,
  month: { year: number; month: number },
): { ok: true; value: InvoiceEditInput } | { ok: false; fieldErrors: FieldErrors } {
  const result = invoiceEditSchema.safeParse(data);
  if (!result.success) return { ok: false, fieldErrors: z.flattenError(result.error).fieldErrors as FieldErrors };
  const v = result.data;
  const errors: FieldErrors = {};
  const inMonth = (d: CalDate) => d.year === month.year && d.month === month.month && d.day <= daysInMonth(month.year, month.month);
  if (!inMonth(v.periodStart)) errors.periodStart = ["The first day must be inside the invoice month."];
  if (!inMonth(v.periodEnd)) errors.periodEnd = ["The last day must be inside the invoice month."];
  if (!errors.periodStart && !errors.periodEnd && key(v.periodEnd) < key(v.periodStart)) {
    errors.periodEnd = ["The last day cannot be before the first day."];
  }
  if (key(v.dueDate) < key(v.issueDate)) errors.dueDate = ["The due date cannot be before the invoice date."];
  if (Object.keys(errors).length > 0) return { ok: false, fieldErrors: errors };
  return { ok: true, value: v };
}
