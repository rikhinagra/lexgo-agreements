import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Icon } from "@/components/icons";
import { requireAdmin } from "@/lib/auth/session";
import { getInvoiceDetail } from "@/lib/services/invoices";
import { EditInvoiceForm } from "./edit-form";

export const metadata: Metadata = { title: "Edit invoice" };

const iso = (d: Date) => d.toISOString().slice(0, 10);
const dollars = (cents: number) => (cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2));

export default async function EditInvoicePage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const { id } = await params;
  const invoice = await getInvoiceDetail(id);
  if (!invoice) notFound();
  // Only a draft can be changed. Anything else goes back to the invoice.
  if (invoice.status !== "DRAFT") redirect(`/admin/invoices/${id}`);

  return (
    <div className="fade-up space-y-6">
      <div>
        <Link href={`/admin/invoices/${id}`} className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-slate hover:text-navy">
          <Icon name="arrowLeft" className="h-4 w-4" /> Back to invoice
        </Link>
        <h1 className="mb-1 mt-3 break-words font-display text-3xl font-bold sm:text-4xl">Edit invoice {invoice.number}</h1>
        <p className="break-words text-slate">{invoice.mou.client.companyName}. This invoice is a draft, so nothing has gone to the client.</p>
      </div>
      <div className="max-w-2xl">
        <EditInvoiceForm
          id={invoice.id}
          number={invoice.number}
          year={invoice.serviceYear}
          month={invoice.serviceMonth}
          initial={{
            agents: String(invoice.agents),
            rate: dollars(invoice.rateCents),
            periodStart: iso(invoice.periodStart),
            periodEnd: iso(invoice.periodEnd),
            issueDate: iso(invoice.issueDate),
            dueDate: iso(invoice.dueDate),
          }}
        />
      </div>
    </div>
  );
}
