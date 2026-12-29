/**
 * Rounds made by hand and an Armageddon tiebreak (D3.5 / D4.4,
 * docs/plans/arbiter-case-decisions.md), as the arbiter meets them: a bracket
 * with a hand-placed row is judged by `loadKoContinuationBlock` before every
 * automatic advance (KO_MANUAL_LAYOUT). It must decide a match exactly as the
 * generator does (`advanceEntrants` through `advanceTeams` / `advancePlayers`):
 * a level Armageddon goes to Black — for teams the away team of the
 * Armageddon board, the classical match's side B — with draw odds.
 *
 * Expected values by hand from the rule "a drawn Armageddon sends the Black
 * side through": the side-A team / player of a level Armageddon has lost; a
 * hand-made later round that carries it on revives an eliminated entrant
 * (KO_MANUAL_LAYOUT, kind "eliminated").
 */
import { beforeEach, describe, expect, test, vi } from "vitest";

const roundFindMany = vi.fn();
const playerFindMany = vi.fn();
const teamFindMany = vi.fn();
vi.mock("@/lib/db", () => ({
  db: {
    round: { findMany: (...a: unknown[]) => roundFindMany(...a) },
    player: { findMany: (...a: unknown[]) => playerFindMany(...a) },
    team: { findMany: (...a: unknown[]) => teamFindMany(...a) },
  },
}));

import { loadKoContinuationBlock } from "../ko-continuation";

// ─── Team rounds ────────────────────────────────────────

/** [home, away, homeScore, awayScore, slot, matchNumber?] */
type Match = [home: string, away: string | null, homeScore: number, awayScore: number, slot: number, game?: number];

function teamRound(
  roundNumber: number,
  matches: Match[],
  opts: { index?: number; status?: string; manual?: boolean; tiebreak?: string; parent?: number; resolutions?: unknown } = {},
) {
  return {
    roundNumber,
    status: opts.status ?? "COMPLETED",
    koBracketType: "WINNER",
    koRoundIndex: opts.index ?? 0,
    koTiebreakStage: opts.tiebreak ?? null,
    koParentRoundNumber: opts.parent ?? null,
    koManualResolutions: opts.resolutions ?? null,
    pairings: [],
    teamPairings: matches.map(([homeTeamId, awayTeamId, homeScore, awayScore, koBracketSlot, game]) => ({
      homeTeamId,
      awayTeamId,
      homeScore,
      awayScore,
      koBracketSlot,
      koMatchNumber: game ?? 1,
      isManual: opts.manual ?? false,
    })),
  };
}

const TEAM_ARGS = { tournamentId: "t1", stageId: "s1", team: true, doubleElim: false, koTotalRounds: 2 };

/** Four teams, round 1 made by hand: A–D level 2–2 (4 boards), B beats C. */
const R1_HAND = teamRound(1, [
  ["A", "D", 2, 2, 1],
  ["B", "C", 3, 1, 2],
], { manual: true });

beforeEach(() => {
  vi.clearAllMocks();
  teamFindMany.mockResolvedValue(["A", "B", "C", "D", "E", "F"].map((id) => ({ id })));
  playerFindMany.mockResolvedValue(["p1", "p2", "p3", "p4", "p5", "p6"].map((id) => ({ id })));
});

describe("team bracket with a hand-made round: the Armageddon decides as the generator does", () => {
  test("level Armageddon (A White on board 1, ½–½): D (Black) is through — a final made by hand with D and B continues", async () => {
    roundFindMany.mockResolvedValue([
      R1_HAND,
      teamRound(2, [["A", "D", 0.5, 0.5, 1]], { tiebreak: "ARMAGEDDON", parent: 1 }),
      teamRound(3, [["D", "B", 3, 1, 1]], { index: 1, manual: true }),
    ]);
    expect(await loadKoContinuationBlock(TEAM_ARGS)).toBeNull();
  });

  test("level Armageddon: a final made by hand with A (the side that drew with White) revives an eliminated team", async () => {
    roundFindMany.mockResolvedValue([
      R1_HAND,
      teamRound(2, [["A", "D", 0.5, 0.5, 1]], { tiebreak: "ARMAGEDDON", parent: 1 }),
      teamRound(3, [["A", "B", 3, 1, 1]], { index: 1, manual: true }),
    ]);
    const block = await loadKoContinuationBlock(TEAM_ARGS);
    expect(block).toMatchObject({ code: "KO_MANUAL_LAYOUT", params: { kind: "eliminated", roundNumber: 3 } });
    expect(block?.extra).toEqual({ layoutIssue: { kind: "eliminated", roundNumber: 3, participantIds: ["A"] } });
  });

  test("Armageddon won by White (A 1–0): A is through, D eliminated", async () => {
    roundFindMany.mockResolvedValue([
      R1_HAND,
      teamRound(2, [["A", "D", 1, 0, 1]], { tiebreak: "ARMAGEDDON", parent: 1 }),
      teamRound(3, [["D", "B", 3, 1, 1]], { index: 1, manual: true }),
    ]);
    expect(await loadKoContinuationBlock(TEAM_ARGS)).toMatchObject({
      extra: { layoutIssue: { kind: "eliminated", participantIds: ["D"] } },
    });
  });

  test("Armageddon won by Black (D 1–0 away): D is through", async () => {
    roundFindMany.mockResolvedValue([
      R1_HAND,
      teamRound(2, [["A", "D", 0, 1, 1]], { tiebreak: "ARMAGEDDON", parent: 1 }),
      teamRound(3, [["D", "B", 3, 1, 1]], { index: 1, manual: true }),
    ]);
    expect(await loadKoContinuationBlock(TEAM_ARGS)).toBeNull();
  });

  test("rapid matches level (2–2 and 2–2, home reversed), then a level Armageddon: D through", async () => {
    roundFindMany.mockResolvedValue([
      R1_HAND,
      teamRound(2, [["A", "D", 2, 2, 1, 1], ["D", "A", 2, 2, 1, 2]], { tiebreak: "RAPID", parent: 1 }),
      teamRound(3, [["A", "D", 0.5, 0.5, 1]], { tiebreak: "ARMAGEDDON", parent: 2 }),
      teamRound(4, [["A", "B", 3, 1, 1]], { index: 1, manual: true }),
    ]);
    expect(await loadKoContinuationBlock(TEAM_ARGS)).toMatchObject({
      extra: { layoutIssue: { kind: "eliminated", participantIds: ["A"] } },
    });
  });

  test("rapid matches decided over two matches (A 3–1 home, then 1–3 away from home… reattributed: A 3+3 = 6, D 1+1 = 2)", async () => {
    roundFindMany.mockResolvedValue([
      R1_HAND,
      // Match 2: D home, score 1–3 → A won it 3–1.
      teamRound(2, [["A", "D", 3, 1, 1, 1], ["D", "A", 1, 3, 1, 2]], { tiebreak: "RAPID", parent: 1 }),
      teamRound(3, [["D", "B", 3, 1, 1]], { index: 1, manual: true }),
    ]);
    expect(await loadKoContinuationBlock(TEAM_ARGS)).toMatchObject({
      extra: { layoutIssue: { kind: "eliminated", participantIds: ["D"] } },
    });
  });

  test("a level rapid chain (no Armageddon yet) is still level: left to KO_MATCH_TIED, not judged", async () => {
    roundFindMany.mockResolvedValue([
      R1_HAND,
      teamRound(2, [["A", "D", 2, 2, 1, 1], ["D", "A", 2, 2, 1, 2]], { tiebreak: "RAPID", parent: 1 }),
    ]);
    expect(await loadKoContinuationBlock(TEAM_ARGS)).toBeNull();
  });

  test("an open Armageddon is not counted: the chain is still level, not judged", async () => {
    roundFindMany.mockResolvedValue([
      R1_HAND,
      teamRound(2, [["A", "D", 0, 0, 1]], { tiebreak: "ARMAGEDDON", parent: 1, status: "PAIRED" }),
    ]);
    expect(await loadKoContinuationBlock(TEAM_ARGS)).toBeNull();
  });

  test("three matches by hand, one settled by a level Armageddon: the bracket is judged now (3 slots → KO_MANUAL_LAYOUT)", async () => {
    roundFindMany.mockResolvedValue([
      teamRound(1, [
        ["A", "B", 2, 2, 1],
        ["C", "D", 3, 1, 2],
        ["E", "F", 3, 1, 3],
      ], { manual: true }),
      teamRound(2, [["A", "B", 0.5, 0.5, 1]], { tiebreak: "ARMAGEDDON", parent: 1 }),
    ]);
    expect(await loadKoContinuationBlock(TEAM_ARGS)).toMatchObject({
      code: "KO_MANUAL_LAYOUT",
      params: { kind: "slots", found: 3 },
    });
  });

  test("a pick stored on the Armageddon round does not overturn it (the generator applies picks to tied matches only, an Armageddon leaves none)", async () => {
    roundFindMany.mockResolvedValue([
      R1_HAND,
      teamRound(2, [["A", "D", 0.5, 0.5, 1]], {
        tiebreak: "ARMAGEDDON",
        parent: 1,
        resolutions: [{ slotNumber: 1, winnerId: "A" }],
      }),
      teamRound(3, [["D", "B", 3, 1, 1]], { index: 1, manual: true }),
    ]);
    expect(await loadKoContinuationBlock(TEAM_ARGS)).toBeNull();
  });

  test("a pick stored on the classical round before the Armageddon still decides its match", async () => {
    roundFindMany.mockResolvedValue([
      teamRound(1, [["A", "D", 2, 2, 1], ["B", "C", 2, 2, 2]], { manual: true, resolutions: [{ slotNumber: 2, winnerId: "C" }] }),
      teamRound(2, [["A", "D", 0.5, 0.5, 1]], { tiebreak: "ARMAGEDDON", parent: 1 }),
      teamRound(3, [["D", "B", 1, 3, 1]], { index: 1, manual: true }),
    ]);
    // B lost by the arbiter's pick: B winning the final made by hand revives it.
    expect(await loadKoContinuationBlock(TEAM_ARGS)).toMatchObject({
      extra: { layoutIssue: { kind: "eliminated", participantIds: ["B"] } },
    });
  });
});

// ─── Individual rounds (the same rule) ──────────────────

type Game = [white: string, black: string | null, result: string, slot: number];

function round(
  roundNumber: number,
  games: Game[],
  opts: { index?: number; manual?: boolean; tiebreak?: string; parent?: number } = {},
) {
  return {
    roundNumber,
    status: "COMPLETED",
    koBracketType: "WINNER",
    koRoundIndex: opts.index ?? 0,
    koTiebreakStage: opts.tiebreak ?? null,
    koParentRoundNumber: opts.parent ?? null,
    koManualResolutions: null,
    pairings: games.map(([whitePlayerId, blackPlayerId, result, koBracketSlot]) => ({
      whitePlayerId,
      blackPlayerId,
      result,
      koBracketSlot,
      koMatchNumber: 1,
      isManual: opts.manual ?? false,
    })),
    teamPairings: [],
  };
}

const ARGS = { tournamentId: "t1", stageId: "s1", team: false, doubleElim: false, koTotalRounds: 2 };

describe("individual bracket with a hand-made round: a drawn Armageddon goes to Black", () => {
  const R1 = round(1, [["p1", "p4", "DRAW", 1], ["p2", "p3", "WHITE_WIN", 2]], { manual: true });

  test("drawn Armageddon: p4 (Black) through; final p4–p2 by hand continues", async () => {
    roundFindMany.mockResolvedValue([
      R1,
      round(2, [["p1", "p4", "DRAW", 1]], { tiebreak: "ARMAGEDDON", parent: 1 }),
      round(3, [["p4", "p2", "WHITE_WIN", 1]], { index: 1, manual: true }),
    ]);
    expect(await loadKoContinuationBlock(ARGS)).toBeNull();
  });

  test("drawn Armageddon: a final by hand with p1 revives an eliminated player", async () => {
    roundFindMany.mockResolvedValue([
      R1,
      round(2, [["p1", "p4", "DRAW", 1]], { tiebreak: "ARMAGEDDON", parent: 1 }),
      round(3, [["p1", "p2", "WHITE_WIN", 1]], { index: 1, manual: true }),
    ]);
    expect(await loadKoContinuationBlock(ARGS)).toMatchObject({
      extra: { layoutIssue: { kind: "eliminated", roundNumber: 3, participantIds: ["p1"] } },
    });
  });
});
