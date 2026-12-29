import { isSyncEnabled } from "./sync-gate";

/**
 * Decide whether the monthly FIDE rating-list sync cron should be started.
 *
 * Contract is shared with the DWZ cron — see `./sync-gate.ts` for the full
 * opt-OUT semantics. Summary: unset → ON; literal "false" (case/whitespace
 * insensitive) → OFF; anything else → ON.
 *
 * Rationale: the FIDE cron was previously opt-IN via FIDE_SYNC_ENABLED="true",
 * so any deployment that forgot the env var silently skipped the monthly sync.
 * We now require an explicit FIDE_SYNC_ENABLED="false" to disable.
 */
export function isFideSyncEnabled(
  env: NodeJS.ProcessEnv | Record<string, string | undefined>,
): boolean {
  return isSyncEnabled(env.FIDE_SYNC_ENABLED);
}
