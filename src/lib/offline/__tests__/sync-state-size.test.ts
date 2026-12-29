/**
 * Finding 51 (docs/plans/offline-single-binary.md): `Tournament.syncState`
 * lives in the hot Tournament row, so its size must stay bounded. It holds
 * ids only — the registrations the laptop has (never more than the
 * tournament's registrations: the payload's plus the ones made online since,
 * each push REPLACES the list), the last push's answer (ids of the
 * registrations handed down) and the release reason (≤ 500 characters, the
 * release route's schema). A long event's tournament with 1000 player and
 * 100 team registrations, all handed down in one answer, stays far below
 * 100 kB.
 */
import { describe, expect, test } from "vitest";
import { newRowId } from "@/lib/row-id";
import { parseSyncState, serializeSyncState, storePushAnswer, type SyncState } from "../push-plan";

const ids = (n: number) => Array.from({ length: n }, () => newRowId());

describe("syncState size", () => {
  test("1000 + 100 registrations, all in the last answer, and a 500-character reason: < 100 kB", () => {
    const regs = ids(1000);
    const teams = ids(100);
    const state: SyncState = {
      lastPush: {
        pushId: `p-${newRowId()}`,
        userId: newRowId(),
        answer: storePushAnswer({
          syncRevision: 42,
          registrations: regs.map((id) => ({ id, playerData: { name: "x".repeat(200), email: "a@b.c" } })),
          teamRegistrations: teams.map((id) => ({ id })),
          checkedIn: false,
        }),
      },
      registrationIds: regs,
      teamRegistrationIds: teams,
      release: { byId: newRowId(), at: new Date().toISOString(), reason: "r".repeat(500) },
    };
    const text = serializeSyncState(state);
    expect(text.length).toBeLessThan(100_000);
    // Ids only: no personal data of a registration is copied into the row.
    expect(text).not.toContain("a@b.c");
    expect(text).not.toContain("x".repeat(20));
    expect(parseSyncState(text)).toEqual(state);
  });
});
