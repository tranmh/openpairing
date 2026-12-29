/**
 * The rules of an access slip (docs/plans/offline-single-binary.md, Phase 4
 * C/D, "Phase 4 threat model"), pure: its expiry, the session's length, the
 * rate limits of the slip sign-in, what a slip session may do.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

/** After the last day of the tournament (its end, else its start, else today): two days for late results and corrections. */
export const SLIP_MARGIN_MS = 2 * DAY_MS;
/** Never shorter: a slip printed on the last evening still works the next day. */
export const SLIP_MIN_MS = DAY_MS;
/** Never longer: a forgotten slip of a tournament with a wrong end date dies anyway. */
export const SLIP_MAX_MS = 90 * DAY_MS;

/** When a slip issued `now` stops working. */
export function slipExpiry(t: { dateFrom: Date | null; dateTo: Date | null }, now: Date): Date {
  const last = t.dateTo ?? t.dateFrom ?? now;
  const endOfLastDay = new Date(Date.UTC(last.getUTCFullYear(), last.getUTCMonth(), last.getUTCDate() + 1));
  const at = endOfLastDay.getTime() + SLIP_MARGIN_MS;
  const min = now.getTime() + SLIP_MIN_MS;
  const max = now.getTime() + SLIP_MAX_MS;
  return new Date(Math.min(max, Math.max(min, at)));
}

/** A slip session (the cookie) lives 12 hours at most, never past the slip. */
export const SLIP_SESSION_MS = 12 * 60 * 60 * 1000;

export function slipSessionExpiry(slipExpiresAt: Date, now: Date): Date {
  return new Date(Math.min(slipExpiresAt.getTime(), now.getTime() + SLIP_SESSION_MS));
}

/**
 * The slip sign-in's limits. Per address: 10 attempts a minute; 30 failed
 * attempts in 15 minutes lock the address for the rest of those 15 minutes.
 * Per tournament (every address together): 120 failed attempts a minute.
 * With 500 valid slips in a 2^40 space, a guess hits with p ≈ 4.5 × 10^-10;
 * at the global cap (172 800 failures a day) ≈ 7.9 × 10^-5 hits a day,
 * ≈ 0.03 over a year of nonstop guessing.
 */
export const SLIP_LIMITS = {
  attemptsPerAddress: { max: 10, windowMs: 60_000 },
  failuresPerAddress: { max: 30, windowMs: 15 * 60_000 },
  failuresPerTournament: { max: 120, windowMs: 60_000 },
} as const;

export type SlipIssueSelection = "all" | "selected" | "missing";

/** Which players a bulk issue covers: all given, only those without a valid slip ("missing"). */
export function playersToIssue(
  candidates: readonly string[],
  selection: SlipIssueSelection,
  withValidSlip: ReadonlySet<string>,
): string[] {
  return selection === "missing" ? candidates.filter((id) => !withValidSlip.has(id)) : [...candidates];
}
