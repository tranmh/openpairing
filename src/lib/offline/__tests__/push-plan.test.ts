import { describe, expect, test } from "vitest";
import {
  EMPTY_SYNC_STATE,
  storePushAnswer,
  checkoutRefusal,
  fideModePushRefusal,
  parseSyncState,
  planPush,
  serializeSyncState,
  splitRegistrations,
  syncBackupsToPrune,
  versionRefusal,
  type PushRequest,
  type SyncRow,
  type SyncState,
} from "../push-plan";

const SERVER = { backupVersion: "1.1", migrationHead: "20261217010023_offline_sync" };
const since = new Date("2026-12-17T08:00:00Z");
const answer = { syncRevision: 3, registrationIds: ["r1"], teamRegistrationIds: [], checkedIn: false };

const row = (patch: Partial<SyncRow> = {}): SyncRow => ({
  checkedOutAt: since,
  checkedOutById: "u1",
  checkedOutDevice: "laptop",
  syncRevision: 2,
  syncState: EMPTY_SYNC_STATE,
  ...patch,
});
const req = (patch: Partial<PushRequest> = {}): PushRequest => ({
  userId: "u1",
  pushId: "push-0001",
  baseRevision: 2,
  client: SERVER,
  ...patch,
});

describe("planPush — the revision / pushId state machine", () => {
  test("the holder with the current revision and the server's versions applies", () => {
    expect(planPush(row(), req(), SERVER)).toEqual({ kind: "apply" });
  });

  test("the same pushId of the same user answers the stored answer (replay), whatever else changed", () => {
    const state: SyncState = { ...EMPTY_SYNC_STATE, lastPush: { pushId: "push-0001", userId: "u1", answer } };
    // After the commit the revision moved on and the checkout may be gone (check-in).
    for (const r of [row({ syncState: state, syncRevision: 3 }), row({ syncState: state, checkedOutAt: null, checkedOutById: null })]) {
      expect(planPush(r, req(), SERVER)).toEqual({ kind: "replay", answer });
    }
    // Another user with that id does not get it.
    expect(planPush(row({ syncState: state, syncRevision: 3 }), req({ userId: "u2" }), SERVER).kind).toBe("refuse");
    // A new pushId with the old base revision is a stale push.
    expect(planPush(row({ syncState: state, syncRevision: 3 }), req({ pushId: "push-0002" }), SERVER)).toMatchObject({
      kind: "refuse",
      refusal: { code: "SYNC_REVISION_MISMATCH", status: 409, extra: { syncRevision: 3 } },
    });
  });

  test("version skew refuses before anything else is decided", () => {
    const older = { ...SERVER, migrationHead: "20260101000000_x" };
    const newer = { ...SERVER, migrationHead: "20270101000000_x" };
    expect(planPush(row(), req({ client: older }), SERVER)).toMatchObject({ refusal: { code: "OFFLINE_APP_OUTDATED" } });
    expect(planPush(row(), req({ client: newer }), SERVER)).toMatchObject({ refusal: { code: "SERVER_OUTDATED" } });
    expect(planPush(row({ checkedOutAt: null }), req({ client: newer }), SERVER)).toMatchObject({ refusal: { code: "SERVER_OUTDATED" } });
  });

  test("not checked out: CHECKOUT_RELEASED after a break-glass (with when and why), else NOT_CHECKED_OUT", () => {
    const released = { ...EMPTY_SYNC_STATE, release: { byId: "admin", at: "2026-12-17T10:00:00.000Z", reason: "lost laptop" } };
    expect(planPush(row({ checkedOutAt: null, checkedOutById: null, syncState: released }), req(), SERVER)).toEqual({
      kind: "refuse",
      refusal: {
        code: "CHECKOUT_RELEASED",
        status: 409,
        params: { at: "2026-12-17T10:00:00.000Z" },
        extra: { releasedAt: "2026-12-17T10:00:00.000Z", reason: "lost laptop" },
      },
    });
    expect(planPush(row({ checkedOutAt: null, checkedOutById: null }), req(), SERVER)).toMatchObject({
      refusal: { code: "NOT_CHECKED_OUT", status: 409 },
    });
  });

  test("only the holder pushes (403 for anyone else, an admin included)", () => {
    expect(planPush(row(), req({ userId: "admin" }), SERVER)).toMatchObject({ refusal: { code: "CHECKOUT_HELD_BY_OTHER", status: 403 } });
  });

  test("a stale base revision refuses with the server's revision", () => {
    expect(planPush(row({ syncRevision: 5 }), req({ baseRevision: 4 }), SERVER)).toMatchObject({
      refusal: { code: "SYNC_REVISION_MISMATCH", params: { serverRevision: 5, baseRevision: 4 }, extra: { syncRevision: 5 } },
    });
  });
});

describe("versionRefusal", () => {
  test("equal versions pass; the backup version decides first, numerically", () => {
    expect(versionRefusal(SERVER, SERVER)).toBeNull();
    expect(versionRefusal({ ...SERVER, backupVersion: "1.10" }, SERVER)).toMatchObject({ code: "SERVER_OUTDATED" });
    expect(versionRefusal({ ...SERVER, backupVersion: "1.0", migrationHead: "z" }, SERVER)).toMatchObject({ code: "OFFLINE_APP_OUTDATED" });
  });
  test("names both versions", () => {
    expect(versionRefusal({ ...SERVER, migrationHead: "a" }, SERVER)?.params).toEqual({
      clientVersion: "1.1 / a",
      serverVersion: `1.1 / ${SERVER.migrationHead}`,
    });
  });
});

describe("fideModePushRefusal — a revocation is final", () => {
  test.each([
    ["NONE", "NONE", true],
    ["NONE", "ACTIVE", true],
    ["ACTIVE", "REVOKED", true],
    ["ACTIVE", "ACTIVE", true],
    ["REVOKED", "REVOKED", true],
    ["ACTIVE", "NONE", false],
    ["REVOKED", "ACTIVE", false],
    ["REVOKED", "NONE", false],
    ["NONE", "REVOKED", false],
  ])("%s → %s allowed: %s", (server, pushed, ok) => {
    expect(fideModePushRefusal(server, pushed) === null).toBe(ok);
  });
  test("a payload without the column changes nothing", () => {
    expect(fideModePushRefusal("REVOKED", undefined)).toBeNull();
  });
});

describe("checkoutRefusal", () => {
  test("already checked out: names who, the device and since when", () => {
    expect(checkoutRefusal({ checkedOutAt: since, checkedOutDevice: "Venue PC" }, "Anna", 0)).toEqual({
      code: "ALREADY_CHECKED_OUT",
      status: 409,
      params: { holder: "Anna", device: "Venue PC", since: since.toISOString() },
    });
  });
  test("running online games refuse", () => {
    expect(checkoutRefusal({ checkedOutAt: null, checkedOutDevice: null }, null, 2)).toMatchObject({
      code: "CHECKOUT_ONLINE_GAMES_RUNNING",
      params: { count: 2 },
    });
    expect(checkoutRefusal({ checkedOutAt: null, checkedOutDevice: null }, null, 0)).toBeNull();
  });
});

describe("syncBackupsToPrune — the first of the checkout and the latest N stay", () => {
  const at = (h: number) => new Date(Date.UTC(2026, 11, 17, h));
  const backups = Array.from({ length: 10 }, (_, i) => ({ id: `b${i}`, createdAt: at(i) }));
  test("checkout at hour 2: b2 (its first) and the latest five stay", () => {
    expect(syncBackupsToPrune(backups, at(2), 5)).toEqual(["b0", "b1", "b3", "b4"]);
  });
  test("no checkout (after a check-in, nothing passed): the latest five", () => {
    expect(syncBackupsToPrune(backups, null, 5)).toEqual(["b0", "b1", "b2", "b3", "b4"]);
  });
  test("fewer than the bound: nothing", () => {
    expect(syncBackupsToPrune(backups.slice(0, 3), at(0), 5)).toEqual([]);
  });
  test("order of the input does not matter", () => {
    expect(syncBackupsToPrune([...backups].reverse(), at(2), 5)).toEqual(["b0", "b1", "b3", "b4"]);
  });
});

describe("splitRegistrations", () => {
  test("in the payload or sent before → rewritten / deleted; never sent → kept and handed down", () => {
    expect(splitRegistrations(["a", "b", "c", "d"], new Set(["a"]), new Set(["a", "b"]))).toEqual({
      remove: ["a", "b"],
      keepNew: ["c", "d"],
    });
  });
  test("an online registration approved offline (its id in the payload) is not duplicated", () => {
    // Sent down at checkout, approved into a Player offline, pushed with the same id.
    expect(splitRegistrations(["r1"], new Set(["r1"]), new Set(["r1"]))).toEqual({ remove: ["r1"], keepNew: [] });
  });
});

describe("sync state (de)serialisation", () => {
  test("the stored answer keeps ids only: no personal data of a registration lands on the tournament row", () => {
    const stored = storePushAnswer({
      syncRevision: 4,
      registrations: [{ id: "r1", email: "anna@example.invalid", playerData: { name: "Anna" } }],
      teamRegistrations: [{ id: "t1", contactEmail: "c@example.invalid" }],
      checkedIn: true,
    });
    expect(stored).toEqual({ syncRevision: 4, registrationIds: ["r1"], teamRegistrationIds: ["t1"], checkedIn: true });
    expect(serializeSyncState({ ...EMPTY_SYNC_STATE, lastPush: { pushId: "p", userId: "u", answer: stored } })).not.toMatch(/example\.invalid|Anna/);
  });

  test("round trip and tolerant parse", () => {
    const state: SyncState = { lastPush: { pushId: "p", userId: "u", answer }, registrationIds: ["r"], teamRegistrationIds: [], release: null };
    expect(parseSyncState(serializeSyncState(state))).toEqual(state);
    expect(parseSyncState(null)).toEqual(EMPTY_SYNC_STATE);
    expect(parseSyncState("not json")).toEqual(EMPTY_SYNC_STATE);
  });
});
