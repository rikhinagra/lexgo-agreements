import Link from "next/link";
import { Icon } from "@/components/icons";
import { pageItems } from "@/lib/paging";

const base = "inline-flex h-10 min-w-10 items-center justify-center rounded-lg px-3 text-sm font-medium transition";

/** Previous, numbered pages and Next. `href` builds the address for a page number. */
export function Pagination({
  current, pageCount, total, pageSize, noun, href,
}: {
  current: number;
  pageCount: number;
  total: number;
  pageSize: number;
  noun: [string, string];
  href: (page: number) => string;
}) {
  const from = (current - 1) * pageSize + 1;
  const to = Math.min(total, current * pageSize);
  const prevOff = current <= 1;
  const nextOff = current >= pageCount;
  const off = `${base} cursor-not-allowed border border-navy/10 text-slate/50`;
  const on = `${base} border border-navy/15 text-navy hover:border-navy/40 hover:bg-white`;

  return (
    <nav aria-label="Pages" className="flex flex-col items-center justify-between gap-4 text-sm text-slate sm:flex-row">
      <p>
        Showing <strong className="text-navy">{from}</strong> to <strong className="text-navy">{to}</strong> of{" "}
        <strong className="text-navy">{total}</strong> {total === 1 ? noun[0] : noun[1]}
      </p>
      {pageCount > 1 ? (
        <div className="flex items-center gap-2">
          {prevOff ? (
            <span aria-disabled="true" className={off}><Icon name="arrowLeft" className="mr-1 h-4 w-4" /> Previous</span>
          ) : (
            <Link href={href(current - 1)} rel="prev" className={on}><Icon name="arrowLeft" className="mr-1 h-4 w-4" /> Previous</Link>
          )}
          <ul className="hidden items-center gap-1 sm:flex">
            {pageItems(current, pageCount).map((item, i) =>
              item === "gap" ? (
                <li key={`gap-${i}`} aria-hidden="true" className="px-1 text-slate">...</li>
              ) : (
                <li key={item}>
                  {item === current ? (
                    <span aria-current="page" className={`${base} bg-navy text-white`}>{item}</span>
                  ) : (
                    <Link href={href(item)} aria-label={`Page ${item}`} className={`${base} text-navy hover:bg-white`}>{item}</Link>
                  )}
                </li>
              ),
            )}
          </ul>
          <span className="px-1 sm:hidden">Page {current} of {pageCount}</span>
          {nextOff ? (
            <span aria-disabled="true" className={off}>Next <Icon name="arrowRight" className="ml-1 h-4 w-4" /></span>
          ) : (
            <Link href={href(current + 1)} rel="next" className={on}>Next <Icon name="arrowRight" className="ml-1 h-4 w-4" /></Link>
          )}
        </div>
      ) : null}
    </nav>
  );
}
