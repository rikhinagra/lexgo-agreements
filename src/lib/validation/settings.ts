import { z } from "zod";
import { dollarsToCents } from "../billing/money";

const text = (label: string, min: number, max: number) =>
  z.string().trim().min(min, `${label} is required.`).max(max, `Use at most ${max} characters.`);

/** The words and numbers an admin can change on the Settings page. */
export const settingsSchema = z.object({
  providerLegalName: text("The company name", 2, 120),
  providerSignatoryName: text("The signer's name", 2, 80),
  providerSignatoryTitle: text("The signer's title", 2, 80),
  defaultPaymentMethod: text("The payment method", 2, 200),
  defaultGoverningLaw: text("The governing law", 2, 120),
  defaultRate: z.string().trim().transform((value, ctx) => {
    try {
      const cents = dollarsToCents(value);
      if (cents < 100 || cents > 10_000_000) {
        ctx.addIssue({ code: "custom", message: "The rate must be between $1 and $100,000." });
        return z.NEVER;
      }
      return cents;
    } catch {
      ctx.addIssue({ code: "custom", message: "Enter a dollar amount such as 1800 or 1800.50." });
      return z.NEVER;
    }
  }),
  // A blank box must not quietly become 0 days, so the text is checked before it becomes a number.
  defaultPaymentDueDays: z
    .string()
    .trim()
    .regex(/^\d+$/, "Enter a whole number of days, 0 or more.")
    .transform(Number)
    .pipe(z.number().max(90, "Use at most 90 days.")),
});

export type SettingsInput = z.infer<typeof settingsSchema>;
