import { describe, it, expect, vi, beforeEach } from "vitest";
import { calculateStandings } from "../calculator";
import { buildContext } from "../context";
import { tiebreakRegistry } from "../registry";
import { db } from "@/lib/db";
import type { GameResult, TiebreakType } from "@/generated/prisma/client";

/**
 * Standings and every registered tiebreak over a Swiss tournament with late
 * entrants (docs/plans/arbiter-flexibility.md, Phase 4). A missed round is a
 * bye row `{ whitePlayerId: <entrant>, blackPlayerId: null, result }` in that
 * COMPLETED round (src/lib/late-entry/missed-rounds.ts).
 *
 * - L joined after round 2: ZERO_POINT_BYE in R1, HALF_POINT_BYE in R2, then
 *   won R3 with black against p4 (a 0.5-point player).
 * - M joined after round 2: BYE, BYE, then drew R3 with white against p1.
 *
 * What the readers do (FIDE C.07 art. 15 / 16 — an unplayed round):
 * - score: the bye's points count (ZPB 0, HPB 0.5, BYE 1);
 * - Buchholz / Sonneborn-Berger: a bye round is a game against a dummy with
 *   the player's own score, at most draw × rounds (16.4.2), with the result
 *   the points awarded — exactly like a round with no row at all (a zero-point
 *   bye, 16.1.1): a ZERO_POINT_BYE row and an absent round give identical tables;
 * - a bye is no game: not an opponent (`playerOpponents`), not a win
 *   (GREATER_NUMBER_OF_VICTORIES), not a game as black, not in the
 *   performance / rating-of-opponents / Koya / DWZ-Elo preview game lists;
 * - nobody else gets L or M as an opponent for those rounds.
 */

vi.mock("@/lib/db", () => ({
  db: {
    tournament: { findUnique: vi.fn() },
    player: { findMany: vi.fn() },
    round: { findMany: vi.fn() },
    tiebreakConfig: { findMany: vi.fn() },
  },
}));

const mockedDb = vi.mocked(db, { partial: true, deep: true });

const player = (id: string, startingRank: number, active = true) => ({
  id,
  name: id,
  active,
  ratingNational: 2100 - startingRank * 50,
  ratingInternational: 0,
  ratingNationalAtStart: null,
  ratingInternationalAtStart: null,
  startingRank,
  rankCorrection: null,
  pointsAdd: null,
  dwzIndex: null,
  kFactor: null,
  birthDate: null,
});
const game = (whitePlayerId: string, blackPlayerId: string | null, result: GameResult) => ({
  whitePlayerId,
  blackPlayerId,
  result,
});

type Round = { roundNumber: number; pairings: ReturnType<typeof game>[] };

const ROUNDS: Round[] = [
  {
    roundNumber: 1,
    pairings: [
      game("p1", "p2", "WHITE_WIN"),
      game("p3", "p4", "DRAW"),
      // Late-entry bye rows: the board after the round's last board.
      game("L", null, "ZERO_POINT_BYE"),
      game("M", null, "BYE"),
    ],
  },
  {
    roundNumber: 2,
    pairings: [
      game("p1", "p3", "DRAW"),
      game("p2", "p4", "WHITE_WIN"),
      game("L", null, "HALF_POINT_BYE"),
      game("M", null, "BYE"),
    ],
  },
  {
    roundNumber: 3,
    pairings: [game("M", "p1", "DRAW"), game("p2", "p3", "BLACK_WIN"), game("p4", "L", "BLACK_WIN")],
  },
];

/** The same history with L's R1 ZERO_POINT_BYE row removed (L absent in R1). */
const ROUNDS_L_ABSENT_R1: Round[] = ROUNDS.map((r) =>
  r.roundNumber === 1 ? { ...r, pairings: r.pairings.filter((p) => p.whitePlayerId !== "L") } : r,
);

/** The same history with L's R2 HALF_POINT_BYE row removed. */
const ROUNDS_L_ABSENT_R2: Round[] = ROUNDS.map((r) =>
  r.roundNumber === 2 ? { ...r, pairings: r.pairings.filter((p) => p.whitePlayerId !== "L") } : r,
);

const PLAYERS = (inactive: string[] = []) =>
  [["p1", 1], ["p2", 2], ["p3", 3], ["p4", 4], ["L", 5], ["M", 6]].map(([id, rank]) =>
    player(id as string, rank as number, !inactive.includes(id as string)),
  );

const SETTINGS = {
  pairingsAccordingTo: "GAME_POINTS_1_HALF_0",
  sortingDisplay: "NATIONAL_RATING",
  pointsForBye: 1,
  dateFrom: new Date("2026-11-01"),
  unratedHandling: "ESTIMATE_REQUIRED",
  unratedDefaultRating: null,
} as const;

function setup(tiebreaks: TiebreakType[], rounds: Round[] = ROUNDS, inactive: string[] = []) {
  mockedDb.tournament.findUnique.mockResolvedValue(SETTINGS as never);
  mockedDb.player.findMany.mockResolvedValue(PLAYERS(inactive) as never);
  mockedDb.round.findMany.mockResolvedValue(rounds.map((r) => ({ ...r, status: "COMPLETED" })) as never);
  mockedDb.tiebreakConfig.findMany.mockResolvedValue(
    tiebreaks.map((tiebreakType, i) => ({
      id: `tb${i}`,
      tournamentId: "t1",
      tiebreakType,
      priority: i + 1,
      parameters: {},
    })) as never,
  );
}

const registered = Object.keys(tiebreakRegistry) as TiebreakType[];

async function table(rounds: Round[] = ROUNDS, inactive: string[] = []) {
  setup(registered, rounds, inactive);
  return calculateStandings("t1");
}

function value(result: Awaited<ReturnType<typeof calculateStandings>>, id: string, type: TiebreakType) {
  return result.rows.find((r) => r.playerId === id)!.tiebreaks.find((t) => t.type === type)!.value;
}

function scores(result: Awaited<ReturnType<typeof calculateStandings>>) {
  return Object.fromEntries(result.rows.map((r) => [r.playerId, r.score]));
}

beforeEach(() => vi.clearAllMocks());

describe("standings with late entrants (bye rows in the missed rounds)", () => {
  it("scores the bye rows: ZPB 0, HPB 0.5, BYE 1", async () => {
    const result = await table();
    expect(scores(result)).toEqual({ p1: 2, p2: 1, p3: 2, p4: 0.5, L: 1.5, M: 2.5 });
  });

  it.each(registered)("%s: a finite value for every player", async (type) => {
    setup([type]);
    const { rows } = await calculateStandings("t1");
    expect(rows).toHaveLength(6);
    for (const row of rows) {
      const v = row.tiebreaks.find((t) => t.type === type)?.value;
      expect(v, `${type} ${row.playerId}`).toBeDefined();
      expect(Number.isFinite(v), `${type} ${row.playerId}`).toBe(true);
    }
  });

  it("a ZERO_POINT_BYE row is exactly an absent round: every tiebreak of every player is identical", async () => {
    const strip = (r: Awaited<ReturnType<typeof calculateStandings>>) =>
      r.rows.map((row) => ({ id: row.playerId, rank: row.rank, score: row.score, tiebreaks: row.tiebreaks }));
    expect(strip(await table(ROUNDS))).toEqual(strip(await table(ROUNDS_L_ABSENT_R1)));
  });

  it("Buchholz: L's bye rounds are a dummy (own score, at most ½ × 3 rounds), the played round p4's score", async () => {
    const result = await table();
    // R1 (ZPB) min(1.5, 1.5) + R2 (HPB) 1.5 + R3 vs p4 0.5.
    expect(value(result, "L", "BUCHHOLZ")).toBe(3.5);
    // Cut-1 exception (16.5.1): L's byes are voluntary unplayed rounds, so the
    // lowest of them (1.5) is cut, not p4's 0.5 → 1.5 + 0.5.
    expect(value(result, "L", "BUCHHOLZ_CUT1")).toBe(2);
    // M: two full-point byes, dummy min(own 2.5, 1.5) each + p1's 2.
    expect(value(result, "M", "BUCHHOLZ")).toBe(5);
    // Sonneborn-Berger: dummy × points awarded (ZPB 0, HPB ½, BYE 1).
    expect(value(result, "L", "SONNEBORN_BERGER")).toBe(1.5 * 0 + 1.5 * 0.5 + 0.5 * 1);
    expect(value(result, "M", "SONNEBORN_BERGER")).toBe(1.5 * 1 * 2 + 2 * 0.5);
  });

  it("the HALF_POINT_BYE counts its half point in the score — and through it in the virtual opponent", async () => {
    const withRow = await table(ROUNDS);
    const absent = await table(ROUNDS_L_ABSENT_R2);
    expect(scores(withRow).L).toBe(1.5);
    expect(scores(absent).L).toBe(1);
    // Same shape (three unplayed-or-played rounds), the virtual value follows the score.
    expect(value(withRow, "L", "BUCHHOLZ")).toBe(1.5 + 1.5 + 0.5);
    expect(value(absent, "L", "BUCHHOLZ")).toBe(1 + 1 + 0.5);
    // p4 met L: L's half point raises p4's Buchholz by exactly 0.5 (opponent score).
    expect(value(withRow, "p4", "BUCHHOLZ") - value(absent, "p4", "BUCHHOLZ")).toBe(0.5);
  });

  it("a bye is no game: not a win, not a game as black, not an opponent", async () => {
    const result = await table();
    // L: one over-the-board win (R3, with black); the HPB / ZPB are not wins.
    expect(value(result, "L", "GREATER_NUMBER_OF_VICTORIES")).toBe(1);
    expect(value(result, "L", "MOST_GAMES_AS_BLACK")).toBe(1);
    // M: two full-point BYE rows and a draw — zero wins, zero games as black.
    expect(value(result, "M", "GREATER_NUMBER_OF_VICTORIES")).toBe(0);
    expect(value(result, "M", "MOST_GAMES_AS_BLACK")).toBe(0);
    // Progressive: cumulative after each round (L 0, 0.5, 1.5; M 1, 2, 2.5).
    expect(value(result, "L", "PROGRESSIVE_SCORE")).toBe(2);
    expect(value(result, "M", "PROGRESSIVE_SCORE")).toBe(5.5);
    // Opponent ratings / performance read only the one game: L vs p4 (1900), M vs p1 (2050).
    expect(value(result, "L", "RATING_SUM_OPPONENTS")).toBe(1900);
    expect(value(result, "L", "RATING_AVG_OPPONENTS")).toBe(1900);
    expect(value(result, "L", "PERFORMANCE")).toBe(1900 + 800); // 100 %: Table 8.1.1 → +800
    expect(value(result, "M", "RATING_SUM_OPPONENTS")).toBe(2050);
    expect(value(result, "M", "PERFORMANCE")).toBe(2050);
    // Koya (threshold 1.5 of 3 rounds): L's only opponent p4 has 0.5.
    expect(value(result, "L", "KOYA")).toBe(0);

    // The DWZ / Elo previews count one game each.
    const row = (id: string) => result.rows.find((r) => r.playerId === id)!;
    expect(row("L").dwz?.gamesCounted).toBe(1);
    expect(row("M").dwz?.gamesCounted).toBe(1);
  });

  it("nobody gets L or M as an opponent for the bye rounds", () => {
    const ctx = buildContext(PLAYERS(), ROUNDS, SETTINGS);
    const opponents = (id: string) =>
      (ctx.playerOpponents.get(id) ?? []).map((o) => `${o.roundNumber}:${o.opponentId}`);
    expect(opponents("L")).toEqual(["3:p4"]);
    expect(opponents("M")).toEqual(["3:p1"]);
    expect(opponents("p4")).toEqual(["1:p3", "2:p2", "3:L"]);
    expect(opponents("p1")).toEqual(["1:p2", "2:p3", "3:M"]);
    for (const id of ["p2", "p3"]) {
      expect(opponents(id).some((o) => o.endsWith(":L") || o.endsWith(":M")), id).toBe(false);
    }
  });

  it("the other players' tiebreaks do not depend on L's ZERO_POINT_BYE row", async () => {
    const withRow = await table(ROUNDS);
    const absent = await table(ROUNDS_L_ABSENT_R1);
    for (const id of ["p1", "p2", "p3", "p4", "M"]) {
      for (const type of registered) {
        expect(value(withRow, id, type), `${type} ${id}`).toBe(value(absent, id, type));
      }
    }
  });

  /**
   * A late entrant withdrawn after round 3 (active = false): like any
   * withdrawn player (tiebreak/withdrawal.ts), the points scored before the
   * withdrawal stay — the missed-round byes of a Swiss tournament date from
   * before it (Altbach FINDING-22) — and so does the R3 result. The rows are
   * unplayed rounds for Buchholz (a dummy at the own score, capped, art. 16.4).
   */
  it("a late entrant withdrawn later keeps the byes from before the withdrawal and the played game (FINDING-22)", async () => {
    const result = await table(ROUNDS, ["L", "M"]);
    const s = scores(result);
    expect(s.L).toBe(1.5); // 0 (ZPB) + 0.5 (HPB) + 1 (win in R3)
    expect(s.M).toBe(2.5); // 1 + 1 (BYEs) + 0.5 (draw in R3)
    expect(result.rows.find((r) => r.playerId === "L")!.withdrawn).toBe(true);
    expect(value(result, "L", "BUCHHOLZ")).toBe(1.5 + 1.5 + 0.5);
    expect(value(result, "L", "GREATER_NUMBER_OF_VICTORIES")).toBe(1);
    for (const row of result.rows) {
      for (const t of row.tiebreaks) expect(Number.isFinite(t.value), `${t.type} ${row.playerId}`).toBe(true);
    }
  });
});
