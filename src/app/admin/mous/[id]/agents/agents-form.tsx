"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { Icon, Spinner } from "@/components/icons";
import { agentChangeAction, type AgentChangeState } from "./actions";

type Mode = "add" | "remove";

/** Pressing Enter in a box must never confirm by accident. Confirm is only pressed with a click. */
function noEnterConfirm(previewShown: boolean) {
  return (e: React.KeyboardEvent<HTMLFormElement>) => {
    if (previewShown && e.key === "Enter" && e.target instanceof HTMLInputElement) e.preventDefault();
  };
}

export function AgentsForm({
  mouId, current, since, planned, addDay, removeDay,
}: {
  mouId: string;
  current: number;
  /** For example "since Dec 2, 2026". */
  since: string;
  /** Changes already saved for a later day, such as "From Jan 1, 2027: 2 assistants". */
  planned: string[];
  addDay: string;
  removeDay: string;
}) {
  const [state, formAction, pending] = useActionState<AgentChangeState, FormData>(agentChangeAction.bind(null, mouId), {});
  const [editedAfter, setEditedAfter] = useState<AgentChangeState | null>(null);
  const [mode, setMode] = useState<Mode>((state.values?.mode as Mode) === "remove" ? "remove" : "add");
  const [count, setCount] = useState(state.values?.count ?? "1");
  const [day, setDay] = useState(state.values?.effective ?? addDay);
  const err = state.fieldErrors ?? {};
  const fieldError = (name: string) => (err[name]?.[0] ? <p className="field-error">{err[name]![0]}</p> : null);
  // If anything is changed after reviewing, the review no longer applies.
  const preview = state.preview && editedAfter !== state ? state.preview : null;
  const touch = () => setEditedAfter(state);

  const n = Number(count);
  const after = Number.isInteger(n) && n >= 1 ? (mode === "add" ? current + n : current - n) : null;
  const pick = (m: Mode) => {
    setMode(m);
    setDay(m === "add" ? addDay : removeDay);
    touch();
  };

  return (
    <form action={formAction} onKeyDown={noEnterConfirm(Boolean(preview))} className="card space-y-6">
      <div className="rounded-xl bg-cream px-5 py-4">
        <p className="text-sm text-slate">Working now</p>
        <p className="font-display text-2xl font-bold">{current} {current === 1 ? "assistant" : "assistants"}</p>
        <p className="text-sm text-slate">{since}</p>
        {planned.length > 0 ? (
          <ul className="mt-2 space-y-0.5 text-sm text-navy">
            {planned.map((p) => (<li key={p}>{p}</li>))}
          </ul>
        ) : null}
      </div>

      <fieldset>
        <legend className="label">What do you want to do?</legend>
        <input type="hidden" name="mode" value={mode} />
        <div className="grid grid-cols-2 gap-3" role="group" aria-label="Add or remove">
          {(["add", "remove"] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => pick(m)}
              aria-pressed={mode === m}
              className={`flex min-h-12 items-center justify-center gap-2 rounded-lg border px-4 py-2.5 text-sm font-semibold transition ${mode === m ? "border-gold bg-gold/15 text-navy" : "border-navy/15 bg-white text-slate hover:border-navy/40"}`}
            >
              <Icon name={m === "add" ? "plus" : "x"} className="h-4 w-4" />
              {m === "add" ? "Add assistants" : "Remove assistants"}
            </button>
          ))}
        </div>
        {fieldError("mode")}
      </fieldset>

      <div className="grid gap-5 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="count">How many {mode === "add" ? "to add" : "to remove"}?</label>
          <input className="input" id="count" name="count" type="number" inputMode="numeric" min={1} max={500} value={count} onChange={(e) => { setCount(e.target.value); touch(); }} required />
          {after !== null && after >= 1 ? <p className="hint">After this there will be <strong className="text-navy">{after}</strong>.</p> : null}
          {fieldError("count")}
        </div>
        <div>
          <label className="label" htmlFor="effective">{mode === "add" ? "The day they start" : "From which month"}</label>
          <input className="input" id="effective" name="effective" type="date" value={day} onChange={(e) => { setDay(e.target.value); touch(); }} required />
          <p className="hint">{mode === "add" ? "Today or a later day. The extra invoice counts the days from this day to the end of that month." : "Pick the 1st of next month or later. They stay until then, and nothing is refunded."}</p>
          {fieldError("effective")}
        </div>
      </div>

      <div>
        <label className="label" htmlFor="note">Note <span className="font-normal text-slate">(optional)</span></label>
        <input className="input" id="note" name="note" maxLength={200} defaultValue={state.values?.note ?? ""} onChange={touch} placeholder="For example: the client asked by email on Jan 10" />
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
        {/* While the yellow box is showing, the choices are Confirm (inside it) or Cancel. Changing a field brings Review back. */}
        {!preview ? (
          <button name="intent" value="review" className="btn-gold" disabled={pending}>
            {pending ? (<><Spinner /> Working</>) : "Review"}
          </button>
        ) : null}
        <Link href={`/admin/mous/${mouId}`} className="btn-outline">Cancel</Link>
      </div>
    </form>
  );
}
