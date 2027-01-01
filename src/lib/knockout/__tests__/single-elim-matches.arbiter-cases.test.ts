/**
 * Single-elimination match logic as the arbiter meets it: when is a match of
 * several games decided, who advances, how tied matches are broken (tiebreak
 * sub-rounds, Armageddon draw odds, the arbiter's pick), team matches, and the
 * seeding of the field. Expected values are worked out by hand from the
 * match rules (a lead larger than the games left decides; scores follow the
 * player, not the colour; Armageddon: black has draw odds — messages/en.json
 * `koTiebreakPolicyHelp`).
 */
import { describe, expect, it } from "vitest";
import {
  advanceEntrants,
  advancePlayers,
} from "@/lib/knockout/advancement";
import {
  aggregateAcrossTiebreakChain,
  aggregateTeamMatchResults,
  advanceTeams,
  applyManualResolutions,
  applyManualTeamResolutions,
  buildIndividualTiebreakPairings,
  buildTeamTiebreakPairings,
  classifyMatch,
  generateKoRoundPairings,
  buildOpponentHistory,
  resolveTiedResults,
  seedPlayers,
  seedTeams,
  summarizeKoRoundStatus,
  toKoSeedingPlayers,
} from "@/lib/knockout";
import type { KoMatchResult } from "@/lib/knockout";
import type { UnratedPolicy } from "@/lib/pairing/unrated";

const KEEP: UnratedPolicy = { unratedHandling: "SORT_TO_END", unratedDefaultRating: null };
import { koMatchRows } from "@/lib/pairing/round-generation/knockout-individual";

type G = [white: string, black: string | null, result: string, game?: number];
const games = (rows: G[]) =>
  rows.map(([w, b, result, game], i) => ({
    whitePlayerId: w,
    blackPlayerId: b,
    result,
    koMatchNumber: game ?? i + 1,
  }));

// ─── classifyMatch ──────────────────────────────────────

describe("classifyMatch: is a match of N games decided?", () => {
  it.each<[string, number, G[], string, string | null, number, number]>([
    ["1 game, white wins", 1, [["A", "B", "WHITE_WIN"]], "decided", "A", 1, 0],
    ["1 game, black wins by forfeit", 1, [["A", "B", "BLACK_WIN_FORFEIT"]], "decided", "B", 0, 1],
    ["1 game drawn", 1, [["A", "B", "DRAW"]], "tied", null, 0.5, 0.5],
    ["1 game not played yet", 1, [["A", "B", "NOT_PLAYED"]], "ongoing", null, 0, 0],
    ["2 games, A won game 1, game 2 open: B can still level", 2, [["A", "B", "WHITE_WIN"], ["B", "A", "NOT_PLAYED"]], "ongoing", null, 1, 0],
    ["2 games, A wins both (game 2 with black)", 2, [["A", "B", "WHITE_WIN"], ["B", "A", "BLACK_WIN"]], "decided", "A", 2, 0],
    ["2 games, each wins with white", 2, [["A", "B", "WHITE_WIN"], ["B", "A", "WHITE_WIN"]], "tied", null, 1, 1],
    ["2 games, B wins game 1 as black and draws game 2 as white", 2, [["A", "B", "BLACK_WIN"], ["B", "A", "DRAW"]], "decided", "B", 0.5, 1.5],
    ["2 games, both drawn", 2, [["A", "B", "DRAW"], ["B", "A", "DRAW"]], "tied", null, 1, 1],
    ["4 games, A 3-0 after 3: lead 3 > 1 left", 4, [["A", "B", "WHITE_WIN"], ["B", "A", "BLACK_WIN"], ["A", "B", "WHITE_WIN"], ["B", "A", "NOT_PLAYED"]], "decided", "A", 3, 0],
    ["4 games, A 2.5-0.5 after 3: lead 2 > 1 left", 4, [["A", "B", "WHITE_WIN"], ["B", "A", "DRAW"], ["A", "B", "WHITE_WIN"], ["B", "A", "NOT_PLAYED"]], "decided", "A", 2.5, 0.5],
    ["4 games, A 2-1 after 3: lead 1 = 1 left, still open", 4, [["A", "B", "WHITE_WIN"], ["B", "A", "WHITE_WIN"], ["A", "B", "WHITE_WIN"], ["B", "A", "NOT_PLAYED"]], "ongoing", null, 2, 1],
    ["5 games, A 2.5-0.5 after 3: lead 2 = 2 left, still open", 5, [["A", "B", "WHITE_WIN"], ["B", "A", "DRAW"], ["A", "B", "WHITE_WIN"]], "ongoing", null, 2.5, 0.5],
    ["5 games, B 3-0 after 3: decided early", 5, [["A", "B", "BLACK_WIN"], ["B", "A", "WHITE_WIN"], ["A", "B", "BLACK_WIN"]], "decided", "B", 0, 3],
    ["6 games, 3-3: tied", 6, [["A", "B", "WHITE_WIN"], ["B", "A", "WHITE_WIN"], ["A", "B", "WHITE_WIN"], ["B", "A", "WHITE_WIN"], ["A", "B", "WHITE_WIN"], ["B", "A", "WHITE_WIN"]], "tied", null, 3, 3],
  ])("%s", (_label, gpm, rows, status, winner, aScore, bScore) => {
    const m = classifyMatch(games(rows), gpm);
    expect(m.status).toBe(status);
    expect(m.playerAScore).toBe(aScore);
    expect(m.playerBScore).toBe(bScore);
    if (winner !== null && m.status === "decided") expect(m.winnerId).toBe(winner);
  });

  it("rows out of order: game 1 (lowest game number) anchors player A, whatever the array order", () => {
    const m = classifyMatch(
      games([
        ["B", "A", "WHITE_WIN", 2],
        ["A", "B", "WHITE_WIN", 1],
        ["A", "B", "BLACK_WIN", 3],
      ]),
      3,
    );
    expect(m.playerAId).toBe("A");
    expect(m.status).toBe("decided");
    if (m.status === "decided") expect(m.winnerId).toBe("B");
    expect([m.playerAScore, m.playerBScore]).toEqual([1, 2]);
  });

  it("a bye row is decided for its player, with no opponent to lose", () => {
    const m = classifyMatch(games([["A", null, "BYE"]]), 2);
    expect(m.status).toBe("decided");
    if (m.status === "decided") {
      expect(m.winnerId).toBe("A");
      expect(m.loserId).toBe("");
    }
  });

  // D4 Q4: both lost the game (Laws of Chess 6.7.1), so the match score is
  // level 0-0; a level score goes to the tie-break (World Cup 2025 regs
  // 4.6.1) or, under MANUAL, to the arbiter's pick. Nobody advances
  // automatically: the arbiter decides (withdrawing a player makes it a
  // walkover, both withdrawn: nobody advances).
  it("a double forfeit in a 1-game match is a level match (0-0), not decided for either player", () => {
    const m = classifyMatch(games([["A", "B", "DOUBLE_FORFEIT"]]), 1);
    expect(m.status).toBe("tied");
    expect([m.playerAScore, m.playerBScore]).toEqual([0, 0]);
  });

  it("a double forfeit in game 2 of 2 after a win in game 1: the game-1 winner takes the match", () => {
    const m = classifyMatch(games([["A", "B", "WHITE_WIN"], ["B", "A", "DOUBLE_FORFEIT"]]), 2);
    expect(m.status).toBe("decided");
    if (m.status === "decided") expect(m.winnerId).toBe("A");
  });

  it("a double forfeit then a level advance: advancePlayers reports it as tied, no winner", () => {
    const out = advancePlayers([{ slotNumber: 1, playerAId: "A", playerBId: "B", playerAScore: 0, playerBScore: 0 }]);
    expect(out.winners).toEqual([]);
    expect(out.tiedMatches).toHaveLength(1);
  });
});

describe("summarizeKoRoundStatus: when is a knockout round complete?", () => {
  const row = (slot: number | null, board: number, w: string, b: string | null, result: string, game = 1) => ({
    koBracketSlot: slot,
    boardNumber: board,
    whitePlayerId: w,
    blackPlayerId: b,
    result,
    koMatchNumber: game,
  });

  it("no rows: not complete and no result", () => {
    expect(summarizeKoRoundStatus([], 1)).toEqual({ isCompleted: false, hasAnyResult: false });
  });

  it("one match decided, the other open: in progress", () => {
    expect(
      summarizeKoRoundStatus([row(1, 1, "A", "B", "WHITE_WIN"), row(2, 2, "C", "D", "NOT_PLAYED")], 1),
    ).toEqual({ isCompleted: false, hasAnyResult: true });
  });

  it("one decided, one level: complete (the level match goes to its tiebreak)", () => {
    expect(summarizeKoRoundStatus([row(1, 1, "A", "B", "WHITE_WIN"), row(2, 2, "C", "D", "DRAW")], 1).isCompleted).toBe(true);
  });

  it("a 2-game match won 2-0 with the matching game still open is not possible; a 3-game match 2-0 is complete", () => {
    expect(
      summarizeKoRoundStatus(
        [row(1, 1, "A", "B", "WHITE_WIN", 1), row(1, 2, "B", "A", "BLACK_WIN", 2), row(1, 3, "A", "B", "NOT_PLAYED", 3)],
        3,
      ).isCompleted,
    ).toBe(true);
  });

  it("bye rows alone with one finished match: complete; the bye does not count as a result entered", () => {
    expect(summarizeKoRoundStatus([row(1, 1, "A", null, "BYE"), row(2, 2, "C", "D", "BLACK_WIN")], 1)).toEqual({
      isCompleted: true,
      hasAnyResult: true,
    });
  });

  it("legacy rows without a slot are grouped by board: two boards, two separate matches", () => {
    expect(
      summarizeKoRoundStatus([row(null, 1, "A", "B", "WHITE_WIN"), row(null, 2, "C", "D", "NOT_PLAYED")], 1).isCompleted,
    ).toBe(false);
  });
});

// ─── Advancement ────────────────────────────────────────

const mr = (slot: number, a: string, b: string, as: number, bs: number): KoMatchResult => ({
  slotNumber: slot,
  playerAId: a,
  playerBId: b,
  playerAScore: as,
  playerBScore: bs,
});

describe("advancePlayers / advanceEntrants", () => {
  it("next-round slots are numbered 1..k over the decided matches only, a level match leaves no hole", () => {
    const r = advancePlayers([mr(1, "A", "B", 1, 0), mr(2, "C", "D", 0.5, 0.5), mr(3, "E", "F", 0, 1)]);
    expect(r.nextSlots).toEqual([
      { slotNumber: 1, playerId: "A", seed: 0 },
      { slotNumber: 2, playerId: "F", seed: 0 },
    ]);
    expect(r.winnersBySlot).toEqual([
      { slotNumber: 1, winnerId: "A" },
      { slotNumber: 3, winnerId: "F" },
    ]);
    expect(r.losers).toEqual(["B", "E"]);
    expect(r.tiedMatches.map((m) => m.slotNumber)).toEqual([2]);
  });

  it("Armageddon: a level match goes to side B (black has draw odds), a decided one stays", () => {
    const r = advancePlayers([mr(1, "A", "B", 0.5, 0.5), mr(2, "C", "D", 1, 0)], { armageddon: true });
    expect(r.winners).toEqual(["B", "C"]);
    expect(r.tiedMatches).toEqual([]);
  });

  it("Armageddon after a level classical match: the chain's totals are level → side B", () => {
    // Classical 1-1, Armageddon drawn: 1.5-1.5 over the chain.
    const r = advancePlayers([mr(1, "A", "B", 1.5, 1.5)], { armageddon: true });
    expect(r.winners).toEqual(["B"]);
  });

  it("Armageddon won by white over the chain: white (side A) advances", () => {
    const r = advancePlayers([mr(1, "A", "B", 2, 1)], { armageddon: true });
    expect(r.winners).toEqual(["A"]);
  });

  it("advanceEntrants hands back the caller's own objects for the level matches", () => {
    const level = { id: "m2", home: "H", away: "W", hs: 2, as: 2, slot: 4 };
    const r = advanceEntrants([{ id: "m1", home: "X", away: "Y", hs: 3, as: 1, slot: 3 }, level], (m) => ({
      slotNumber: m.slot,
      aId: m.home,
      aScore: m.hs,
      bId: m.away,
      bScore: m.as,
    }));
    expect(r.tiedMatches[0]).toBe(level);
    expect(r.winnersBySlot).toEqual([{ slotNumber: 3, winnerId: "X" }]);
  });

  it("no matches: nobody advances, nothing level", () => {
    expect(advancePlayers([])).toEqual({ winners: [], losers: [], winnersBySlot: [], nextSlots: [], tiedMatches: [] });
  });
});

describe("the arbiter's pick for a level match (koManualResolutions)", () => {
  const level = () => advancePlayers([mr(1, "A", "B", 1, 0), mr(2, "C", "D", 1, 1), mr(3, "E", "F", 0.5, 0.5)]);

  it("a pick for slot 3 is appended, but winnersBySlot keeps its slot", () => {
    const r = level();
    applyManualResolutions(r, [{ slotNumber: 3, winnerId: "F" }]);
    expect(r.winners).toEqual(["A", "F"]);
    expect(r.losers).toEqual(["B", "E"]);
    expect(r.winnersBySlot).toEqual([
      { slotNumber: 1, winnerId: "A" },
      { slotNumber: 3, winnerId: "F" },
    ]);
    expect(r.tiedMatches.map((m) => m.slotNumber)).toEqual([2]);
    expect(r.nextSlots.map((s) => [s.slotNumber, s.playerId])).toEqual([
      [1, "A"],
      [2, "F"],
    ]);
  });

  it("picks for both level slots resolve both", () => {
    const r = level();
    applyManualResolutions(r, [
      { slotNumber: 2, winnerId: "D" },
      { slotNumber: 3, winnerId: "E" },
    ]);
    expect(r.tiedMatches).toEqual([]);
    expect(new Set(r.winners)).toEqual(new Set(["A", "D", "E"]));
  });

  it("a pick for a decided slot cannot overturn the result on the board", () => {
    const r = level();
    applyManualResolutions(r, [{ slotNumber: 1, winnerId: "B" }]);
    expect(r.winners).toEqual(["A"]);
    expect(r.tiedMatches).toHaveLength(2);
  });

  it("a pick naming a player of another match is ignored", () => {
    const r = level();
    applyManualResolutions(r, [{ slotNumber: 2, winnerId: "E" }]);
    expect(r.tiedMatches).toHaveLength(2);
  });

  it.each([
    ["null", null],
    ["an object, not a list", { slotNumber: 2, winnerId: "C" }],
    ["entries with a string slot number", [{ slotNumber: "2", winnerId: "C" }]],
    ["entries without a winner", [{ slotNumber: 2 }]],
    ["an empty list", []],
  ])("stored value %s: treated as no pick", (_label, raw) => {
    const r = level();
    applyManualResolutions(r, raw);
    expect(r.tiedMatches).toHaveLength(2);
    expect(r.winners).toEqual(["A"]);
  });

  it("resolveTiedResults: the picked player gets the half point that makes the match decided, others untouched", () => {
    const out = resolveTiedResults([mr(1, "A", "B", 1, 0), mr(2, "C", "D", 1, 1)], [
      { slotNumber: 2, winnerId: "D" },
      { slotNumber: 1, winnerId: "B" },
    ]);
    expect(out).toEqual([mr(1, "A", "B", 1, 0), mr(2, "C", "D", 1, 1.5)]);
  });

  it("team pick: the away team named by the arbiter advances", () => {
    const r = advanceTeams([
      { slotNumber: 1, homeTeamId: "T1", awayTeamId: "T4", homeScore: 2, awayScore: 2 },
      { slotNumber: 2, homeTeamId: "T2", awayTeamId: "T3", homeScore: 3, awayScore: 1 },
    ]);
    applyManualTeamResolutions(r, [{ slotNumber: 1, winnerId: "T4" }]);
    expect(r.winnersBySlot).toEqual([
      { slotNumber: 2, winnerId: "T2" },
      { slotNumber: 1, winnerId: "T4" },
    ]);
    expect(r.losers).toEqual(["T3", "T1"]);
    expect(r.tiedMatches).toEqual([]);
  });
});

// ─── Tiebreak chain ─────────────────────────────────────

type CP = [white: string, black: string | null, result: string, slot: number | null];
const chainRound = (roundNumber: number, stage: string | null, rows: CP[]) => ({
  roundNumber,
  koTiebreakStage: stage,
  pairings: rows.map(([w, b, result, slot]) => ({ whitePlayerId: w, blackPlayerId: b, result, koBracketSlot: slot })),
});

describe("aggregateAcrossTiebreakChain: a classical match and its playoff blocks, summed per player", () => {
  it("2 classical games + 2 rapid games with alternating colours, scores follow the player", () => {
    const out = aggregateAcrossTiebreakChain([
      chainRound(1, null, [
        ["A", "B", "WHITE_WIN", 1],
        ["B", "A", "WHITE_WIN", 1],
      ]),
      chainRound(2, "RAPID", [
        ["A", "B", "DRAW", 1],
        ["B", "A", "BLACK_WIN", 1],
      ]),
    ]);
    expect(out).toEqual([mr(1, "A", "B", 2.5, 1.5)]);
  });

  it("bye rows of the classical round are skipped; a decided slot stays as it was", () => {
    const out = aggregateAcrossTiebreakChain([
      chainRound(1, null, [
        ["A", null, "BYE", 1],
        ["C", "D", "WHITE_WIN", 2],
        ["E", "F", "DRAW", 3],
      ]),
      chainRound(2, "ARMAGEDDON", [["E", "F", "BLACK_WIN", 3]]),
    ]);
    expect(out).toEqual([mr(2, "C", "D", 1, 0), mr(3, "E", "F", 0.5, 1.5)]);
  });

  it("a tiebreak row for a slot the classical round never had is ignored", () => {
    const out = aggregateAcrossTiebreakChain([
      chainRound(1, null, [["A", "B", "DRAW", 1]]),
      chainRound(2, "BLITZ", [["X", "Y", "WHITE_WIN", 7]]),
    ]);
    expect(out).toEqual([mr(1, "A", "B", 0.5, 0.5)]);
  });

  it("an open game (NOT_PLAYED) and a double forfeit add nothing; a forfeit draw adds half each", () => {
    const out = aggregateAcrossTiebreakChain([
      chainRound(1, null, [
        ["A", "B", "NOT_PLAYED", 1],
        ["C", "D", "DOUBLE_FORFEIT", 2],
        ["E", "F", "DRAW_FORFEIT", 3],
      ]),
    ]);
    expect(out).toEqual([mr(1, "A", "B", 0, 0), mr(2, "C", "D", 0, 0), mr(3, "E", "F", 0.5, 0.5)]);
  });

  it("no rounds: no matches", () => {
    expect(aggregateAcrossTiebreakChain([])).toEqual([]);
  });

  it("the whole FIDE chain level until the Armageddon draw: black of the parent game 1 (B) advances", () => {
    const totals = aggregateAcrossTiebreakChain([
      chainRound(1, null, [["A", "B", "DRAW", 1]]),
      chainRound(2, "RAPID", [
        ["A", "B", "DRAW", 1],
        ["B", "A", "DRAW", 1],
      ]),
      chainRound(3, "BLITZ", [
        ["A", "B", "WHITE_WIN", 1],
        ["B", "A", "WHITE_WIN", 1],
      ]),
      chainRound(4, "ARMAGEDDON", [["A", "B", "DRAW", 1]]),
    ]);
    // 3 : 3 at the board; the drawn Armageddon counts 1 for Black (decision 2026-12-30).
    expect(totals).toEqual([mr(1, "A", "B", 3, 3.5)]);
    expect(advancePlayers(totals, { armageddon: true }).winners).toEqual(["B"]);
  });
});

describe("tiebreak sub-round pairings", () => {
  it("rapid for two level matches: 2 games each, game 1 white = the match's player A", () => {
    expect(
      buildIndividualTiebreakPairings([mr(2, "A", "B", 1, 1), mr(4, "C", "D", 0.5, 0.5)], "RAPID").map((p) => [
        p.whitePlayerId,
        p.blackPlayerId,
        p.koBracketSlot,
        p.koMatchNumber,
      ]),
    ).toEqual([
      ["A", "B", 2, 1],
      ["B", "A", 2, 2],
      ["C", "D", 4, 1],
      ["D", "C", 4, 2],
    ]);
  });

  it("Armageddon: a single game per level match", () => {
    expect(buildIndividualTiebreakPairings([mr(1, "A", "B", 1, 1)], "ARMAGEDDON")).toHaveLength(1);
  });

  it("team Armageddon: only board 1 plays, the home team has white", () => {
    const rows = buildTeamTiebreakPairings(
      [{ slotNumber: 1, homeTeamId: "H", awayTeamId: "W", homeScore: 2, awayScore: 2 }],
      "ARMAGEDDON",
      4,
    );
    expect(rows.map((r) => [r.boardNumber, r.homeTeamId, r.koMatchNumber])).toEqual([[1, "H", 1]]);
  });

  it("team blitz on 4 boards: every board twice, colours flip on even boards and in game 2", () => {
    const rows = buildTeamTiebreakPairings(
      [{ slotNumber: 3, homeTeamId: "H", awayTeamId: "W", homeScore: 2, awayScore: 2 }],
      "BLITZ",
      4,
    );
    expect(rows.map((r) => [r.koMatchNumber, r.boardNumber, r.homeTeamId])).toEqual([
      [1, 1, "H"],
      [1, 2, "W"],
      [1, 3, "H"],
      [1, 4, "W"],
      [2, 1, "W"],
      [2, 2, "H"],
      [2, 3, "W"],
      [2, 4, "H"],
    ]);
    expect(rows.every((r) => r.koBracketSlot === 3)).toBe(true);
  });
});

// ─── Colours of a rematch ───────────────────────────────

describe("generateKoRoundPairings: colours when two players meet again", () => {
  const slots = [
    { slotNumber: 1, playerId: "A", seed: 0 },
    { slotNumber: 2, playerId: "B", seed: 0 },
  ];

  it("A had white against B before: B gets white in game 1 now", () => {
    const history = buildOpponentHistory([{ whitePlayerId: "A", blackPlayerId: "B" }]);
    expect(generateKoRoundPairings(slots, 1, history).matches[0].whitePlayerId).toBe("B");
  });

  it("balanced history (one white each): slot A keeps white", () => {
    const history = buildOpponentHistory([
      { whitePlayerId: "A", blackPlayerId: "B" },
      { whitePlayerId: "B", blackPlayerId: "A" },
    ]);
    expect(generateKoRoundPairings(slots, 1, history).matches[0].whitePlayerId).toBe("A");
  });

  it("history against third players does not count, byes do not count", () => {
    const history = buildOpponentHistory([
      { whitePlayerId: "A", blackPlayerId: "C" },
      { whitePlayerId: "A", blackPlayerId: null },
    ]);
    expect(generateKoRoundPairings(slots, 1, history).matches[0].whitePlayerId).toBe("A");
  });

  it("an empty side: one bye row, never a game with an empty white", () => {
    const out = generateKoRoundPairings(
      [
        { slotNumber: 1, playerId: null, seed: 0 },
        { slotNumber: 2, playerId: "B", seed: 0 },
      ],
      3,
    );
    expect(out.matches).toEqual([{ slotNumber: 1, whitePlayerId: "B", blackPlayerId: null, boardNumber: 1, matchNumber: 1 }]);
  });

  it("both sides empty: no row at all; board numbers stay consecutive for the next match", () => {
    const out = generateKoRoundPairings(
      [
        { slotNumber: 1, playerId: null, seed: 0 },
        { slotNumber: 2, playerId: null, seed: 0 },
        { slotNumber: 3, playerId: "C", seed: 0 },
        { slotNumber: 4, playerId: "D", seed: 0 },
      ],
      1,
    );
    expect(out.matches).toEqual([{ slotNumber: 2, whitePlayerId: "C", blackPlayerId: "D", boardNumber: 1, matchNumber: 1 }]);
  });
});

describe("koMatchRows: the rows a knockout round is written with", () => {
  it("a game starts NOT_PLAYED, a bye row carries the tournament's bye result", () => {
    const rows = koMatchRows(
      [
        { boardNumber: 1, whitePlayerId: "A", blackPlayerId: "B", slotNumber: 1, matchNumber: 1 },
        { boardNumber: 2, whitePlayerId: "C", blackPlayerId: null, slotNumber: 2, matchNumber: 1 },
      ],
      "HALF_POINT_BYE",
    );
    expect(rows.map((r) => [r.result, r.koBracketSlot, r.koMatchNumber])).toEqual([
      ["NOT_PLAYED", 1, 1],
      ["HALF_POINT_BYE", 2, 1],
    ]);
  });
});

// ─── Team matches ───────────────────────────────────────

describe("aggregateTeamMatchResults: board points per team over the games of a match", () => {
  const row = (slot: number | null, game: number | null, home: string, away: string | null, hs: number, as: number) => ({
    koBracketSlot: slot,
    koMatchNumber: game,
    homeTeamId: home,
    awayTeamId: away,
    homeScore: hs,
    awayScore: as,
  });

  it("game 2 stored before game 1: game 1 still anchors home/away, points follow the team", () => {
    expect(aggregateTeamMatchResults([row(1, 2, "W", "H", 2.5, 1.5), row(1, 1, "H", "W", 3, 1)])).toEqual([
      { slotNumber: 1, homeTeamId: "H", awayTeamId: "W", homeScore: 4.5, awayScore: 3.5 },
    ]);
  });

  it("bye rows and rows without a slot are left out; output sorted by slot", () => {
    expect(
      aggregateTeamMatchResults([
        row(3, 1, "E", "F", 1, 3),
        row(1, 1, "A", null, 0, 0),
        row(null, 1, "X", "Y", 4, 0),
        row(2, 1, "C", "D", 2, 2),
      ]).map((m) => m.slotNumber),
    ).toEqual([2, 3]);
  });

  it("a level team match (2-2) is surfaced as tied, never given to the home team", () => {
    const r = advanceTeams(aggregateTeamMatchResults([row(1, 1, "H", "W", 2, 2)]));
    expect(r.winners).toEqual([]);
    expect(r.tiedMatches).toHaveLength(1);
  });

  it("team Armageddon (board 1 only) drawn: the away team advances", () => {
    const r = advanceTeams(aggregateTeamMatchResults([row(1, 1, "H", "W", 0.5, 0.5)]), { armageddon: true });
    expect(r.winners).toEqual(["W"]);
  });
});

// ─── Seeding ────────────────────────────────────────────

describe("seeding the field", () => {
  const p = (id: string, rating: number, title: string | null = null, ratingInternational = 0) => ({
    id,
    name: id,
    title,
    ratingNational: rating,
    ratingInternational,
  });
  const order = (players: ReturnType<typeof p>[], sortingDisplay = "NATIONAL_RATING", policy: UnratedPolicy = KEEP) =>
    seedPlayers(toKoSeedingPlayers(players, sortingDisplay, policy), "BY_RATING").map((x) => x.playerId);

  it("by rating, highest first", () => {
    expect(order([p("Low", 1500), p("High", 2400), p("Mid", 2000)])).toEqual(["High", "Mid", "Low"]);
  });

  it("equal ratings: the FIDE title decides (GM before IM before untitled)", () => {
    expect(order([p("Zed", 2400), p("Yan", 2400, "IM"), p("Xia", 2400, "GM")])).toEqual(["Xia", "Yan", "Zed"]);
  });

  it("equal ratings and titles: the name decides, not the registration order", () => {
    expect(order([p("Mueller", 2000), p("Albers", 2000), p("Becker", 2000)])).toEqual(["Albers", "Becker", "Mueller"]);
  });

  it("unrated players (0) seed last unless a blanket default rating is set", () => {
    expect(order([p("Unrated", 0), p("Rated", 1200)])).toEqual(["Rated", "Unrated"]);
    expect(
      order([p("Unrated", 0), p("Rated", 1200), p("Strong", 1800)], "NATIONAL_RATING", {
        unratedHandling: "BLANKET_DEFAULT",
        unratedDefaultRating: 1500,
      }),
    ).toEqual(["Strong", "Unrated", "Rated"]);
  });

  it("international sorting: the FIDE rating, not the national one, seeds", () => {
    expect(order([p("A", 2300, null, 2000), p("B", 1900, null, 2100)], "INTERNATIONAL_RATING")).toEqual(["B", "A"]);
  });

  it("teams by average rating; equal averages by team name", () => {
    expect(
      seedTeams(
        [
          { teamId: "t1", avgRating: 1800, seed: 1, name: "Zugzwang" },
          { teamId: "t2", avgRating: 2000, seed: 2, name: "Bauer" },
          { teamId: "t3", avgRating: 1800, seed: 3, name: "Abtausch" },
        ],
        "BY_RATING",
      ).map((t) => t.teamId),
    ).toEqual(["t2", "t3", "t1"]);
  });

  it("teams MANUAL: kept as given", () => {
    expect(
      seedTeams(
        [
          { teamId: "a", avgRating: 1000, seed: 1 },
          { teamId: "b", avgRating: 2000, seed: 2 },
        ],
        "MANUAL",
      ).map((t) => t.teamId),
    ).toEqual(["a", "b"]);
  });
});
