"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth/session";
import { getRequestMeta } from "@/lib/auth/request";
import { formatDate } from "@/lib/format";
import { toHistoryItem, type HistoryItem } from "@/lib/history-view";
import { buildMouLink, cancelMou, getHistoryPage, sendToClient } from "@/lib/services/mou";
import { emailMouInvite } from "@/lib/services/mou-email";

export interface LinkState {
  error?: string;
  link?: string;
  expiresAt?: string;
  cancelled?: boolean;
  emails?: string[];
  /** True when the invite email was sent. */
  emailed?: boolean;
  emailError?: string;
}

// The state and form arguments are required by the form hook but not needed here.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function sendToClientAction(mouId: string, _prev: LinkState, _formData: FormData): Promise<LinkState> {
  const admin = await requireAdmin();
  const { ip } = await getRequestMeta();
  const result = await sendToClient(mouId, { email: admin.email, ip });
  if (!result.ok) return { error: result.error };
  const link = buildMouLink(result.value.token);
  const mail = await emailMouInvite(
    { mouId, company: result.value.company, emails: result.value.emails, link, expiresAt: result.value.expiresAt },
    { email: admin.email, ip },
  );
  revalidatePath(`/admin/mous/${mouId}`);
  revalidatePath("/admin/mous");
  return {
    link,
    expiresAt: formatDate(result.value.expiresAt),
    emails: result.value.emails,
    emailed: mail.ok,
    emailError: mail.ok ? undefined : mail.error,
  };
}

// The first argument is the previous state, which this action does not need.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function cancelMouAction(mouId: string, _prev: LinkState): Promise<LinkState> {
  const admin = await requireAdmin();
  const { ip } = await getRequestMeta();
  const result = await cancelMou(mouId, { email: admin.email, ip });
  if (!result.ok) return { error: result.error };
  revalidatePath(`/admin/mous/${mouId}`);
  revalidatePath("/admin/mous");
  return { cancelled: true };
}

export interface HistoryMoreState {
  error?: string;
  items?: HistoryItem[];
  hasMore?: boolean;
}

/** Loads the next older page of history lines. Admin only. */
export async function loadMoreHistoryAction(mouId: string, afterId: string): Promise<HistoryMoreState> {
  await requireAdmin();
  if (typeof mouId !== "string" || typeof afterId !== "string" || !mouId || !afterId || mouId.length > 64 || afterId.length > 64) {
    return { error: "Could not load more history." };
  }
  try {
    const page = await getHistoryPage(mouId, afterId);
    return { items: page.items.map(toHistoryItem), hasMore: page.hasMore };
  } catch {
    return { error: "Could not load more history. Please try again." };
  }
}
