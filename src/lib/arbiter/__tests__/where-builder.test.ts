import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/db", () => ({
  db: {
    // No further stages, no groups (src/lib/follow-up, swiss-groups).
    tournamentFollowUp: { findUnique: async () => null, findFirst: async () => null, findMany: async () => [], count: async () => 0 },
    stageGroup: { findMany: async () => [], count: async () => 0 },
    arbiterAlias: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
    },
  },
}));

import { getArbiterTournamentWhere } from "@/lib/arbiter/aggregate";
import { db } from "@/lib/db";

beforeEach(() => {
  vi.mocked(db.arbiterAlias.findMany).mockReset();
  vi.mocked(db.arbiterAlias.findUnique).mockReset();
});

describe("getArbiterTournamentWhere — canonical scope", () => {
  test("returns just createdById when user has no claimed aliases", async () => {
    vi.mocked(db.arbiterAlias.findMany).mockResolvedValueOnce([]);
    const where = await getArbiterTournamentWhere({
      kind: "canonical",
      userId: "u1",
    });
    expect(where).toEqual({ createdById: "u1", isTestCopy: false, followUpOf: { is: null } });
  });

  test("returns OR(createdById, chiefArbiter IN aliasRawNames) with claimed aliases", async () => {
    vi.mocked(db.arbiterAlias.findMany).mockResolvedValueOnce([
      {
        normalizedName: "muller-martin",
        rawNames: ["Müller, Martin", "MULLER, MARTIN"],
      },
      { normalizedName: "smith-john", rawNames: ["Smith, John"] },
    ] as never);
    const where = await getArbiterTournamentWhere({
      kind: "canonical",
      userId: "u1",
    });
    expect(where).toEqual({
      OR: [
        { createdById: "u1" },
        {
          chiefArbiter: {
            in: ["Müller, Martin", "MULLER, MARTIN", "Smith, John"],
          },
        },
      ],
      isTestCopy: false,
      followUpOf: { is: null },
    });
  });
});

describe("getArbiterTournamentWhere — stub scope", () => {
  test("returns chiefArbiter IN rawNames for an unclaimed alias", async () => {
    vi.mocked(db.arbiterAlias.findUnique).mockResolvedValueOnce({
      rawNames: ["Hans Richter", "HANS RICHTER"],
      userId: null,
    } as never);
    const where = await getArbiterTournamentWhere({
      kind: "stub",
      aliasId: "a1",
    });
    expect(where).toEqual({
      chiefArbiter: { in: ["Hans Richter", "HANS RICHTER"] },
      isTestCopy: false,
      followUpOf: { is: null },
    });
  });

  test("returns no-match when alias is missing", async () => {
    vi.mocked(db.arbiterAlias.findUnique).mockResolvedValueOnce(null);
    const where = await getArbiterTournamentWhere({
      kind: "stub",
      aliasId: "missing",
    });
    expect(where).toEqual({ id: "__never_match__" });
  });

  test("returns no-match when alias has been claimed (must use canonical)", async () => {
    vi.mocked(db.arbiterAlias.findUnique).mockResolvedValueOnce({
      rawNames: ["Hans Richter"],
      userId: "some-user",
    } as never);
    const where = await getArbiterTournamentWhere({
      kind: "stub",
      aliasId: "a1",
    });
    expect(where).toEqual({ id: "__never_match__" });
  });
});

// Test copies (docs/plans/arbiter-flexibility.md, Phase 6): the arbiter's
// public page, stats, feeds and calendar never count or list a rehearsal copy
// — the arbiter created it, so `createdById` alone would include it.
describe("getArbiterTournamentWhere — test copies", () => {
  test("canonical scope without aliases skips test copies", async () => {
    vi.mocked(db.arbiterAlias.findMany).mockResolvedValueOnce([]);
    const where = await getArbiterTournamentWhere({ kind: "canonical", userId: "u1" });
    expect(where).toMatchObject({ isTestCopy: false });
  });

  test("canonical scope with aliases skips test copies", async () => {
    vi.mocked(db.arbiterAlias.findMany).mockResolvedValueOnce([
      { rawNames: ["Anna Arbiter"], normalizedName: "anna-arbiter" },
    ] as never);
    const where = await getArbiterTournamentWhere({ kind: "canonical", userId: "u1" });
    expect(where).toMatchObject({ isTestCopy: false });
  });

  test("stub scope skips test copies", async () => {
    vi.mocked(db.arbiterAlias.findUnique).mockResolvedValueOnce({
      rawNames: ["Anna Arbiter"],
      userId: null,
    } as never);
    const where = await getArbiterTournamentWhere({ kind: "stub", aliasId: "a1" });
    expect(where).toMatchObject({ isTestCopy: false });
  });
});
