"use server";

import { revalidatePath } from "next/cache";
import { getRequestMeta } from "@/lib/auth/request";
import { requireAdmin } from "@/lib/auth/session";
import { createAdmin, updateAdmin } from "@/lib/services/admins";
import { parseWith, type FieldErrors } from "@/lib/validation/mou";
import { adminSchema } from "@/lib/validation/admin";

export interface AdminFormState {
  values?: Record<string, string>;
  fieldErrors?: FieldErrors;
  error?: string;
  saved?: boolean;
}

function readValues(formData: FormData): Record<string, string> {
  const values: Record<string, string> = {};
  for (const [key, value] of formData.entries()) {
    if (typeof value === "string" && !key.startsWith("$ACTION")) values[key] = value;
  }
  return values;
}

export async function createAdminAction(_prev: AdminFormState, formData: FormData): Promise<AdminFormState> {
  const me = await requireAdmin();
  const values = readValues(formData);
  const parsed = parseWith(adminSchema, values);
  if (!parsed.ok) return { values, fieldErrors: parsed.fieldErrors };
  const { ip } = await getRequestMeta();
  const result = await createAdmin(parsed.value, { id: me.id, email: me.email, ip });
  if (!result.ok) return { values, error: result.error };
  revalidatePath("/admin/admins");
  return { saved: true };
}

export async function updateAdminAction(id: string, _prev: AdminFormState, formData: FormData): Promise<AdminFormState> {
  const me = await requireAdmin();
  if (typeof id !== "string" || !id || id.length > 64) return { error: "Admin not found." };
  const values = readValues(formData);
  const parsed = parseWith(adminSchema, values);
  if (!parsed.ok) return { values, fieldErrors: parsed.fieldErrors };
  const { ip } = await getRequestMeta();
  const result = await updateAdmin(id, parsed.value, { id: me.id, email: me.email, ip });
  if (!result.ok) return { values, error: result.error };
  revalidatePath("/admin/admins");
  return { saved: true };
}
