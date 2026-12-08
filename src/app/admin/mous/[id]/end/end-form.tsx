"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { Icon, Spinner } from "@/components/icons";
import { endAction, type EndState } from "./actions";

/** Pressing Enter in a box must never confirm by accident. Confirm is only pressed with a click. */
function noEnterConfirm(previewShown: boolean) {
  return (e: React.KeyboardEvent<HTMLFormElement>) => {
    if (previewShown && e.key === "Enter" && e.target instanceof HTMLInputElement) e.preventDefault();
  };
}

export function EndForm({ mouId, today }: { mouId: string; today: string }) {
  const [state, formAction, pending] = useActionState<EndState, FormData>(endAction.bind(null, mouId), {});
  const [editedAfter, setEditedAfter] = useState<EndState | null>(null);
  const err = state.fieldErrors ?? {};
  const fieldError = (name: string) => (err[name]?.[0] ? <p className="field-error">{err[name]![0]}</p> : null);
  // If a field is changed after reviewing, the review no longer applies.
  const preview = state.preview && editedAfter !== state ? state.preview : null;
  const touch = () => setEditedAfter(state);

  return (
    <form action={formAction} onKeyDown={noEnterConfirm(Boolean(preview))} className="card space-y-6">
      <div>
        <label className="label" htmlFor="notice">The day the client gave notice</label>
        <input className="input max-w-xs" id="notice" name="notice" type="date" defaultValue={state.values?.notice ?? today} onChange={touch} required />
        <p className="hint">Today, or the day the client wrote to you. The last day of service is 30 days after this day.</p>
        {fieldError("notice")}
      </div>
      <div>
        <label className="label" htmlFor="note">Note <span className="font-normal text-slate">(optional)</span></label>
        <input className="input" id="note" name="note" maxLength={200} defaultValue={state.values?.note ?? ""} onChange={touch} placeholder="For example: the client wrote to us on Jan 10" />
        {fieldError("note")}
      </div>

      <label className="flex cursor-pointer items-start gap-3 text-sm leading-relaxed">
        <input className="mt-1 h-5 w-5 shrink-0 accent-navy" type="checkbox" name="emailClient" defaultChecked={state.values ? state.values.emailClient === "on" : true} />
        <span><strong>Email the client a confirmation.</strong> It tells them the notice day and the last day. Your team also gets a short email.</span>
      </label>

      {state.error ? <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800">{state.error}</p> : null}

      {preview ? (
        <div className="space-y-3 rounded-xl border border-gold/50 bg-gold/10 p-5" aria-live="polite">
          <p className="font-display text-lg font-bold">Please check this before you confirm</p>
          <ul className="list-disc space-y-1.5 pl-5 text-sm leading-relaxed marker:text-gold">
            {preview.lines.map((l) => (<li key={l}>{l}</li>))}
          </ul>
          <input type="hidden" name="check" value={preview.check} />
          <div className="pt-1">
            <button name="intent" value="confirm" className="btn bg-red-600 hover:bg-red-700" disabled={pending}>
              {pending ? (<><Spinner /> Saving</>) : (<><Icon name="check" className="h-4 w-4" /> Confirm, end this contract</>)}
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
