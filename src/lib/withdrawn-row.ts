/**
 * The row of a withdrawn player or team in a standings / player table: muted
 * ink and italics (`.row-withdrawn` in globals.css). It replaces a 50 %
 * opacity that left the row at about 2.2:1, below WCAG AA (altbach-day
 * FINDING-39); the muted ink keeps it at 5.3:1 or more.
 */
export const WITHDRAWN_ROW_CLASS = "row-withdrawn";

/** `base` plus the withdrawn class when `withdrawn`. */
export function withdrawnRowClass(base: string, withdrawn: boolean | null | undefined): string {
  const classes = [base, withdrawn ? WITHDRAWN_ROW_CLASS : ""].filter(Boolean);
  return classes.join(" ");
}
