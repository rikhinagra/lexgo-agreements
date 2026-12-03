"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getRequestMeta } from "@/lib/auth/request";
import { requireAdmin } from "@/lib/auth/session";
import { prisma } from "@/lib/db/client";
import { editInvoice } from "@/lib/services/invoices";
import { parseInvoiceEdit } from "@/lib/validation/invoice";
import type { FieldErrors } from "@/lib/validation/mou";

export interface EditInvoiceState {
  values?: Record<string, string>;
  fieldErrors?: FieldErrors;
  error?: string;
}

export async function editInvoiceAction(id: string, _prev: EditInvoiceState, formData: FormData): Promise<EditInvoiceState> {
  const admin = await requireAdmin();
  const values: Record<string, string> = {};
  for (const [key, value] of formData.entries()) {
    if (typeof value === "string" && !key.startsWith("$ACTION")) values[key] = value;
  }

  // The invoice month decides which days are allowed.
  const invoice = await prisma.invoice.findUnique({ where: { id }, select: { serviceYear: true, serviceMonth: true, mouId: true } });
  if (!invoice) return { values, error: "This invoice was not found." };
  const parsed = parseInvoiceEdit(values, { year: invoice.serviceYear, month: invoice.serviceMonth });
  if (!parsed.ok) return { values, fieldErrors: parsed.fieldErrors };

  let outcome: "saved" | "none";
  try {
    const { ip } = await getRequestMeta();
    const result = await editInvoice(id, parsed.value, { email: admin.email, ip });
    if (!result.ok) return { values, error: result.error };
    outcome = result.value.changes.length === 0 ? "none" : "saved";
  } catch (e) {
    console.error("editInvoice failed", e);
    return { values, error: "Could not save the changes. Please try again." };
  }

  revalidatePath(`/admin/invoices/${id}`);
  revalidatePath(`/admin/mous/${invoice.mouId}`);
  redirect(`/admin/invoices/${id}?edited=${outcome}`);
}
