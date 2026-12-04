"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getRequestMeta } from "@/lib/auth/request";
import { requireAdmin } from "@/lib/auth/session";
import { applyAgentChange, previewAgentChange } from "@/lib/services/agent-changes";
import { parseAgentChange } from "@/lib/validation/agent-change";
import type { FieldErrors } from "@/lib/validation/mou";

export interface AgentChangeState {
  values?: Record<string, string>;
  fieldErrors?: FieldErrors;
  error?: string;
  /** What the change would do. Shown before the admin confirms. */
  preview?: { lines: string[]; check: string; extraInvoice: string | null };
}

export async function agentChangeAction(mouId: string, _prev: AgentChangeState, formData: FormData): Promise<AgentChangeState> {
  const admin = await requireAdmin();
  const values: Record<string, string> = {};
  for (const [key, value] of formData.entries()) {
    if (typeof value === "string" && !key.startsWith("$ACTION")) values[key] = value;
  }
  const intent = values.intent === "confirm" ? "confirm" : "review";

  const parsed = parseAgentChange(values);
  if (!parsed.ok) return { values, fieldErrors: parsed.fieldErrors };

  try {
    if (intent === "review") {
      const p = await previewAgentChange(mouId, parsed.value);
      if (!p.ok) return { values, error: p.error };
      const adj = p.value.plan.adjustment;
      return {
        values,
        preview: {
          lines: p.value.plan.lines,
          check: p.value.check,
          extraInvoice: adj ? `${adj.extraAgents} extra, ${adj.days} of ${adj.daysInMonth} days` : null,
        },
      };
    }

    const { ip } = await getRequestMeta();
    const result = await applyAgentChange(mouId, parsed.value, values.check ?? "", { email: admin.email, ip });
    if (!result.ok) return { values, error: result.error };
    revalidatePath(`/admin/mous/${mouId}`);
    redirect(`/admin/mous/${mouId}?edited=${result.value.invoiceId ? "agentsinvoice" : "agents"}`);
  } catch (e) {
    // redirect() works by throwing, so let that one through.
    if (e && typeof e === "object" && "digest" in e && String((e as { digest: unknown }).digest).startsWith("NEXT_REDIRECT")) throw e;
    console.error("agent change failed", e);
    return { values, error: "Something went wrong and nothing was changed. Please try again." };
  }
}
