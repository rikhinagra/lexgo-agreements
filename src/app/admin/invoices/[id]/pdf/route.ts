import { requireAdmin } from "@/lib/auth/session";
import { getInvoiceDetail } from "@/lib/services/invoices";
import { buildInvoicePdf } from "@/lib/services/invoice-send";

/** The invoice as a PDF. Admins only. A voided invoice has no PDF. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const { id } = await params;
  const invoice = await getInvoiceDetail(id);
  if (!invoice || invoice.status === "VOID") return new Response("Not found", { status: 404 });
  const pdf = await buildInvoicePdf(invoice);
  return new Response(Buffer.from(pdf.bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${pdf.filename}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
