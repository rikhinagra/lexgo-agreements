import { Skeleton } from "@/components/Skeleton";

export default function EditInvoiceLoading() {
  return (
    <div className="space-y-6" role="status" aria-label="Loading invoice editor">
      <div>
        <Skeleton className="h-4 w-32" />
        <Skeleton className="mt-4 h-10 w-80 max-w-full" />
        <Skeleton className="mt-3 h-4 w-72 max-w-full" />
      </div>
      <div className="max-w-2xl">
        <div className="card space-y-6">
          <div className="grid gap-5 sm:grid-cols-2">
            {[0, 1, 2, 3, 4, 5].map((f) => (
              <div key={f} className="space-y-2"><Skeleton className="h-4 w-40" /><Skeleton className="h-11 w-full" /></div>
            ))}
          </div>
          <Skeleton className="h-12 w-full rounded-xl" />
          <div className="flex gap-3"><Skeleton className="h-11 w-36" /><Skeleton className="h-11 w-24" /></div>
        </div>
      </div>
    </div>
  );
}
