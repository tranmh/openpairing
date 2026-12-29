/**
 * The resolution a dispute gets when the match report settles it (Phase 5
 * review m13): not an English sentence stored in `ResultDispute.resolution`
 * but a code, translated where a dispute is shown (the disputes page, the
 * director's report dialog, the captain's match page) under
 * `disputes.reportResolution.<code>`. A director's own resolution text (the
 * disputes page's free-text field) is stored as typed and shown as is.
 * Pure (the client renders the label).
 */

export const REPORT_RESOLUTION_CODES = [
  /** The director entered the match's results (rounds PATCH). */
  "directorEntry",
  /** The director approved the report with corrections. */
  "directorCorrection",
  /** The director approved the report as it stood. */
  "approved",
  /** The director decided the last open dispute of the match on the disputes page. */
  "disputeDecided",
  /** The offline binary's push approved the match (the director who pushed). */
  "pushApproved",
] as const;

export type ReportResolutionCode = (typeof REPORT_RESOLUTION_CODES)[number];

const PREFIX = "report:";

/** The stored value of a code. */
export function reportResolutionValue(code: ReportResolutionCode): string {
  return `${PREFIX}${code}`;
}

/** The code a stored resolution names, or null (a director's own text, or nothing). */
export function reportResolutionCode(stored: string | null | undefined): ReportResolutionCode | null {
  if (!stored || !stored.startsWith(PREFIX)) return null;
  const code = stored.slice(PREFIX.length);
  return (REPORT_RESOLUTION_CODES as readonly string[]).includes(code) ? (code as ReportResolutionCode) : null;
}

/**
 * The text to show for a stored resolution: the translated code, else the
 * stored text. `t` translates `reportResolution.<code>` in the caller's
 * namespace (`disputes`).
 */
export function resolutionLabel(stored: string | null | undefined, t: (key: `reportResolution.${ReportResolutionCode}`) => string): string | null {
  const code = reportResolutionCode(stored);
  if (code) return t(`reportResolution.${code}`);
  return stored ?? null;
}
