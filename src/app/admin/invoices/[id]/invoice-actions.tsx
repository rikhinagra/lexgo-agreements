"use client";

import { useActionState, useState } from "react";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { Icon, Spinner } from "@/components/icons";
import { markPaidAction, voidInvoiceAction, type InvoiceActionState } from "./actions";

export function InvoiceActions({ id, number, amount, company }: { id: string; number: string; amount: string; company: string }) {
  const [paidOpen, setPaidOpen] = useState(false);
  const [voidOpen, setVoidOpen] = useState(false);
  const [paid, paidAction, paidPending] = useActionState<InvoiceActionState, FormData>(
    markPaidAction.bind(null, id) as (s: InvoiceActionState, f: FormData) => Promise<InvoiceActionState>, {},
  );
  const [voided, voidAction, voidPending] = useActionState<InvoiceActionState, FormData>(
    voidInvoiceAction.bind(null, id) as (s: InvoiceActionState, f: FormData) => Promise<InvoiceActionState>, {},
  );
  const error = paid.error ?? voided.error;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-3">
        <button type="button" className="btn-gold" onClick={() => setPaidOpen(true)}>
          <Icon name="checkCircle" className="h-4 w-4" /> Mark paid
        </button>
        <button type="button" className="btn-danger" onClick={() => setVoidOpen(true)}>
          Void invoice
        </button>
      </div>
      {error ? <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800">{error}</p> : null}

      <ConfirmDialog
        open={paidOpen}
        tone="ok"
        onClose={() => setPaidOpen(false)}
        title="Mark this invoice as paid?"
        description={
          <>
            <p><strong className="text-navy">{company}</strong> has paid <strong className="text-navy">{amount}</strong> for invoice {number}.</p>
            <p className="mt-2">If this is the first payment, the agreement becomes Active.</p>
          </>
        }
      >
        <button type="button" className="btn-outline" onClick={() => setPaidOpen(false)} disabled={paidPending}>Not yet</button>
        <form action={paidAction} className="contents">
          <button className="btn-gold" disabled={paidPending}>
            {paidPending ? (<><Spinner /> Saving</>) : "Yes, it is paid"}
          </button>
        </form>
      </ConfirmDialog>

      <ConfirmDialog
        open={voidOpen}
        onClose={() => setVoidOpen(false)}
        title="Void this invoice?"
        description={
          <>
            <p>Invoice <strong className="text-navy">{number}</strong> for {amount} will be cancelled. It stays in the list marked Void.</p>
            <p className="mt-2">This cannot be undone, and the app will not make this month&apos;s invoice again.</p>
          </>
        }
      >
        <button type="button" className="btn-outline" onClick={() => setVoidOpen(false)} disabled={voidPending}>Keep invoice</button>
        <form action={voidAction} className="contents">
          <button className="btn bg-red-600 hover:bg-red-700" disabled={voidPending}>
            {voidPending ? (<><Spinner /> Working</>) : "Yes, void it"}
          </button>
        </form>
      </ConfirmDialog>
    </div>
  );
}
