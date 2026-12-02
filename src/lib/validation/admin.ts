import { z } from "zod";

// A ticked box arrives as "on". A box that is not ticked is not sent at all.
const checkbox = z.unknown().optional().transform((v) => v === "on" || v === true);

export const adminSchema = z.object({
  name: z.string().trim().min(1, "Name is required.").max(80, "Use at most 80 characters."),
  email: z.string().trim().toLowerCase().pipe(z.email("Enter a valid email address.").max(200)),
  notifyOnSign: checkbox,
  notifyOnQuestion: checkbox,
  active: checkbox,
});

export type AdminInput = z.infer<typeof adminSchema>;
