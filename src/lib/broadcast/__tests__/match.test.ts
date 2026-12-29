import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CHESS960_SP_MISMATCH, matchGames, namesMatch } from "../match";
import { parseMultiGamePgn } from "../parse";
import type { CandidatePairing, ParsedGame } from "../types";

function makeGame(partial: Partial<ParsedGame>): ParsedGame {
  return {
    tags: {},
    venueBoard: null,
    whiteName: null,
    blackName: null,
    resultTag: null,
    sanMoves: ["e4"],
    moveCount: 1,
    startFen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
    currentFen: "rnbqkbnr/pppppppp/8/4P3/8/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1",
    chess960Sp: 518,
    whiteClockSec: null,
    blackClockSec: null,
    pgn: "1. e4 *",
    error: null,
    ...partial,
  };
}

function candidate(partial: Partial<CandidatePairing> & { id: string }): CandidatePairing {
  return { boardNumber: 1, whiteName: "White, Default", blackName: "Black, Default", ...partial };
}

describe("matchGames", () => {
  const pairings: CandidatePairing[] = [
    candidate({ id: "p1", boardNumber: 1, whiteName: "Anderson, Paul", blackName: "Bergmann, Klara" }),
    candidate({ id: "p2", boardNumber: 2, whiteName: "Costa, Maria", blackName: "Dimitrov, Ivan" }),
    candidate({ id: "p3", boardNumber: 3, whiteName: "Eriksen, Lars", blackName: "Fischer, Anna" }),
  ];

  it("matches by venue board number", () => {
    const [r] = matchGames([makeGame({ venueBoard: 2 })], pairings);
    expect(r.status).toBe("MATCHED");
    expect(r.pairingId).toBe("p2");
    expect(r.via).toBe("board");
  });

  it("applies the mapping offset", () => {
    const [r] = matchGames([makeGame({ venueBoard: 12 })], pairings, { offset: -10 });
    expect(r.pairingId).toBe("p2");
    expect(r.via).toBe("board");
  });

  it("manual mapping wins over board and names", () => {
    const game = makeGame({
      venueBoard: 1,
      whiteName: "Costa, Maria",
      blackName: "Dimitrov, Ivan",
    });
    const [r] = matchGames([game], pairings, { manual: { "1": "p3" } });
    expect(r.pairingId).toBe("p3");
    expect(r.via).toBe("manual");
  });

  it("manual mapping to an unknown id is UNMATCHED, not guessed", () => {
    const [r] = matchGames([makeGame({ venueBoard: 1 })], pairings, { manual: { "1": "gone" } });
    expect(r.status).toBe("UNMATCHED");
    expect(r.reason).toBe("no-candidate");
  });

  it("board match with both names disagreeing becomes board-name-conflict", () => {
    const game = makeGame({
      venueBoard: 1,
      whiteName: "Costa, Maria",
      blackName: "Dimitrov, Ivan",
    });
    // Names point at p2, board at p1 → names win via fallback? No: explicit
    // conflict is surfaced, the arbiter decides.
    const [r] = matchGames([game], [pairings[0]]);
    expect(r.status).toBe("UNMATCHED");
    expect(r.reason).toBe("board-name-conflict");
  });

  it("falls back to name matching without a Board tag", () => {
    const game = makeGame({ whiteName: "Eriksen, Lars", blackName: "Fischer, Anna" });
    const [r] = matchGames([game], pairings);
    expect(r.pairingId).toBe("p3");
    expect(r.via).toBe("names");
  });

  it("matches the crafted name-variant games (diacritics, Last/First, initials)", () => {
    const games = parseMultiGamePgn(
      readFileSync(join(__dirname, "fixtures/crafted/name-variants.pgn"), "utf-8"),
    );
    const variantPairings: CandidatePairing[] = [
      candidate({ id: "v1", boardNumber: 1, whiteName: "Jörg Müller", blackName: "José García López" }),
      candidate({ id: "v2", boardNumber: 2, whiteName: "Magnus Carlsen", blackName: "Thi Ha Nguyen" }),
      candidate({ id: "v3", boardNumber: 3, whiteName: "Sean O'Brien", blackName: "Pieter van der Berg" }),
    ];
    const results = matchGames(games, variantPairings);
    expect(results.map((r) => r.pairingId)).toEqual(["v1", "v2", "v3"]);
    expect(results.every((r) => r.via === "names")).toBe(true);
  });

  it("ambiguous names stay UNMATCHED", () => {
    const twins: CandidatePairing[] = [
      candidate({ id: "t1", boardNumber: 1, whiteName: "Smith, John", blackName: "Doe, Jane" }),
      candidate({ id: "t2", boardNumber: 2, whiteName: "Smith, John", blackName: "Doe, Jane" }),
    ];
    const game = makeGame({ whiteName: "John Smith", blackName: "Jane Doe" });
    const [r] = matchGames([game], twins);
    expect(r.status).toBe("UNMATCHED");
    expect(r.reason).toBe("ambiguous-names");
  });

  it("reports reversed colors instead of matching", () => {
    const game = makeGame({ whiteName: "Bergmann, Klara", blackName: "Anderson, Paul" });
    const [r] = matchGames([game], [pairings[0]]);
    expect(r.status).toBe("UNMATCHED");
    expect(r.reason).toBe("colors-reversed");
  });

  it("duplicate venue boards fall back to names per game", () => {
    const games = parseMultiGamePgn(
      readFileSync(join(__dirname, "fixtures/crafted/duplicate-boards.pgn"), "utf-8"),
    );
    expect(games.every((g) => g.venueBoard === 1)).toBe(true);
    const results = matchGames(games, pairings);
    expect(results.map((r) => [r.pairingId, r.via])).toEqual([
      ["p1", "names"],
      ["p2", "names"],
    ]);
  });

  it("duplicate venue boards without usable names stay UNMATCHED", () => {
    const games = [makeGame({ venueBoard: 1 }), makeGame({ venueBoard: 1 })];
    const results = matchGames(games, pairings);
    expect(results.every((r) => r.reason === "duplicate-venue-board")).toBe(true);
  });

  it("a pairing is claimed at most once per batch", () => {
    const games = [
      makeGame({ venueBoard: 1 }),
      makeGame({ whiteName: "Anderson, Paul", blackName: "Bergmann, Klara" }),
    ];
    const results = matchGames(games, pairings);
    expect(results[0].pairingId).toBe("p1");
    expect(results[1].status).toBe("UNMATCHED");
    expect(results[1].reason).toBe("pairing-already-matched");
  });

  it("a game with neither board nor names is no-board-or-names", () => {
    const [r] = matchGames([makeGame({})], pairings);
    expect(r.status).toBe("UNMATCHED");
    expect(r.reason).toBe("no-board-or-names");
  });

  it("never matches a bye candidate", () => {
    const bye: CandidatePairing[] = [
      candidate({ id: "b1", boardNumber: 1, whiteName: "Anderson, Paul", blackName: null }),
    ];
    const [r] = matchGames([makeGame({ venueBoard: 1, whiteName: "Anderson, Paul", blackName: "Ghost" })], bye);
    expect(r.status).toBe("UNMATCHED");
  });

  it("flags a Chess960 SP mismatch as a warning on the match", () => {
    const c960 = [
      candidate({ id: "c1", boardNumber: 1, whiteName: "Eriksen, Lars", blackName: "Fischer, Anna", chess960Sp: 100 }),
    ];
    // Standard-start PGN (SP 518) against an expected SP 100 pairing.
    const [r] = matchGames([makeGame({ venueBoard: 1, whiteName: "Eriksen, Lars", blackName: "Fischer, Anna" })], c960);
    expect(r.status).toBe("MATCHED");
    expect(r.warnings).toContain(CHESS960_SP_MISMATCH);
  });

  it("no warning when the SP matches", () => {
    const c960 = [candidate({ id: "c1", boardNumber: 1, chess960Sp: 192 })];
    const [r] = matchGames([makeGame({ venueBoard: 1, chess960Sp: 192 })], c960);
    expect(r.status).toBe("MATCHED");
    expect(r.warnings).toEqual([]);
  });
});

describe("namesMatch", () => {
  it.each([
    ["Carlsen, Magnus", "Magnus Carlsen"],
    ["Carlsen, M.", "Magnus Carlsen"],
    ["MÜLLER, Jörg", "Jörg Müller"],
    ["Nguyen, T. H.", "Thi Ha Nguyen"],
    ["van der Berg, Pieter", "Pieter van der Berg"],
    ["O'Brien, Sean", "O’Brien, Sean"],
  ])("%s ↔ %s match", (a, b) => {
    expect(namesMatch(a, b)).toBe(true);
  });

  it.each([
    ["Carlsen, Magnus", "Caruana, Fabiano"],
    ["Smith, John", "Smith, Jane"],
    ["M. C.", "Magnus Carlsen"], // initials only — no full token agrees
    ["", "Magnus Carlsen"],
  ])("%s ↔ %s do not match", (a, b) => {
    expect(namesMatch(a, b)).toBe(false);
  });
});
