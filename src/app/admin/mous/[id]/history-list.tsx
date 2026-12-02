"use client";

import { useState, useTransition } from "react";
import type { HistoryItem } from "@/lib/history-view";
import { loadMoreHistoryAction } from "./actions";

const STEP = 10;

export function HistoryList({
  mouId, initial, total, initialHasMore,
}: { mouId: string; initial: HistoryItem[]; total: number; initialHasMore: boolean }) {
  const [items, setItems] = useState(initial);
  const [hasMore, setHasMore] = useState(initialHasMore);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const left = Math.max(0, total - items.length);
  const next = Math.min(STEP, left);

  function showMore() {
    const last = items[items.length - 1];
    if (!last || pending) return;
    setError(null);
    startTransition(async () => {
      const res = await loadMoreHistoryAction(mouId, last.id);
      if (res.error || !res.items) {
        setError(res.error ?? "Could not load more history.");
        return;
      }
      const seen = new Set(items.map((i) => i.id));
      const fresh = res.items.filter((i) => !seen.has(i.id));
      setItems((cur) => [...cur, ...fresh]);
      setHasMore(Boolean(res.hasMore));
    });
  }

  return (
    <div>
      <ol className="relative space-y-5 border-l border-navy/15 pl-6">
        {items.map((h) => (
          <li key={h.id} className="relative">
            <span className="absolute -left-[31px] top-1.5 h-3 w-3 rounded-full border-2 border-white bg-gold ring-1 ring-navy/20" />
            <p className="text-sm font-semibold">{h.label}</p>
            <p className="break-all text-xs text-slate">by {h.actor}</p>
            <p className="text-xs text-slate">{h.when}</p>
          </li>
        ))}
      </ol>
      <div aria-live="polite">
        {error ? <p className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800" role="alert">{error}</p> : null}
      </div>
      {hasMore ? (
        <button type="button" onClick={showMore} disabled={pending} className="btn-outline mt-6">
          {pending ? "Loading..." : left > 0 ? `Show ${next} more (${left} older)` : "Show more"}
        </button>
      ) : null}
    </div>
  );
}
