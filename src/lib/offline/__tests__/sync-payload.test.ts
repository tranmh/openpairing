/**
 * The sync payload's validation (docs/plans/offline-single-binary.md,
 * Phase 3a, "Wire format"): as strict as a restore's backupSchema, plus row
 * ids, unique per model, the tournament's id and the sync section.
 */
import { describe, expect, test, vi } from "vitest";

vi.mock("@/lib/db", () => ({ db: {} }));

import { payloadIds, payloadRows, syncPayloadSchema } from "../sync-payload";

const id = (n: number) => `c${String(n).padStart(24, "0")}`;

function payload(patch: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    version: "1.1",
    exportedAt: "2026-12-17T08:00:00.000Z",
    tournament: {
      id: id(1),
      name: "Open",
      type: "SWISS",
      status: "IN_PROGRESS",
      timeControlType: "STANDARD",
      rounds: 5,
      ratedFide: false,
      ratedNational: false,
      pointsForBye: 1,
    },
    players: [
      { id: id(2), name: "A", startingRank: 1, ratingFide: 0, ratingNational: 0, active: true },
      { id: id(3), name: "B", startingRank: 2, ratingFide: 0, ratingNational: 0, active: true },
    ],
    rounds: [
      {
        id: id(4),
        roundNumber: 1,
        status: "PAIRED",
        pairings: [{ id: id(5), boardNumber: 1, whitePlayerRank: 1, blackPlayerRank: 2, result: "NOT_PLAYED" }],
      },
    ],
    teams: [{ id: id(6), name: "T", startingRank: 1, members: [{ id: id(7), playerRank: 1, boardNumber: 1 }] }],
    sync: { version: 1, tournament: { fideMode: "NONE", registrationOpen: false } },
    ...patch,
  };
}

describe("syncPayloadSchema", () => {
  test("accepts a payload with every row's id and keeps nested ids (a roster member's)", () => {
    const res = syncPayloadSchema.safeParse(payload());
    expect(res.success, JSON.stringify(res.error?.issues)).toBe(true);
    const value = res.data as unknown as { teams: { members: { id: string }[] }[] };
    expect(value.teams[0].members[0].id).toBe(id(7));
  });

  test("relays the restore's own issues (a backup the restore would refuse)", () => {
    const bad = payload();
    (bad.tournament as Record<string, unknown>).type = "NOPE";
    expect(syncPayloadSchema.safeParse(bad).success).toBe(false);
  });

  test("refuses a row without an id, a malformed id, an id twice", () => {
    const noId = payload();
    delete (noId.players as Record<string, unknown>[])[1].id;
    expect(syncPayloadSchema.safeParse(noId).success).toBe(false);
    const malformed = payload();
    (malformed.players as Record<string, unknown>[])[1].id = "../../etc";
    expect(syncPayloadSchema.safeParse(malformed).success).toBe(false);
    const twice = payload();
    (twice.players as Record<string, unknown>[])[1].id = id(2);
    expect(syncPayloadSchema.safeParse(twice).success).toBe(false);
  });

  test("refuses a payload without the tournament's id or without the sync section, and unknown sync columns", () => {
    const noTid = payload();
    delete (noTid.tournament as Record<string, unknown>).id;
    expect(syncPayloadSchema.safeParse(noTid).success).toBe(false);
    expect(syncPayloadSchema.safeParse(payload({ sync: undefined })).success).toBe(false);
    expect(syncPayloadSchema.safeParse(payload({ sync: { version: 1, tournament: { createdById: "x" } } })).success).toBe(false);
    expect(syncPayloadSchema.safeParse(payload({ sync: { version: 2, tournament: {} } })).success).toBe(false);
  });
});

describe("payloadRows / payloadIds", () => {
  test("walk every nested section", () => {
    const ids = payloadIds(payload());
    expect(ids.player).toEqual([id(2), id(3)]);
    expect(ids.round).toEqual([id(4)]);
    expect(ids.pairing).toEqual([id(5)]);
    expect(ids.team).toEqual([id(6)]);
    expect(ids.teamMember).toEqual([id(7)]);
    expect(payloadRows(payload())).toHaveLength(6);
  });
});
