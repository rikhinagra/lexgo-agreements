import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Icon } from "@/components/icons";
import { requireAdmin } from "@/lib/auth/session";
import { calDateToIso, toBusinessDate } from "@/lib/billing";
import { getMouDetail } from "@/lib/services/mou";
import { getSettings } from "@/lib/services/settings";
import { EndForm } from "./end-form";

export const metadata: Metadata = { title: "End contract" };

export default async function EndPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const { id } = await params;
  const detail = await getMouDetail(id);
  if (!detail) notFound();
  const { mou } = detail;
  // Only a signed agreement billed in advance that is not already ending can be ended.
  if (!["ACTIVE", "SIGNED"].includes(mou.status) || mou.billingMode !== "ADVANCE" || mou.endDate) redirect(`/admin/mous/${id}`);
  const settings = await getSettings();
  const today = toBusinessDate(new Date(), settings.businessTimezone);

  return (
    <div className="fade-up space-y-6">
      <div>
        <Link href={`/admin/mous/${id}`} className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-slate hover:text-navy">
          <Icon name="arrowLeft" className="h-4 w-4" /> Back to {mou.client.companyName}
        </Link>
        <h1 className="mb-1 mt-3 font-display text-3xl font-bold sm:text-4xl">End this contract</h1>
        <p className="break-words text-slate">{mou.client.companyName}. Nothing is saved until you review it and confirm.</p>
      </div>
      <div className="grid items-start gap-8 lg:grid-cols-[1fr_300px]">
        <EndForm mouId={id} today={calDateToIso(today)} />
        <aside className="card space-y-3 text-sm leading-relaxed text-slate">
          <h2 className="font-display text-lg font-bold text-navy">How it works</h2>
          <p>Your agreement needs <strong className="text-navy">30 days&apos; notice</strong>. The last day of service is 30 days after the notice.</p>
          <p>Invoices carry on as normal until then. A month that is already invoiced is <strong className="text-navy">not refunded</strong>. If the last month is not invoiced yet, a final part month draft is made for you to check.</p>
          <p>After the last day the agreement is marked <strong className="text-navy">Ended</strong>, and no more invoices are made.</p>
          <p>If the client changes their mind, you can cancel the ending until the final invoice is made.</p>
        </aside>
      </div>
    </div>
  );
}
