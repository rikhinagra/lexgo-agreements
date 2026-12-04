import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Icon } from "@/components/icons";
import { requireAdmin } from "@/lib/auth/session";
import { addMonths, calDateToIso, compareCalDate, firstOfMonth, formatLongDate, type CalDate } from "@/lib/billing";
import { getAgentTimeline } from "@/lib/services/agent-changes";
import { getMouDetail } from "@/lib/services/mou";
import { AgentsForm } from "./agents-form";

export const metadata: Metadata = { title: "Change assistants" };

export default async function AgentsPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const { id } = await params;
  const detail = await getMouDetail(id);
  if (!detail) notFound();
  const { mou } = detail;
  // Only an Active agreement, billed in advance and not ending, can be changed.
  if (mou.status !== "ACTIVE" || mou.billingMode !== "ADVANCE" || mou.endDate) redirect(`/admin/mous/${id}`);
  const timeline = await getAgentTimeline(id);
  if (!timeline) notFound();

  const iso = (d: Date): CalDate => ({ year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() });
  const today = timeline.today;
  const inForce = timeline.changes.filter((c) => compareCalDate(iso(c.effectiveDate), today) <= 0);
  const sinceDay = inForce.length ? iso(inForce[inForce.length - 1].effectiveDate) : mou.startDate ? iso(mou.startDate) : today;
  const planned = timeline.changes
    .filter((c) => compareCalDate(iso(c.effectiveDate), today) > 0)
    .map((c) => `From ${formatLongDate(iso(c.effectiveDate))}: ${c.agentsAfter} ${c.agentsAfter === 1 ? "assistant" : "assistants"}`);
  const nextMonth = addMonths({ year: today.year, month: today.month }, 1);

  return (
    <div className="fade-up space-y-6">
      <div>
        <Link href={`/admin/mous/${id}`} className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-slate hover:text-navy">
          <Icon name="arrowLeft" className="h-4 w-4" /> Back to {mou.client.companyName}
        </Link>
        <h1 className="mb-1 mt-3 font-display text-3xl font-bold sm:text-4xl">Change the number of assistants</h1>
        <p className="break-words text-slate">{mou.client.companyName}. Nothing is saved until you review the change and confirm it.</p>
      </div>
      <div className="grid items-start gap-8 lg:grid-cols-[1fr_300px]">
        <AgentsForm
          mouId={id}
          current={timeline.current}
          since={`since ${formatLongDate(sinceDay)}`}
          planned={planned}
          addDay={calDateToIso(today)}
          removeDay={calDateToIso(firstOfMonth(nextMonth))}
        />
        <aside className="card space-y-3 text-sm leading-relaxed text-slate">
          <h2 className="font-display text-lg font-bold text-navy">How it works</h2>
          <p><strong className="text-navy">More assistants.</strong> Billed from the start day, at the same rate, as one extra draft invoice for the days left in that month.</p>
          <p><strong className="text-navy">Fewer assistants.</strong> They stay until the end of the month. Nothing is refunded. The lower price starts on the 1st of the month you choose.</p>
          <p>Every change is written in the history.</p>
        </aside>
      </div>
    </div>
  );
}
