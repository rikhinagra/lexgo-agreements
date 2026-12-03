import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Icon } from "@/components/icons";
import { StatusBadge } from "@/components/StatusBadge";
import { requireAdmin } from "@/lib/auth/session";
import { formatCents } from "@/lib/billing";
import { formatDateTime } from "@/lib/format";
import { invoiceView } from "@/lib/invoice-view";
import { invoiceRecipients } from "@/lib/services/invoice-send";
import { getInvoiceDetail } from "@/lib/services/invoices";
import { FlashMessage } from "@/app/admin/mous/[id]/flash-message";
import { InvoiceActions } from "./invoice-actions";

export const metadata: Metadata = { title: "Invoice" };

function Label({ children }: { children: React.ReactNode }) {
  return <p className="text-xs font-semibold uppercase tracking-wider text-slate">{children}</p>;
}

const EDIT_MESSAGES: Record<string, string> = {
  saved: "Changes saved. The total was worked out again.",
  none: "No changes were made.",
};

export default async function InvoicePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ edited?: string }>;
}) {
  await requireAdmin();
  const { id } = await params;
  const { edited } = await searchParams;
  const banner = edited ? EDIT_MESSAGES[edited] : undefined;
  const invoice = await getInvoiceDetail(id);
  if (!invoice) notFound();
  const { mou } = invoice;
  const v = invoiceView(invoice);
  const open = ["DRAFT", "SENT", "OVERDUE"].includes(invoice.status);

  return (
    <div className="fade-up space-y-7">
      <div>
        <Link href={`/admin/mous/${mou.id}`} className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-slate hover:text-navy">
          <Icon name="arrowLeft" className="h-4 w-4" /> Back to {mou.client.companyName}
        </Link>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-4">
          <h1 className="break-words font-display text-2xl font-bold sm:text-3xl">Invoice {invoice.number}</h1>
          <div className="flex items-center gap-3">
            {invoice.status !== "VOID" ? (
              <a href={`/admin/invoices/${invoice.id}/pdf`} className="btn-outline" download>
                <Icon name="document" className="h-4 w-4" /> Download PDF
              </a>
            ) : null}
            {invoice.status === "DRAFT" ? (
              <Link href={`/admin/invoices/${invoice.id}/edit`} className="btn-outline">
                <Icon name="edit" className="h-4 w-4" /> Edit
              </Link>
            ) : null}
            <StatusBadge status={invoice.status} />
          </div>
        </div>
      </div>

      {banner ? <FlashMessage key={edited} text={banner} tone="ok" /> : null}

      {invoice.status === "DRAFT" ? (
        <p className="rounded-xl border border-gold/40 bg-gold/10 px-4 py-3 text-sm text-navy">
          This invoice is a <strong>draft</strong>. The client has not received it. Check that it is correct.
        </p>
      ) : null}
      {invoice.status === "SENT" && invoice.sentAt ? (
        <p className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900">Sent to the client on {formatDateTime(invoice.sentAt)}. It can no longer be edited.</p>
      ) : null}
      {invoice.status === "OVERDUE" ? (
        <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900">This invoice is <strong>overdue</strong>. It was due on {v.due}. Please follow up with the client. When they pay, press Mark paid.</p>
      ) : null}
      {invoice.status === "PAID" && invoice.paidAt ? (
        <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">Paid on {formatDateTime(invoice.paidAt)}.</p>
      ) : null}
      {invoice.status === "VOID" && invoice.voidedAt ? (
        <p className="rounded-xl border border-navy/10 bg-zinc-50 px-4 py-3 text-sm text-slate">Voided on {formatDateTime(invoice.voidedAt)}. This invoice is cancelled.</p>
      ) : null}

      <article className="card min-w-0 space-y-8 p-6 sm:p-10">
        <h2 className="font-display text-3xl font-bold uppercase tracking-wide text-[#1f3a63]">Invoice</h2>

        <div className="grid gap-5 sm:grid-cols-3">
          <div><Label>Invoice number</Label><p className="mt-1 break-words font-semibold">{invoice.number}</p></div>
          <div><Label>Invoice date</Label><p className="mt-1 font-semibold">{v.issued}</p></div>
          <div><Label>Payment due</Label><p className="mt-1 font-semibold">{v.due}</p></div>
        </div>

        <div>
          <Label>Billed to</Label>
          <p className="mt-1 break-words font-semibold">{mou.client.companyName}</p>
          {mou.signerName ? <p className="break-words">Attention: {mou.signerName}</p> : null}
          <p className="break-all">{mou.clientEmail}</p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[34rem] text-sm">
            <thead>
              <tr className="bg-[#1f3a63] text-left text-white">
                <th className="px-4 py-3 font-semibold">Description</th>
                <th className="px-4 py-3 text-right font-semibold">Qty (People)</th>
                <th className="px-4 py-3 text-right font-semibold">Billing Period</th>
                <th className="px-4 py-3 text-right font-semibold">Monthly Rate / Person</th>
                <th className="px-4 py-3 text-right font-semibold">Total Amount</th>
              </tr>
            </thead>
            <tbody>
              <tr className="bg-[#f1f5fa]">
                <td className="px-4 py-4">
                  <p>{v.description}</p>
                  <p className="text-xs text-slate">({v.detail})</p>
                </td>
                <td className="px-4 py-4 text-right tabular-nums">{v.qty}</td>
                <td className="px-4 py-4 text-right">{v.period}</td>
                <td className="px-4 py-4 text-right tabular-nums">{v.rate}</td>
                <td className="px-4 py-4 text-right tabular-nums">{v.total}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <dl className="ml-auto w-full max-w-xs space-y-2 text-sm">
          <div className="flex justify-between"><dt>Subtotal</dt><dd className="tabular-nums">{v.total}</dd></div>
          <div className="flex justify-between"><dt>Tax / Fees</dt><dd className="tabular-nums">{v.tax}</dd></div>
          <div className="flex justify-between border-t border-[#1f3a63] pt-3 text-base font-bold"><dt>TOTAL AMOUNT DUE</dt><dd className="tabular-nums">{formatCents(invoice.amountCents)}</dd></div>
        </dl>
      </article>

      {open ? (
        <section className="card min-w-0 space-y-4">
          <h2 className="font-display text-xl font-bold">Actions</h2>
          <InvoiceActions
            id={invoice.id}
            number={invoice.number}
            amount={formatCents(invoice.amountCents)}
            company={mou.client.companyName}
            canSend={invoice.status === "DRAFT"}
            recipients={invoiceRecipients(mou)}
          />
        </section>
      ) : null}
    </div>
  );
}
