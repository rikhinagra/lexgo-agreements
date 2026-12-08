"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getRequestMeta } from "@/lib/auth/request";
import { requireAdmin } from "@/lib/auth/session";
import { applyEnding, cancelEnding, previewEnding } from "@/lib/services/termination";
import { emailEndingChange } from "@/lib/services/termination-email";
import { readDay } from "@/lib/validation/invoice";
import type { FieldErrors } from "@/lib/validation/mou";

export interface EndState {
  values?: Record<string, string>;
  fieldErrors?: FieldErrors;
  error?: string;
  preview?: { lines: string[]; check: string };
}

const noteSchema = z.string().trim().max(200, "Use at most 200 characters.");

function isRedirect(e: unknown): boolean {
  return Boolean(e && typeof e === "object" && "digest" in e && String((e as { digest: unknown }).digest).startsWith("NEXT_REDIRECT"));
}

export async function endAction(mouId: string, _prev: EndState, formData: FormData): Promise<EndState> {
  const admin = await requireAdmin();
  const values: Record<string, string> = {};
  for (const [key, value] of formData.entries()) {
    if (typeof value === "string" && !key.startsWith("$ACTION")) values[key] = value;
  }
  const intent = values.intent === "confirm" ? "confirm" : "review";

  const notice = readDay((values.notice ?? "").trim());
  const note = noteSchema.safeParse(values.note ?? "");
  const fieldErrors: FieldErrors = {};
  if (!notice) fieldErrors.notice = ["Enter a valid day."];
  if (!note.success) fieldErrors.note = [note.error.issues[0]?.message ?? "Check this note."];
  if (!notice || !note.success) return { values, fieldErrors };

  try {
    if (intent === "review") {
      const p = await previewEnding(mouId, notice);
      if (!p.ok) return { values, error: p.error };
      return { values, preview: { lines: p.value.plan.lines, check: p.value.check } };
    }
    const { ip } = await getRequestMeta();
    const result = await applyEnding(mouId, notice, note.data || null, values.check ?? "", { email: admin.email, ip });
    if (!result.ok) return { values, error: result.error };
    // The ending is saved. The emails go out after, and a problem with them never undoes it.
    const toDate = (d: { year: number; month: number; day: number }) => new Date(Date.UTC(d.year, d.month - 1, d.day));
    const mail = await emailEndingChange(
      { mouId, kind: "ending", lastDay: toDate(result.value.lastDay), noticeDay: toDate(result.value.notice), emailClient: values.emailClient === "on" },
      { email: admin.email, ip },
    );
    revalidatePath(`/admin/mous/${mouId}`);
    revalidatePath("/admin/mous");
    redirect(`/admin/mous/${mouId}?edited=${mail === "sent" ? "ending" : mail === "off" ? "endingnomail" : "endingmailfailed"}`);
  } catch (e) {
    if (isRedirect(e)) throw e;
    console.error("ending failed", e);
    return { values, error: "Something went wrong and nothing was changed. Please try again." };
  }
}

export interface CancelEndState {
  error?: string;
}

export async function cancelEndingAction(mouId: string, _prev: CancelEndState, formData: FormData): Promise<CancelEndState> {
  const admin = await requireAdmin();
  try {
    const { ip } = await getRequestMeta();
    const result = await cancelEnding(mouId, { email: admin.email, ip });
    if (!result.ok) return { error: result.error };
    const mail = await emailEndingChange(
      { mouId, kind: "cancelled", lastDay: result.value.wasLastDay, emailClient: formData.get("emailClient") === "on" },
      { email: admin.email, ip },
    );
    revalidatePath(`/admin/mous/${mouId}`);
    redirect(`/admin/mous/${mouId}?edited=${mail === "sent" ? "endingcancelled" : mail === "off" ? "endingcancellednomail" : "endingcancelledmailfailed"}`);
  } catch (e) {
    if (isRedirect(e)) throw e;
    console.error("cancel ending failed", e);
    return { error: "Something went wrong and nothing was changed. Please try again." };
  }
}
