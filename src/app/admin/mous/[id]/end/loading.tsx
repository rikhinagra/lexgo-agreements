import { Skeleton } from "@/components/Skeleton";

export default function EndLoading() {
  return (
    <div className="space-y-6" role="status" aria-label="Loading">
      <div>
        <Skeleton className="h-4 w-36" />
        <Skeleton className="mt-4 h-10 w-72 max-w-full" />
        <Skeleton className="mt-3 h-4 w-80 max-w-full" />
      </div>
      <div className="grid items-start gap-8 lg:grid-cols-[1fr_300px]">
        <div className="card space-y-6">
          <div className="space-y-2"><Skeleton className="h-4 w-56" /><Skeleton className="h-11 w-64" /></div>
          <Skeleton className="h-11 w-full" />
          <Skeleton className="h-11 w-32" />
        </div>
        <Skeleton className="h-56 w-full rounded-2xl" />
      </div>
    </div>
  );
}
