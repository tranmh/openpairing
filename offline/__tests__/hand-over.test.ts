/**
 * Finding 75: a second start waits for a live holder as long as the holder's
 * own start may legitimately take. Finding 90: a holder that stopped or died
 * is taken over at once (no exit 11 with no server running).
 */
import { describe, expect, test } from "vitest";
import { HAND_OVER_LIVE_CAP_MS, handOverStep } from "../launcher/hand-over";

const HAND_OVER_NOT_ANSWERING_MS = 120_000; // the flat wait of finding 75, kept here as a reference point
import type { LockRead } from "../launcher/lock";

const held = (port?: number): LockRead => ({
  kind: "held",
  raw: "{}",
  info: { pid: 1, version: "v", startedAt: "", nonce: "n", endpoint: "e", ...(port ? { port } : {}) },
});

describe("handOverStep", () => {
  test("a holder that answers on its port: hand over", () => {
    expect(handOverStep({ read: held(3000), healthy: true, live: true, elapsedMs: 5 })).toEqual({ kind: "ready", port: 3000 });
  });

  test("the interleaving of finding 68: the holder is live but its start takes longer than 120 s — keep waiting", () => {
    for (const elapsedMs of [HAND_OVER_NOT_ANSWERING_MS, 3 * 60_000, 11 * 60_000]) {
      expect(handOverStep({ read: held(), healthy: false, live: true, elapsedMs })).toEqual({ kind: "wait" });
      expect(handOverStep({ read: held(3000), healthy: false, live: true, elapsedMs })).toEqual({ kind: "wait" });
    }
    // … and then answers: hand over (exit 10), not 11.
    expect(handOverStep({ read: held(3000), healthy: true, live: true, elapsedMs: 11 * 60_000 })).toEqual({ kind: "ready", port: 3000 });
  });

  test("finding 90: a holder that does not answer its endpoints (it died during its start) is taken over at once, not waited for", () => {
    for (const elapsedMs of [0, 1, HAND_OVER_NOT_ANSWERING_MS]) {
      expect(handOverStep({ read: held(), healthy: false, live: false, elapsedMs })).toEqual({ kind: "take-over", why: "dead" });
    }
  });

  test("even a live holder is given up after the cap (its own start has failed by then)", () => {
    expect(HAND_OVER_LIVE_CAP_MS).toBeGreaterThan(10 * 60_000 + 3 * 60_000);
    expect(handOverStep({ read: held(), healthy: false, live: true, elapsedMs: HAND_OVER_LIVE_CAP_MS })).toEqual({ kind: "give-up" });
  });

  test("the lock disappeared: the holder stopped — take over (finding 90)", () => {
    expect(handOverStep({ read: { kind: "absent" }, healthy: false, live: false, elapsedMs: 1 })).toEqual({ kind: "take-over", why: "stopped" });
  });

  test("a lock being written counts by its grace (live passed in)", () => {
    expect(handOverStep({ read: { kind: "writing", ageMs: 0 }, healthy: false, live: true, elapsedMs: 200_000 })).toEqual({ kind: "wait" });
  });
});
