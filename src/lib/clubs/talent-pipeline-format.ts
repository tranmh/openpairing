/**
 * Pure display formatters for the club Talent-Pipeline metrics, extracted from
 * the table so the signed "+/−, em-dash for NULL" rules are unit-testable.
 */

const EM_DASH = "—";

/** Median 12-month percentile delta: signed, 1 decimal, em-dash for NULL. */
export function formatSignedDelta(value: number | null | undefined): string {
  if (value === null || value === undefined) return EM_DASH;
  return `${value > 0 ? "+" : ""}${value.toFixed(1)}`;
}

/** Median age-adjusted score: signed integer, em-dash for NULL. */
export function formatSignedInt(value: number | null | undefined): string {
  if (value === null || value === undefined) return EM_DASH;
  return `${value > 0 ? "+" : ""}${value}`;
}

/** Green for positive, red for negative, muted for zero / NULL. */
export function signColor(value: number | null | undefined): string {
  if (value === null || value === undefined || value === 0)
    return "var(--bg-muted, #666)";
  return value > 0 ? "var(--bg-ok, #3d6536)" : "var(--bg-err, #a8341f)";
}
