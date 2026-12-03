"use server";

import { revalidatePath } from "next/cache";
import { getRequestMeta } from "@/lib/auth/request";
import { requireAdmin } from "@/lib/auth/session";
import { markInvoicePaid, voidInvoice } from "@/lib/services/invoices";

export interface InvoiceActionState {
  error?: string;
  done?: "paid" | "void";
  activated?: boolean;
}

async function refresh(id: string, mouId?: string) {
  revalidatePath(`/admin/invoices/${id}`);
  if (mouId) revalidatePath(`/admin/mous/${mouId}`);
}

// The previous state is required by the form hook but not needed here.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function markPaidAction(id: string, _prev: InvoiceActionState): Promise<InvoiceActionState> {
  const admin = await requireAdmin();
  const { ip } = await getRequestMeta();
  const result = await markInvoicePaid(id, { email: admin.email, ip });
  if (!result.ok) return { error: result.error };
  await refresh(id);
  revalidatePath("/admin/mous");
  return { done: "paid", activated: result.value.activated };
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function voidInvoiceAction(id: string, _prev: InvoiceActionState): Promise<InvoiceActionState> {
  const admin = await requireAdmin();
  const { ip } = await getRequestMeta();
  const result = await voidInvoice(id, { email: admin.email, ip });
  if (!result.ok) return { error: result.error };
  await refresh(id);
  return { done: "void" };
}
