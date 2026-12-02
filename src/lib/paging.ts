/** The page buttons to show: numbers with "gap" where pages are skipped, for example 1 gap 4 5 6 gap 12. */
export type PageItem = number | "gap";

export function pageItems(current: number, count: number): PageItem[] {
  if (count <= 7) return Array.from({ length: count }, (_, i) => i + 1);
  const wanted = new Set([1, count, current - 1, current, current + 1]);
  if (current <= 3) [2, 3, 4].forEach((n) => wanted.add(n));
  if (current >= count - 2) [count - 3, count - 2, count - 1].forEach((n) => wanted.add(n));
  const pages = [...wanted].filter((n) => n >= 1 && n <= count).sort((a, b) => a - b);
  const out: PageItem[] = [];
  pages.forEach((n, i) => {
    if (i > 0) {
      const missing = n - pages[i - 1] - 1;
      // One skipped page is shown as itself, since "..." would hide no more than that.
      if (missing === 1) out.push(n - 1);
      else if (missing > 1) out.push("gap");
    }
    out.push(n);
  });
  return out;
}
