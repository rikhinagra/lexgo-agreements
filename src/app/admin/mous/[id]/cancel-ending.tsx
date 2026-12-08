"use client";

import { useActionState, useState } from "react";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { Spinner } from "@/components/icons";
import { cancelEndingAction, type CancelEndState } from "./end/actions";

export function CancelEnding({ mouId, lastDay }: { mouId: string; lastDay: string }) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState<CancelEndState, FormData>(
    cancelEndingAction.bind(null, mouId) as (s: CancelEndState, f: FormData) => Promise<CancelEndState>, {},
  );
  return (
    <div className="space-y-3">
      <button type="button" className="btn-outline" onClick={() => setOpen(true)}>Cancel the ending</button>
      {state.error ? <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800">{state.error}</p> : null}
      <ConfirmDialog
        open={open}
        tone="ok"
        onClose={() => setOpen(false)}
        title="Cancel the ending?"
        description={
          <>
            <p>The agreement will carry on, and the last day ({lastDay}) is removed. You can end it again later.</p>
          </>
        }
      >
        <form action={action} className="w-full space-y-5">
          <label className="flex cursor-pointer items-start gap-3 rounded-xl bg-cream px-4 py-3 text-sm leading-relaxed text-navy">
            <input className="mt-0.5 h-5 w-5 shrink-0 accent-navy" type="checkbox" name="emailClient" defaultChecked />
            <span>Email the client that the agreement carries on.</span>
          </label>
          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <button type="button" className="btn-outline whitespace-nowrap" onClick={() => setOpen(false)} disabled={pending}>Keep the ending</button>
            <button className="btn-gold whitespace-nowrap" disabled={pending}>{pending ? (<><Spinner /> Working</>) : "Yes, cancel the ending"}</button>
          </div>
        </form>
      </ConfirmDialog>
    </div>
  );
}
