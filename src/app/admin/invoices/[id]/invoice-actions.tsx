"use client";

import { useActionState, useState } from "react";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { Icon, Spinner } from "@/components/icons";
import { markPaidAction, sendInvoiceAction, voidInvoiceAction, type InvoiceActionState } from "./actions";

export function InvoiceActions({
  id, number, amount, company, canSend, recipients,
}: { id: string; number: string; amount: string; company: string; canSend: boolean; recipients: { to: string; cc: string[] } }) {
  const [sendOpen, setSendOpen] = useState(false);
  const [sent, sendAction, sendPending] = useActionState<InvoiceActionState, FormData>(
    sendInvoiceAction.bind(null, id) as (s: InvoiceActionState, f: FormData) => Promise<InvoiceActionState>, {},
  );
  const [paidOpen, setPaidOpen] = useState(false);
  const [voidOpen, setVoidOpen] = useState(false);
  const [paid, paidAction, paidPending] = useActionState<InvoiceActionState, FormData>(
    markPaidAction.bind(null, id) as (s: InvoiceActionState, f: FormData) => Promise<InvoiceActionState>, {},
  );
  const [voided, voidAction, voidPending] = useActionState<InvoiceActionState, FormData>(
    voidInvoiceAction.bind(null, id) as (s: InvoiceActionState, f: FormData) => Promise<InvoiceActionState>, {},
  );
  const error = sent.error ?? paid.error ?? voided.error;

  // The pop-up stays open while the email goes out, and closes when the answer comes back.
  const [sentAtOpen, setSentAtOpen] = useState<InvoiceActionState | null>(null);
  const sendDialogOpen = sendOpen && sent === sentAtOpen;

  return (
    <div className="space-y-4">
      {sent.done === "sent" ? (
        <p role="status" className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-900">
          <Icon name="checkCircle" className="mt-0.5 h-4 w-4 shrink-0" />
          <span>Invoice sent to {recipients.to}{recipients.cc.length > 0 ? `, with a copy to ${recipients.cc.length} other ${recipients.cc.length === 1 ? "person" : "people"}` : ""}.</span>
        </p>
      ) : null}
      <div className="flex flex-wrap gap-3">
        {canSend && sent.done !== "sent" ? (
          <button type="button" className="btn-gold" onClick={() => { setSentAtOpen(sent); setSendOpen(true); }}>
            <Icon name="send" className="h-4 w-4" /> Send invoice
          </button>
        ) : null}
        <button type="button" className={canSend && sent.done !== "sent" ? "btn-outline" : "btn-gold"} onClick={() => setPaidOpen(true)}>
          <Icon name="checkCircle" className="h-4 w-4" /> Mark paid
        </button>
        <button type="button" className="btn-danger" onClick={() => setVoidOpen(true)}>
          Void invoice
        </button>
      </div>
      {error ? <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800">{error}</p> : null}

      <ConfirmDialog
        open={sendDialogOpen}
        tone="ok"
        onClose={() => setSendOpen(false)}
        title="Send this invoice to the client?"
        description={
          <>
            <p>Invoice <strong className="text-navy">{number}</strong> for <strong className="text-navy">{amount}</strong> will be emailed to <strong className="break-all text-navy">{recipients.to}</strong> with the PDF attached.</p>
            {recipients.cc.length > 0 ? <p className="mt-2 break-all">Copies go to: {recipients.cc.join(", ")}.</p> : null}
            <p className="mt-2">After it is sent, you cannot edit it. Check it once more first.</p>
          </>
        }
      >
        <button type="button" className="btn-outline" onClick={() => setSendOpen(false)} disabled={sendPending}>Not yet</button>
        <form action={sendAction} className="contents">
          <button className="btn-gold" disabled={sendPending}>
            {sendPending ? (<><Spinner /> Sending</>) : "Yes, send it"}
          </button>
        </form>
      </ConfirmDialog>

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
