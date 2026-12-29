import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * Default seed order of a stage-0 roster (Phase 5). Extracted from
 * `ensureImplicitStage` so the stage CRUD routes and the rounds route seed a
 * grouped stage in exactly the same order the Phase-1 backfill migration would
 * have used — assigned `startingRank` first and ascending, then the rating
 * fallback, then id as the deterministic tiebreak.
 */

vi.mock("@/lib/db", () => ({ db: {} }));

import { orderedFieldEntrantIds } from "@/lib/stages/roster";

function fakeTx(rows: { players?: unknown[]; teams?: unknown[] }) {
  return {
    player: { findMany: vi.fn().mockResolvedValue(rows.players ?? []) },
    team: { findMany: vi.fn().mockResolvedValue(rows.teams ?? []) },
  };
}

function player(
  id: string,
  startingRank: number,
  ratingNational = 0,
  ratingInternational = 0,
) {
  return { id, startingRank, ratingNational, ratingInternational };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("orderedFieldEntrantIds — individual field", () => {
  test("assigned starting ranks come first, ascending", async () => {
    const tx = fakeTx({
      players: [player("c", 3), player("a", 1), player("b", 2)],
    });
    expect(await orderedFieldEntrantIds(tx as never, "t1", false)).toEqual(["a", "b", "c"]);
  });

  test("unassigned starting ranks (0) sort after every assigned one", async () => {
    const tx = fakeTx({
      players: [player("x", 0, 2000), player("a", 5, 1000)],
    });
    expect(await orderedFieldEntrantIds(tx as never, "t1", false)).toEqual(["a", "x"]);
  });

  test("unassigned players fall back to rating DESC, then id", async () => {
    const tx = fakeTx({
      players: [
        player("low", 0, 1400),
        player("high", 0, 1900),
        player("mid-b", 0, 1600),
        player("mid-a", 0, 1600),
      ],
    });
    expect(await orderedFieldEntrantIds(tx as never, "t1", false)).toEqual([
      "high",
      "mid-a",
      "mid-b",
      "low",
    ]);
  });

  test("activeOnly filters withdrawn players at the query level", async () => {
    const tx = fakeTx({ players: [player("a", 1)] });
    await orderedFieldEntrantIds(tx as never, "t1", false, { activeOnly: true });
    expect(tx.player.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { tournamentId: "t1", active: true } }),
    );
  });

  test("without activeOnly the whole field is loaded (backfill parity)", async () => {
    const tx = fakeTx({ players: [player("a", 1)] });
    await orderedFieldEntrantIds(tx as never, "t1", false);
    expect(tx.player.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { tournamentId: "t1" } }),
    );
  });
});

describe("orderedFieldEntrantIds — team field", () => {
  test("assigned starting ranks first, then name, then id", async () => {
    const tx = fakeTx({
      teams: [
        { id: "z", startingRank: 0, name: "Zeta" },
        { id: "b", startingRank: 2, name: "B" },
        { id: "a", startingRank: 1, name: "A" },
        { id: "m", startingRank: 0, name: "Alpha" },
      ],
    });
    expect(await orderedFieldEntrantIds(tx as never, "t1", true)).toEqual([
      "a",
      "b",
      "m",
      "z",
    ]);
    expect(tx.player.findMany).not.toHaveBeenCalled();
  });
});
