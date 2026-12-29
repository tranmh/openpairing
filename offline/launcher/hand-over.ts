/**
 * How long a second start waits for the running instance (finding 75,
 * docs/plans/offline-single-binary.md).
 *
 * The second launcher (B) found the lock held and waits until the holder (A)
 * answers on its port, then hands over (exit 10). Before finding 75 it gave up
 * after a flat 120 s (exit 11, "holder not answering") — shorter than A's own
 * legitimate start: up to `MAINTENANCE_WAIT_MS` (10 min) for the maintenance
 * lock, the unpack, then 180 s for the server's health. Two launchers started
 * at the same moment on a loaded machine (the Windows VM next to another
 * agent's builds) could therefore end with A running and B answering 11
 * although nothing was wrong: the interleaving of finding 68.
 *
 * Then: while the holder is live — some endpoint named in the lock answers
 * (`lockIsLive`, the same test a contender uses before breaking a lock) — B
 * keeps waiting, up to `HAND_OVER_LIVE_CAP_MS`, which covers A's worst case.
 *
 * Finding 90: a holder that DIED during its start (the Windows race: A's
 * lock rewrite failed with EPERM, A exited 1) left B waiting for nobody and
 * ending with 11 — no server at all. Now a lock that disappeared, or whose
 * endpoints all report dead, means "take over": B goes back to taking the
 * lock itself (`launcher.ts`, at most `MAX_TAKE_OVERS` times) and starts the
 * server. 11 remains only for a live holder that never becomes ready within
 * the cap, or a holder that kept dying while B tried to take over.
 */
import type { LockRead } from "./lock";

/** The holder's worst legitimate start: maintenance wait (10 min) + unpack + health (3 min), with room. */
export const HAND_OVER_LIVE_CAP_MS = 15 * 60_000;
/** How often one start takes over from a holder that died before it gives up (exit 11). */
export const MAX_TAKE_OVERS = 3;

export type HandOverStep =
  | { kind: "ready"; port: number }
  | { kind: "take-over"; why: "stopped" | "dead" }
  | { kind: "wait" }
  | { kind: "give-up" };

export function handOverStep(s: { read: LockRead; healthy: boolean; live: boolean; elapsedMs: number }): HandOverStep {
  if (s.read.kind === "absent") return { kind: "take-over", why: "stopped" };
  if (s.read.kind === "held" && s.read.info.port && s.healthy) return { kind: "ready", port: s.read.info.port };
  if (s.elapsedMs >= HAND_OVER_LIVE_CAP_MS) return { kind: "give-up" };
  if (s.live) return { kind: "wait" };
  return { kind: "take-over", why: "dead" };
}
