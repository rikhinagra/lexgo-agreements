import { Skeleton } from "@/components/Skeleton";

export default function InvoiceLoading() {
  return (
    <div className="space-y-7" role="status" aria-label="Loading invoice">
      <div>
        <Skeleton className="h-4 w-40" />
        <div className="mt-4 flex items-center justify-between gap-4">
          <Skeleton className="h-9 w-72 max-w-full" />
          <Skeleton className="h-9 w-28 rounded-full" />
        </div>
      </div>
      <div className="card min-w-0 space-y-8 p-6 sm:p-10">
        <Skeleton className="h-9 w-40" />
        <div className="grid gap-5 sm:grid-cols-3">
          {[0, 1, 2].map((c) => (
            <div key={c} className="space-y-2"><Skeleton className="h-3 w-28" /><Skeleton className="h-5 w-32" /></div>
          ))}
        </div>
        <div className="space-y-2"><Skeleton className="h-3 w-20" /><Skeleton className="h-5 w-48" /><Skeleton className="h-4 w-40" /></div>
        <Skeleton className="h-24 w-full rounded-lg" />
        <div className="ml-auto w-full max-w-xs space-y-3"><Skeleton className="h-4 w-full" /><Skeleton className="h-4 w-full" /><Skeleton className="h-6 w-full" /></div>
      </div>
    </div>
  );
}
