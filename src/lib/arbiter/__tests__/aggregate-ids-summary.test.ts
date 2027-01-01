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
    tournament: {
      findMany: vi.fn(),
    },
  },
}));

import {
  getArbiterTournamentIds,
  getArbiterAliasSummary,
} from "@/lib/arbiter/aggregate";
import { db } from "@/lib/db";

beforeEach(() => {
  vi.mocked(db.arbiterAlias.findMany).mockReset();
  vi.mocked(db.arbiterAlias.findUnique).mockReset();
  vi.mocked(db.tournament.findMany).mockReset();
});

describe("getArbiterTournamentIds", () => {
  test("passes the scope WHERE through and dedupes ids", async () => {
    vi.mocked(db.arbiterAlias.findMany).mockResolvedValueOnce([]);
    vi.mocked(db.tournament.findMany).mockResolvedValueOnce([
      { id: "t1" },
      { id: "t2" },
      { id: "t1" }, // defensive: dedup must collapse repeats
    ] as never);

    const ids = await getArbiterTournamentIds({ kind: "canonical", userId: "u1" });

    expect(ids).toEqual(["t1", "t2"]);
    expect(db.tournament.findMany).toHaveBeenCalledWith({
      where: { createdById: "u1", isTestCopy: false, followUpOf: { is: null } },
      select: { id: true },
    });
  });

  test("stub scope for a claimed alias queries the never-match clause and returns []", async () => {
    vi.mocked(db.arbiterAlias.findUnique).mockResolvedValueOnce({
      rawNames: ["Hans Richter"],
      userId: "someone",
    } as never);
    vi.mocked(db.tournament.findMany).mockResolvedValueOnce([] as never);

    const ids = await getArbiterTournamentIds({ kind: "stub", aliasId: "a1" });

    expect(ids).toEqual([]);
    expect(db.tournament.findMany).toHaveBeenCalledWith({
      where: { id: "__never_match__" },
      select: { id: true },
    });
  });
});

describe("getArbiterAliasSummary", () => {
  test("returns empty summary for a user with no claimed aliases", async () => {
    vi.mocked(db.arbiterAlias.findMany).mockResolvedValueOnce([] as never);
    expect(await getArbiterAliasSummary("u1")).toEqual({
      normalisedNames: [],
      rawNames: [],
      count: 0,
    });
  });

  test("flattens rawNames across aliases and counts alias rows (not raw forms)", async () => {
    vi.mocked(db.arbiterAlias.findMany).mockResolvedValueOnce([
      {
        normalizedName: "muller-martin",
        rawNames: ["Müller, Martin", "MULLER, MARTIN"],
      },
      { normalizedName: "smith-john", rawNames: ["Smith, John"] },
    ] as never);

    const summary = await getArbiterAliasSummary("u1");

    expect(summary).toEqual({
      normalisedNames: ["muller-martin", "smith-john"],
      rawNames: ["Müller, Martin", "MULLER, MARTIN", "Smith, John"],
      count: 2,
    });
    // Panel ordering contract: aliases are fetched sorted by normalizedName.
    expect(db.arbiterAlias.findMany).toHaveBeenCalledWith({
      where: { userId: "u1" },
      select: { normalizedName: true, rawNames: true },
      orderBy: { normalizedName: "asc" },
    });
  });
});
