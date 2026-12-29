import { isSyncEnabled } from "./sync-gate";

/**
 * Decide whether the daily DWZ rating-list sync cron should be started.
 *
 * Contract is shared with the FIDE cron — see `./sync-gate.ts` for the full
 * opt-OUT semantics. Summary: unset → ON; literal "false" (case/whitespace
 * insensitive) → OFF; anything else → ON.
 *
 * Rationale: the cron was previously opt-IN via DWZ_SYNC_ENABLED="true", so any
 * deployment that forgot the env var silently skipped the sync. We now
 * require an explicit DWZ_SYNC_ENABLED="false" to disable. Treating ambiguous
 * values ("0", "no") as still-enabled is the safer failure mode: a misconfigured
 * operator gets a running cron, not a silent skip.
 */
export function isDwzSyncEnabled(
  env: NodeJS.ProcessEnv | Record<string, string | undefined>,
): boolean {
  return isSyncEnabled(env.DWZ_SYNC_ENABLED);
}
