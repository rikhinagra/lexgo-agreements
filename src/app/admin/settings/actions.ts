"use server";

import { revalidatePath } from "next/cache";
import { getRequestMeta } from "@/lib/auth/request";
import { requireAdmin } from "@/lib/auth/session";
import { updateSettings } from "@/lib/services/settings-update";
import { settingsSchema } from "@/lib/validation/settings";
import { parseWith, type FieldErrors } from "@/lib/validation/mou";

export interface SettingsState {
  values?: Record<string, string>;
  fieldErrors?: FieldErrors;
  error?: string;
  /** How many things changed. Zero means nothing was different. */
  saved?: number;
}

export async function saveSettingsAction(_prev: SettingsState, formData: FormData): Promise<SettingsState> {
  const admin = await requireAdmin();
  const values: Record<string, string> = {};
  for (const [key, value] of formData.entries()) {
    if (typeof value === "string" && !key.startsWith("$ACTION")) values[key] = value;
  }
  const parsed = parseWith(settingsSchema, values);
  if (!parsed.ok) return { values, fieldErrors: parsed.fieldErrors };
  try {
    const { ip } = await getRequestMeta();
    const changes = await updateSettings(parsed.value, { email: admin.email, ip });
    revalidatePath("/admin/settings");
    revalidatePath("/admin/mous/new");
    return { values, saved: changes.length };
  } catch (e) {
    console.error("updateSettings failed", e);
    return { values, error: "Could not save. Please try again." };
  }
}
