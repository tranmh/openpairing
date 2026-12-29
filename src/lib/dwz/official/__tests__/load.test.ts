// The official DWZ report's loader: one tournament query (the DWZ export's
// rated rounds), every tournament type.
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({
  db: { tournament: { findUnique: vi.fn() } },
}));

import { db } from "@/lib/db";
import { DWZ_RATED_ROUNDS } from "@/lib/dwz/rated-games";
import { TOURNAMENT_TYPES, isTeamTournament } from "@/lib/tournament-types";
import { loadOfficialDwzEvaluation } from "../load";

const findUnique = vi.mocked(db.tournament.findUnique);

const players = ["n", "a", "b", "c", "d", "e"].map((id) => ({
  id,
  name: `Player ${id}`,
  ratingNational: id === "n" ? 0 : 1100,
  ratingNationalAtStart: null,
  dwzIndex: null,
  birthDate: null,
}));

/** The newcomer of the engine's Go fixture: ½ / 5 against five 1100s → 790. */
const NEWCOMER_GAMES = [
  { whitePlayerId: "n", blackPlayerId: "a", result: "DRAW" },
  { whitePlayerId: "b", blackPlayerId: "n", result: "WHITE_WIN" },
  { whitePlayerId: "n", blackPlayerId: "c", result: "BLACK_WIN" },
  { whitePlayerId: "d", blackPlayerId: "n", result: "WHITE_WIN" },
  { whitePlayerId: "n", blackPlayerId: "e", result: "BLACK_WIN" },
] as const;

/**
 * The rounds as the query returns them for a type: individual types (Swiss,
 * round robin, WAM group games, knockout) hold `pairings`, the team types
 * board games under `teamPairings`.
 */
function roundsFor(type: string) {
  return NEWCOMER_GAMES.map((game, i) =>
    isTeamTournament(type)
      ? { roundNumber: i + 1, pairings: [], teamPairings: [{ boardPairings: [game] }] }
      : { roundNumber: i + 1, pairings: [game], teamPairings: [] },
  );
}

beforeEach(() => vi.clearAllMocks());

describe("loadOfficialDwzEvaluation", () => {
  it("reads every player and the DWZ export's rated rounds (no KO tiebreak sub-round)", async () => {
    findUnique.mockResolvedValue({
      dateFrom: new Date("2026-05-01"),
      dateTo: new Date("2026-05-05"),
      players,
      roundsList: [],
    } as never);
    await loadOfficialDwzEvaluation("t1", "botwinnik");
    const args = findUnique.mock.calls[0]![0] as { where: unknown; select: Record<string, unknown> };
    expect(args.where).toEqual({ id: "t1" });
    expect(args.select.roundsList).toBe(DWZ_RATED_ROUNDS);
    expect(DWZ_RATED_ROUNDS.where).toEqual({ status: "COMPLETED", koTiebreakStage: null });
    // Withdrawn players who played stay in the evaluation: no active filter.
    expect(args.select.players).toMatchObject({ orderBy: { startingRank: "asc" } });
    expect(args.select.players).not.toHaveProperty("where");
  });

  it.each(TOURNAMENT_TYPES)("%s: evaluates the games of its rounds", async (type) => {
    findUnique.mockResolvedValue({
      dateFrom: new Date("2026-05-01"),
      dateTo: new Date("2026-05-05"),
      players,
      roundsList: roundsFor(type),
    } as never);
    const evaluation = await loadOfficialDwzEvaluation("t1", "botwinnik");
    const newcomer = evaluation!.rows.find((r) => r.playerId === "n");
    expect(newcomer).toMatchObject({ newRating: 790, games: 5, points: 0.5 });
    expect(evaluation!.rows).toHaveLength(6);
  });

  it("a pipeline's stages are one continuous list (qualifier, Stichkampf, bracket)", async () => {
    // Rounds 1–3 Swiss, round 4 a Stichkampf, round 5 the bracket final.
    findUnique.mockResolvedValue({
      dateFrom: null,
      dateTo: new Date("2026-05-05"),
      players,
      roundsList: roundsFor("SWISS"),
    } as never);
    const evaluation = await loadOfficialDwzEvaluation("t1", "aljechin");
    expect(evaluation!.algorithm).toBe("aljechin");
    expect(evaluation!.rows.find((r) => r.playerId === "n")?.games).toBe(5);
  });

  it("returns null for an unknown tournament", async () => {
    findUnique.mockResolvedValue(null as never);
    expect(await loadOfficialDwzEvaluation("missing", "botwinnik")).toBeNull();
  });
});

describe("officialDwzReferenceDate", () => {
  // The preview's date (src/lib/dwz/loader.ts): the first day, else today —
  // so a player with a birth date always gets a real age, even without dates.
  it("is the tournament's first day", async () => {
    const { officialDwzReferenceDate } = await import("../load");
    const now = new Date("2026-12-13T10:00:00Z");
    expect(
      officialDwzReferenceDate({ dateFrom: new Date("2026-05-01"), dateTo: new Date("2026-05-05") }, now),
    ).toEqual(new Date("2026-05-01"));
  });

  it("without dates it is today, as for the preview (never a missing age)", async () => {
    const { officialDwzReferenceDate } = await import("../load");
    const now = new Date("2026-12-13T10:00:00Z");
    expect(officialDwzReferenceDate({ dateFrom: null, dateTo: null }, now)).toBe(now);
    expect(officialDwzReferenceDate({ dateFrom: null, dateTo: new Date("2026-05-05") }, now)).toBe(now);
  });
});
