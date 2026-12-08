import { Skeleton } from "@/components/Skeleton";

export default function SettingsLoading() {
  return (
    <div className="space-y-6" role="status" aria-label="Loading settings">
      <div><Skeleton className="h-10 w-48" /><Skeleton className="mt-3 h-4 w-80 max-w-full" /></div>
      <div className="card max-w-3xl space-y-6">
        {[0, 1, 2, 3, 4].map((f) => (<div key={f} className="space-y-2"><Skeleton className="h-4 w-44" /><Skeleton className="h-11 w-full" /></div>))}
        <Skeleton className="h-11 w-40" />
      </div>
    </div>
  );
}
