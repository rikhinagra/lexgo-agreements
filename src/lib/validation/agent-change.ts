import { z } from "zod";
import type { CalDate } from "../billing";
import { readDay } from "./invoice";
import type { FieldErrors } from "./mou";

export const agentChangeSchema = z.object({
  agents: z.coerce
    .number({ message: "Enter the new number of assistants." })
    .int("Use a whole number.")
    .min(1, "At least 1 assistant.")
    .max(500, "At most 500 assistants."),
  effective: z
    .string()
    .trim()
    .transform((v, ctx) => {
      const d = readDay(v);
      if (!d) {
        ctx.addIssue({ code: "custom", message: "Enter a valid day." });
        return z.NEVER;
      }
      return d;
    }),
  note: z
    .string()
    .trim()
    .max(200, "Use at most 200 characters.")
    .optional()
    .transform((v) => (v ? v : null)),
});

export type AgentChangeInput = { agents: number; effective: CalDate; note: string | null };

export function parseAgentChange(
  data: Record<string, unknown>,
): { ok: true; value: AgentChangeInput } | { ok: false; fieldErrors: FieldErrors } {
  const r = agentChangeSchema.safeParse(data);
  if (!r.success) return { ok: false, fieldErrors: z.flattenError(r.error).fieldErrors as FieldErrors };
  return { ok: true, value: r.data };
}

/** What the admin fills in: add or remove, how many, and from which day. */
export const agentRequestSchema = z.object({
  mode: z.enum(["add", "remove"], { message: "Choose Add or Remove." }),
  count: z.coerce
    .number({ message: "Enter how many." })
    .int("Use a whole number.")
    .min(1, "At least 1.")
    .max(500, "At most 500."),
  effective: agentChangeSchema.shape.effective,
  note: agentChangeSchema.shape.note,
});

export type AgentRequest = { mode: "add" | "remove"; count: number; effective: CalDate; note: string | null };

export function parseAgentRequest(
  data: Record<string, unknown>,
): { ok: true; value: AgentRequest } | { ok: false; fieldErrors: FieldErrors } {
  const r = agentRequestSchema.safeParse(data);
  if (!r.success) return { ok: false, fieldErrors: z.flattenError(r.error).fieldErrors as FieldErrors };
  return { ok: true, value: r.data };
}
