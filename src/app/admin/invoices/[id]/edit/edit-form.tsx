"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { Icon, Spinner } from "@/components/icons";
import { computeServiceLine, dollarsToCents, formatCents } from "@/lib/billing";
import { editInvoiceAction, type EditInvoiceState } from "./actions";

type Values = {
  agents: string; rate: string; periodStart: string; periodEnd: string; issueDate: string; dueDate: string;
};

/** The total shown while typing. The real total is worked out again on the server when saved. */
function previewTotal(v: Values, year: number, month: number): string | null {
  try {
    const day = (iso: string) => {
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
      return m ? { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) } : null;
    };
    const start = day(v.periodStart);
    const end = day(v.periodEnd);
    const agents = Number(v.agents);
    if (!start || !end || !Number.isInteger(agents) || agents < 1) return null;
    const line = computeServiceLine({ agents, rateCents: dollarsToCents(v.rate), month: { year, month }, startDate: start, endDate: end });
    return line.amountCents > 0 ? formatCents(line.amountCents) : null;
  } catch {
    return null;
  }
}

export function EditInvoiceForm({
  id, number, year, month, initial,
}: { id: string; number: string; year: number; month: number; initial: Values }) {
  const [state, formAction, pending] = useActionState<EditInvoiceState, FormData>(editInvoiceAction.bind(null, id), {});
  const [live, setLive] = useState<Values>(initial);
  const err = state.fieldErrors ?? {};
  const val = (k: keyof Values) => state.values?.[k] ?? initial[k];
  const fieldError = (name: string) => (err[name]?.[0] ? <p className="field-error">{err[name]![0]}</p> : null);
  const onChange = (e: React.ChangeEvent<HTMLInputElement>) => setLive((l) => ({ ...l, [e.target.name]: e.target.value }));
  const total = previewTotal(live, year, month);

  return (
    <form action={formAction} className="card space-y-6">
      <div className="grid gap-5 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="agents">Number of people</label>
          <input className="input" id="agents" name="agents" type="number" inputMode="numeric" min={1} max={500} defaultValue={val("agents")} onChange={onChange} required />
          {fieldError("agents")}
        </div>
        <div>
          <label className="label" htmlFor="rate">Monthly rate per person (USD)</label>
          <input className="input" id="rate" name="rate" inputMode="decimal" defaultValue={val("rate")} onChange={onChange} required />
          {fieldError("rate")}
        </div>
        <div>
          <label className="label" htmlFor="periodStart">First day billed</label>
          <input className="input" id="periodStart" name="periodStart" type="date" defaultValue={val("periodStart")} onChange={onChange} required />
          {fieldError("periodStart")}
        </div>
        <div>
          <label className="label" htmlFor="periodEnd">Last day billed</label>
          <input className="input" id="periodEnd" name="periodEnd" type="date" defaultValue={val("periodEnd")} onChange={onChange} required />
          {fieldError("periodEnd")}
        </div>
        <div>
          <label className="label" htmlFor="issueDate">Invoice date</label>
          <input className="input" id="issueDate" name="issueDate" type="date" defaultValue={val("issueDate")} onChange={onChange} required />
          {fieldError("issueDate")}
        </div>
        <div>
          <label className="label" htmlFor="dueDate">Payment due date</label>
          <input className="input" id="dueDate" name="dueDate" type="date" defaultValue={val("dueDate")} onChange={onChange} required />
          {fieldError("dueDate")}
        </div>
      </div>
      <p className="hint">The days must stay inside the invoice month. The total is worked out for you from the people, the rate and the days.</p>

      <div className="flex items-center justify-between rounded-xl bg-cream px-4 py-3 text-sm">
        <span className="text-slate">New total</span>
        <span className="text-lg font-bold tabular-nums">{total ?? "Check the fields above"}</span>
      </div>

      {state.error ? <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800">{state.error}</p> : null}

      <div className="flex flex-wrap gap-3">
        <button className="btn-gold" disabled={pending}>
          {pending ? (<><Spinner /> Saving</>) : (<><Icon name="check" className="h-4 w-4" /> Save changes</>)}
        </button>
        <Link href={`/admin/invoices/${id}`} className="btn-outline">Cancel</Link>
      </div>
      <p className="sr-only">Editing invoice {number}</p>
    </form>
  );
}
