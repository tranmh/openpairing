/**
 * The binary's pure sync decisions (src/lib/offline/sync.ts,
 * docs/plans/offline-single-binary.md, Phase 3b, A.1).
 */
import { describe, expect, it } from "vitest";
import {
  allowedActions,
  backgroundPushDue,
  BACKGROUND_PUSH_INTERVAL_MS,
  BACKGROUND_PUSH_MAX_BACKOFF_MS,
  canonicalJson,
  EMPTY_LOCAL_STATE,
  localSyncStatus,
  parseLocalState,
  payloadHash,
  remoteRowState,
  serializeLocalState,
  stateAfterRefusal,
  type LocalSyncState,
  type LocalSyncStatus,
} from "../sync";

const state = (patch: Partial<LocalSyncState> = {}): LocalSyncState => ({ ...EMPTY_LOCAL_STATE, ...patch });

describe("parseLocalState / serializeLocalState", () => {
  it("round-trips every field", () => {
    const s = state({
      baseHash: "h",
      pendingPush: { pushId: "p1", hash: "h2", checkin: true, startedAt: "2026-01-01T00:00:00.000Z" },
      lastError: { code: "NETWORK", message: "", at: "x" },
      released: { at: "y", reason: "r" },
      conflict: { serverRevision: 4, at: "z" },
      checkedInAt: "c",
      lastPushAt: "l",
      eventId: "e1",
    });
    expect(parseLocalState(serializeLocalState(s))).toEqual(s);
  });

  it.each([null, undefined, "", "not json", "[]", '{"v":2}', "42"])("reads %j as empty", (stored) => {
    expect(parseLocalState(stored as string | null)).toEqual(EMPTY_LOCAL_STATE);
  });

  it("drops malformed parts instead of trusting them", () => {
    const s = parseLocalState(JSON.stringify({ v: 1, baseHash: 3, pendingPush: { pushId: 1 }, conflict: { serverRevision: "4" }, released: {} }));
    expect(s).toEqual(EMPTY_LOCAL_STATE);
  });

  it("never hands out the frozen empty object", () => {
    const s = parseLocalState(null);
    s.baseHash = "x";
    expect(EMPTY_LOCAL_STATE.baseHash).toBeNull();
  });
});

describe("payloadHash (dirty detection)", () => {
  it("ignores exportedAt at every depth (an event payload carries one per tournament)", () => {
    const ev = (t: string) => ({ event: { id: "e" }, tournaments: [{ exportedAt: t, tournament: { id: "t" } }] });
    expect(payloadHash(ev("t1"))).toBe(payloadHash(ev("t2")));
  });

  it("ignores key order and exportedAt", () => {
    expect(payloadHash({ a: 1, b: [1, 2], exportedAt: "t1" })).toBe(payloadHash({ b: [1, 2], a: 1, exportedAt: "t2" }));
  });

  it("changes with any value or nested child row; row order (rows with ids) is not data", () => {
    const base = { tournament: { id: "t", name: "A" }, players: [{ id: "p1", rating: 1500 }, { id: "p2", rating: 1600 }] };
    const h = payloadHash(base);
    expect(payloadHash({ ...base, tournament: { id: "t", name: "B" } })).not.toBe(h);
    expect(payloadHash({ ...base, players: [base.players[1], base.players[0]] })).toBe(h);
    // an array that is not a list of rows keeps its order
    expect(payloadHash({ ...base, tiebreaks: ["BH", "SB"] })).not.toBe(payloadHash({ ...base, tiebreaks: ["SB", "BH"] }));
    expect(payloadHash({ ...base, players: [{ id: "p1", rating: 1501 }, base.players[1]] })).not.toBe(h);
  });

  it("canonicalJson: undefined keys dropped, dates as ISO, null kept", () => {
    expect(canonicalJson({ b: undefined, a: null, d: new Date("2026-01-02T00:00:00Z") })).toBe('{"a":null,"d":"2026-01-02T00:00:00.000Z"}');
  });
});

describe("localSyncStatus", () => {
  const row = (s: Partial<LocalSyncState>, remoteId: string | null = "t1") => ({ remoteId, remoteRevision: 3, state: state(s) });

  it.each<[string, Partial<LocalSyncState>, string | null, string | null, LocalSyncStatus]>([
    ["no remote id", {}, null, "h", "local-only"],
    ["released wins over everything", { released: { at: "a", reason: "" }, checkedInAt: "c", pendingPush: { pushId: "p", hash: "h", checkin: false, startedAt: "" } }, "t1", "x", "released-by-server"],
    ["checked in", { checkedInAt: "c", baseHash: "h" }, "t1", "x", "checked-in"],
    ["conflict", { conflict: { serverRevision: 5, at: "" } }, "t1", "x", "conflict"],
    ["pending push", { pendingPush: { pushId: "p", hash: "h", checkin: false, startedAt: "" }, baseHash: "h" }, "t1", "h", "pushing"],
    ["changed since the base", { baseHash: "h" }, "t1", "h2", "checked-out-dirty"],
    ["unchanged", { baseHash: "h" }, "t1", "h", "checked-out-clean"],
    ["hash not computed", { baseHash: "h" }, "t1", null, "checked-out-clean"],
    ["never pushed, base unknown (adopted)", { baseHash: null }, "t1", "h", "checked-out-dirty"],
  ])("%s", (_name, s, remoteId, hash, expected) => {
    expect(localSyncStatus(row(s, remoteId), hash)).toBe(expected);
  });
});

describe("allowedActions", () => {
  const on = { connected: true, demo: false };
  it.each<[LocalSyncStatus, string[]]>([
    ["local-only", ["upload"]],
    ["checked-out-clean", ["push", "checkin"]],
    ["checked-out-dirty", ["push", "checkin"]],
    ["pushing", ["retryPush"]],
    ["conflict", ["fetchStatus", "uploadAsNew"]],
    ["released-by-server", ["uploadAsNew", "forget"]],
    ["checked-in", ["forget"]],
  ])("%s → %j", (status, actions) => {
    expect(allowedActions(status, on)).toEqual(actions);
  });

  it("offers no network action without a connection; forget stays", () => {
    expect(allowedActions("checked-out-dirty", { connected: false, demo: false })).toEqual([]);
    expect(allowedActions("released-by-server", { connected: false, demo: false })).toEqual(["forget"]);
  });

  it("demo data and a tournament synced with its event have no actions of their own", () => {
    for (const s of ["local-only", "checked-out-dirty", "released-by-server"] as const) {
      expect(allowedActions(s, { connected: true, demo: true })).toEqual([]);
      expect(allowedActions(s, { connected: true, demo: false, viaEvent: true })).toEqual([]);
    }
  });
});

describe("remoteRowState", () => {
  const me = { userId: "u1", device: "laptop" };
  it("available / held here / missing here / held elsewhere", () => {
    expect(remoteRowState({ checkedOut: false, holderId: null, device: null }, me, false)).toBe("available");
    expect(remoteRowState({ checkedOut: true, holderId: "u1", device: "laptop" }, me, true)).toBe("held-here");
    expect(remoteRowState({ checkedOut: true, holderId: "u1", device: "laptop" }, me, false)).toBe("held-here-missing");
    expect(remoteRowState({ checkedOut: true, holderId: "u1", device: "other" }, me, false)).toBe("held-by-other");
    expect(remoteRowState({ checkedOut: true, holderId: "u2", device: "laptop" }, me, true)).toBe("held-by-other");
  });
});

describe("backgroundPushDue", () => {
  const t = (p: Partial<{ now: number; lastAttemptAt: number | null; failures: number; running: boolean }>) => ({ now: 1_000_000, lastAttemptAt: null, failures: 0, running: false, ...p });
  it("only dirty or pending, never while running", () => {
    expect(backgroundPushDue("checked-out-dirty", t({}))).toBe(true);
    expect(backgroundPushDue("pushing", t({}))).toBe(true);
    for (const s of ["checked-out-clean", "local-only", "conflict", "released-by-server", "checked-in"] as const) expect(backgroundPushDue(s, t({}))).toBe(false);
    expect(backgroundPushDue("checked-out-dirty", t({ running: true }))).toBe(false);
  });

  it("waits the interval, doubles per failure, caps", () => {
    const now = 10_000_000;
    expect(backgroundPushDue("checked-out-dirty", t({ now, lastAttemptAt: now - BACKGROUND_PUSH_INTERVAL_MS + 1 }))).toBe(false);
    expect(backgroundPushDue("checked-out-dirty", t({ now, lastAttemptAt: now - BACKGROUND_PUSH_INTERVAL_MS }))).toBe(true);
    expect(backgroundPushDue("checked-out-dirty", t({ now, lastAttemptAt: now - 2 * BACKGROUND_PUSH_INTERVAL_MS + 1, failures: 1 }))).toBe(false);
    expect(backgroundPushDue("checked-out-dirty", t({ now, lastAttemptAt: now - 2 * BACKGROUND_PUSH_INTERVAL_MS, failures: 1 }))).toBe(true);
    expect(backgroundPushDue("checked-out-dirty", t({ now, lastAttemptAt: now - BACKGROUND_PUSH_MAX_BACKOFF_MS, failures: 30 }))).toBe(true);
  });
});

describe("stateAfterRefusal", () => {
  const now = new Date("2026-03-01T10:00:00.000Z");
  const pending = state({ baseHash: "h", pendingPush: { pushId: "p", hash: "h2", checkin: false, startedAt: "" } });

  it("CHECKOUT_RELEASED → released (local-only), pending dropped", () => {
    const s = stateAfterRefusal(pending, { code: "CHECKOUT_RELEASED", message: "m", releasedAt: "2026-02-28T00:00:00.000Z", reason: "lost laptop" }, now);
    expect(s.released).toEqual({ at: "2026-02-28T00:00:00.000Z", reason: "lost laptop" });
    expect(s.pendingPush).toBeNull();
    expect(localSyncStatus({ remoteId: "t", remoteRevision: 1, state: s }, null)).toBe("released-by-server");
  });

  it("SYNC_REVISION_MISMATCH → conflict", () => {
    const s = stateAfterRefusal(pending, { code: "SYNC_REVISION_MISMATCH", message: "m", syncRevision: 9 }, now);
    expect(s.conflict).toEqual({ serverRevision: 9, at: now.toISOString() });
    expect(localSyncStatus({ remoteId: "t", remoteRevision: 1, state: s }, null)).toBe("conflict");
  });

  it("any other refusal → lastError only, the base unchanged", () => {
    const s = stateAfterRefusal(pending, { code: "OFFLINE_APP_OUTDATED", message: "m" }, now);
    expect(s).toEqual({ ...pending, pendingPush: null, lastError: { code: "OFFLINE_APP_OUTDATED", message: "m", at: now.toISOString() } });
  });
});
