import { describe, it, expect, vi, afterEach } from "vitest";
import {
  fetchAvailablePlayersData,
  filterAvailablePlayers,
  buildAddedPairing,
  type PlayerInfo,
} from "../use-add-player-search";

// The three plain/pure functions extracted from useAddPlayerSearch (fetch,
// search-filter, and new-row builder). The hook itself just wires these into
// useState exactly as pairings-view.tsx's original handlers did — no
// independent logic there to test without a React render context (this repo
// has no @testing-library/react renderHook).

function player(id: string, name: string): PlayerInfo {
  return { id, name, ratingNational: 1500, ratingInternational: 1400, startingRank: 1 };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("fetchAvailablePlayersData", () => {
  it("keeps only active players and drops fields the pool doesn't need", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => [
        { id: "p1", name: "Alice", active: true, ratingNational: 1600, ratingInternational: 1550, startingRank: 1, extra: "drop-me" },
        { id: "p2", name: "Bob", active: false, ratingNational: 1400, ratingInternational: 1350, startingRank: 2 },
      ],
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await fetchAvailablePlayersData("t1");

    expect(fetchMock).toHaveBeenCalledWith("/api/tournaments/t1/players");
    expect(result).toEqual([
      { id: "p1", name: "Alice", ratingNational: 1600, ratingInternational: 1550, startingRank: 1 },
    ]);
  });

  it("returns null on a non-2xx response", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false }));
    expect(await fetchAvailablePlayersData("t1")).toBeNull();
  });
});

describe("filterAvailablePlayers", () => {
  const pool = [player("a", "Alice"), player("b", "Bob"), player("c", "Carol")];

  it("excludes players already seated as white or black in a local pairing", () => {
    const localPairings = [
      { whitePlayer: player("a", "Alice"), blackPlayer: player("b", "Bob") },
    ];
    const result = filterAvailablePlayers(pool, localPairings, "");
    expect(result.map((p) => p.id)).toEqual(["c"]);
  });

  it("with no query, returns every not-yet-paired player", () => {
    const result = filterAvailablePlayers(pool, [], "");
    expect(result.map((p) => p.id)).toEqual(["a", "b", "c"]);
  });

  it("matches by name case-insensitively", () => {
    const result = filterAvailablePlayers(pool, [], "cAr");
    expect(result.map((p) => p.id)).toEqual(["c"]);
  });

  it("byes (null blackPlayer) don't blow up the exclusion check", () => {
    const localPairings = [{ whitePlayer: player("a", "Alice"), blackPlayer: null }];
    const result = filterAvailablePlayers(pool, localPairings, "");
    expect(result.map((p) => p.id)).toEqual(["b", "c"]);
  });
});

describe("buildAddedPairing", () => {
  it("builds a BYE row seeded with the picked player as white", () => {
    const p = player("x", "Xena");
    const pairing = buildAddedPairing(p, 4, 1700000000000);
    expect(pairing).toEqual({
      id: "new-1700000000000-x",
      boardNumber: 4,
      result: "BYE",
      whitePlayer: p,
      blackPlayer: null,
    });
  });

  it("defaults `now` to the current instant when omitted", () => {
    const p = player("y", "Yara");
    const pairing = buildAddedPairing(p, 1);
    expect(pairing.id).toMatch(/^new-\d+-y$/);
  });
});
