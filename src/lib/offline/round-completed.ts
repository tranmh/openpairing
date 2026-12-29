/**
 * The seam of "a round was completed" for the offline sync
 * (docs/plans/offline-single-binary.md, Phase 3b, A.5): called from
 * `fireNextRoundPaired` (src/lib/push/next-round.ts), which every writer that
 * completes a round calls after its commit. In the offline profile the
 * tournament (or its event) is pushed at the next chance, detached; outside
 * the profile nothing happens and nothing is loaded. Never throws.
 */
import { isOfflineProfile } from "./profile";

export function offlineRoundCompleted(tournamentId: string): void {
  if (!isOfflineProfile()) return;
  void import("./background-sync")
    .then((m) => m.noteRoundCompleted(tournamentId, async () => (await import("./binary-sync")).defaultBinaryContext("")))
    .catch((err: unknown) => console.warn("[offline-sync] round-completed push not scheduled:", (err as Error)?.message));
}
