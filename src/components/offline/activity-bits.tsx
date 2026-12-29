import Link from "next/link";

/**
 * Small presentational pieces of the offline activity views (Admin → System
 * card, `/admin/offline/arbiters`, `/admin/offline/arbiters/[userId]`;
 * docs/plans/offline-arbiter-activity.md). Text comes in as props, translated
 * by the server component that renders them.
 */

const OUTCOME_STYLE: Record<string, { mark: string; cls: string }> = {
  ok: { mark: "✓", cls: "border-green-700/40 bg-green-50 text-green-900 dark:border-green-400/40 dark:bg-green-950/40 dark:text-green-200" },
  refused: { mark: "!", cls: "border-amber-700/50 bg-amber-50 text-amber-900 dark:border-amber-400/50 dark:bg-amber-950/40 dark:text-amber-200" },
  error: { mark: "✕", cls: "border-red-700/50 bg-red-50 text-red-900 font-semibold dark:border-red-400/50 dark:bg-red-950/40 dark:text-red-200" },
};

/** The outcome as a pill: a mark and the word (never colour alone). */
export function OutcomeBadge({ outcome, label }: { outcome: string; label: string }) {
  const style = OUTCOME_STYLE[outcome] ?? OUTCOME_STYLE.ok;
  return (
    <span
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs ${style.cls}`}
      data-testid="activity-outcome"
      data-outcome={outcome}
    >
      <span aria-hidden="true">{style.mark}</span>
      {label}
    </span>
  );
}

/** Previous / next links of a server-rendered list (URL-driven). */
export function Pager({
  page,
  totalPages,
  hrefFor,
  labels,
}: {
  page: number;
  totalPages: number;
  hrefFor: (page: number) => string;
  labels: { pageOf: string; previous: string; next: string; nav: string };
}) {
  if (totalPages <= 1) return null;
  return (
    <nav aria-label={labels.nav} className="mt-3 flex flex-wrap items-center justify-end gap-3 text-sm" data-testid="activity-pager">
      <span className="text-stone-600 dark:text-stone-400">{labels.pageOf}</span>
      {page > 1 ? (
        <Link className="rounded border px-2 py-1 underline-offset-2 hover:underline focus-visible:outline-2" href={hrefFor(page - 1)} rel="prev">
          {labels.previous}
        </Link>
      ) : null}
      {page < totalPages ? (
        <Link className="rounded border px-2 py-1 underline-offset-2 hover:underline focus-visible:outline-2" href={hrefFor(page + 1)} rel="next">
          {labels.next}
        </Link>
      ) : null}
    </nav>
  );
}

/** A query string of the non-empty values (`?a=1&b=x`, or "" when none). */
export function queryString(values: Record<string, string | number | null | undefined>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(values)) if (v !== null && v !== undefined && v !== "" && !(k === "page" && v === 1)) sp.set(k, String(v));
  const s = sp.toString();
  return s ? `?${s}` : "";
}

export const thClass = "p-2 text-left font-medium whitespace-nowrap";
export const tdNum = "p-2 tabular-nums";
