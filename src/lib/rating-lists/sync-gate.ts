/**
 * Shared opt-OUT gate for rating-list sync crons (DWZ + FIDE).
 *
 * Contract (opt-OUT, not opt-IN):
 * - Unset, undefined, or empty string → enabled (production-safe default).
 * - Literal "false" (case-insensitive, surrounding whitespace ignored) → disabled.
 * - Any other value (e.g. "true", "1", "0", "no", "yes") → enabled.
 *
 * Rationale: the crons were previously opt-IN via *_SYNC_ENABLED="true", so any
 * deployment that forgot the env var silently skipped the scheduled sync. We now
 * require an explicit *_SYNC_ENABLED="false" to disable. Treating ambiguous
 * values ("0", "no") as still-enabled is the safer failure mode: a misconfigured
 * operator gets a running cron, not a silent skip.
 *
 * Callers should wrap this in a domain-named export (`isDwzSyncEnabled`,
 * `isFideSyncEnabled`) so each cron site has a clear named function + log-tag.
 */
export function isSyncEnabled(value: string | undefined): boolean {
  if (value === undefined) return true;
  const normalized = value.trim().toLowerCase();
  if (normalized === "") return true;
  if (normalized === "false") return false;
  return true;
}
