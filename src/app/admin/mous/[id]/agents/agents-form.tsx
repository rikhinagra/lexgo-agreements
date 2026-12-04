"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { Icon, Spinner } from "@/components/icons";
import { agentChangeAction, type AgentChangeState } from "./actions";

export function AgentsForm({ mouId, current, defaultDay }: { mouId: string; current: number; defaultDay: string }) {
  const [state, formAction, pending] = useActionState<AgentChangeState, FormData>(agentChangeAction.bind(null, mouId), {});
  const [editedAfter, setEditedAfter] = useState<AgentChangeState | null>(null);
  const err = state.fieldErrors ?? {};
  const val = (k: string, fallback: string) => state.values?.[k] ?? fallback;
  const fieldError = (name: string) => (err[name]?.[0] ? <p className="field-error">{err[name]![0]}</p> : null);
  // If a field is changed after reviewing, the review no longer applies.
  const preview = state.preview && editedAfter !== state ? state.preview : null;
  const touch = () => setEditedAfter(state);

  return (
    <form action={formAction} className="card space-y-6">
      <div className="grid gap-5 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="agents">New number of assistants</label>
          <input className="input" id="agents" name="agents" type="number" inputMode="numeric" min={1} max={500} defaultValue={val("agents", String(current))} onChange={touch} required />
          <p className="hint">Now there {current === 1 ? "is" : "are"} {current}.</p>
          {fieldError("agents")}
        </div>
        <div>
          <label className="label" htmlFor="effective">From which day</label>
          <input className="input" id="effective" name="effective" type="date" defaultValue={val("effective", defaultDay)} onChange={touch} required />
          <p className="hint">For more assistants, pick the day they start. For fewer, pick the 1st of next month or later.</p>
          {fieldError("effective")}
        </div>
      </div>
      <div>
        <label className="label" htmlFor="note">Note <span className="font-normal text-slate">(optional)</span></label>
        <input className="input" id="note" name="note" maxLength={200} defaultValue={val("note", "")} onChange={touch} placeholder="For example: the client asked by email on Jan 10" />
        {fieldError("note")}
      </div>

      {state.error ? <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800">{state.error}</p> : null}

      {preview ? (
        <div className="space-y-3 rounded-xl border border-gold/50 bg-gold/10 p-5" aria-live="polite">
          <p className="font-display text-lg font-bold">Please check this before you confirm</p>
          <ul className="list-disc space-y-1.5 pl-5 text-sm leading-relaxed marker:text-gold">
            {preview.lines.map((l) => (<li key={l}>{l}</li>))}
          </ul>
          <input type="hidden" name="check" value={preview.check} />
          <div className="flex flex-wrap gap-3 pt-1">
            <button name="intent" value="confirm" className="btn-gold" disabled={pending}>
              {pending ? (<><Spinner /> Saving</>) : (<><Icon name="check" className="h-4 w-4" /> Confirm this change</>)}
            </button>
          </div>
        </div>
      ) : null}

      <div className="flex flex-wrap gap-3">
        <button name="intent" value="review" className={preview ? "btn-outline" : "btn-gold"} disabled={pending}>
          {pending ? (<><Spinner /> Working</>) : preview ? "Review again" : "Review the change"}
        </button>
        <Link href={`/admin/mous/${mouId}`} className="btn-outline">Cancel</Link>
      </div>
    </form>
  );
}
