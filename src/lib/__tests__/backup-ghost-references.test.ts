import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * Pins buildBackupJson's ghost-reference fallbacks (`?? 0` / `?? null`).
 * Pairings, board pairings, team members and forbidden pairs reference
 * players/teams by id; if a referenced row is missing from the include
 * (data drift, partial deletion), the export writes rank 0 rather than
 * crashing mid-backup — and rank 0 matches no real startingRank (they are
 * 1-based), so a later restore drops the ghost edge instead of mis-linking
 * it to a real player. The distinction pinned here: a BYE keeps
 * blackPlayerRank null; a GHOST white/home reference becomes 0.
 */

vi.mock("@/lib/db", () => ({
  db: {
    tournament: { findUnique: vi.fn() },
    tournamentBackup: { create: vi.fn() },
  },
}));

import { db } from "@/lib/db";
import { buildBackupJson } from "../backup";

const findUnique = vi.mocked(db.tournament.findUnique);

beforeEach(() => {
  vi.clearAllMocks();
});

function baseTournament(overrides: Record<string, unknown>) {
  return {
    name: "Ghost Test",
    type: "SWISS_TEAM",
    status: "IN_PROGRESS",
    rounds: 3,
    ratedFide: false,
    ratedNational: true,
    pointsForBye: 1,
    timeControlType: "STANDARD",
    players: [],
    teams: [],
    roundsList: [],
    tiebreakConfigs: [],
    categoryConfigs: [],
    roundSchedules: [],
    reportLayouts: [],
    forbiddenPairs: [],
    prizeConfigs: [],
    ...overrides,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any;
}

const player = (id: string, rank: number) => ({
  id,
  startingRank: rank,
  name: `P${rank}`,
  title: null, ratingNational: 0, ratingInternational: 0,
  ratingNationalAtStart: null, ratingInternationalAtStart: null,
  fideId: null, nationalId: null, birthDate: null, federation: null,
  sex: null, club: null, clubNumber: null, kFactor: null, group: null,
  type: null, boardNumberPair: null, rankCorrection: null, pointsAdd: null,
  active: true,
});

describe("buildBackupJson ghost references", () => {
  test("pairing referencing a deleted white player exports rank 0; a real BYE stays null", async () => {
    findUnique.mockResolvedValueOnce(
      baseTournament({
        type: "SWISS",
        players: [player("p1", 1)],
        roundsList: [
          {
            roundNumber: 1, status: "COMPLETED",
            koBracketType: null, koRoundIndex: null, koTiebreakStage: null,
            koParentRoundNumber: null, koManualResolutions: null, chess960Sp: null,
            pairings: [
              // ghost: white player row no longer exists
              { boardNumber: 1, whitePlayerId: "deleted", blackPlayerId: "p1",
                result: "BLACK_WIN", isManual: false, koBracketSlot: null,
                koMatchNumber: null, chess960Sp: null },
              // bye: blackPlayerId null by design
              { boardNumber: 2, whitePlayerId: "p1", blackPlayerId: null,
                result: "BYE", isManual: false, koBracketSlot: null,
                koMatchNumber: null, chess960Sp: null },
              // ghost on the black side WITH an id → null (id set but unresolvable)
              { boardNumber: 3, whitePlayerId: "p1", blackPlayerId: "gone",
                result: "WHITE_WIN", isManual: false, koBracketSlot: null,
                koMatchNumber: null, chess960Sp: null },
            ],
            teamPairings: [],
          },
        ],
      }),
    );

    const backup = await buildBackupJson("t1");
    const pairings = backup!.rounds[0].pairings;
    expect(pairings[0].whitePlayerRank).toBe(0);
    expect(pairings[0].blackPlayerRank).toBe(1);
    expect(pairings[1].whitePlayerRank).toBe(1);
    expect(pairings[1].blackPlayerRank).toBeNull();
    expect(pairings[2].blackPlayerRank).toBeNull();
    // rank 0 can never collide with a real player (startingRank is 1-based)
    expect(backup!.players.every((p) => (p.startingRank ?? 0) >= 1)).toBe(true);
  });

  test("team member and forbidden pair referencing missing players export rank 0 without crashing", async () => {
    findUnique.mockResolvedValueOnce(
      baseTournament({
        players: [player("p1", 1)],
        teams: [
          {
            id: "teamA", startingRank: 1, name: "Team A", shortName: null,
            members: [
              { boardNumber: 1, playerId: "p1" },
              { boardNumber: 2, playerId: "vanished" },
            ],
          },
        ],
        forbiddenPairs: [{ player1Id: "p1", player2Id: "vanished" }],
      }),
    );

    const backup = await buildBackupJson("t1");
    expect(backup!.teams[0].members).toEqual([
      { boardNumber: 1, playerRank: 1 },
      { boardNumber: 2, playerRank: 0 },
    ]);
    expect(backup!.forbiddenPairs).toEqual([{ player1Rank: 1, player2Rank: 0 }]);
  });

  test("team pairing referencing a deleted team exports homeTeamRank 0; missing away team WITH id → null", async () => {
    findUnique.mockResolvedValueOnce(
      baseTournament({
        teams: [
          { id: "teamA", startingRank: 1, name: "Team A", shortName: null, members: [] },
        ],
        roundsList: [
          {
            roundNumber: 1, status: "COMPLETED",
            koBracketType: null, koRoundIndex: null, koTiebreakStage: null,
            koParentRoundNumber: null, koManualResolutions: null, chess960Sp: null,
            pairings: [],
            teamPairings: [
              { homeTeamId: "deleted-team", awayTeamId: "teamA",
                homeScore: 0, awayScore: 4, isForfeit: false,
                koBracketSlot: null, koMatchNumber: null, boardPairings: [] },
              { homeTeamId: "teamA", awayTeamId: "also-deleted",
                homeScore: 4, awayScore: 0, isForfeit: false,
                koBracketSlot: null, koMatchNumber: null, boardPairings: [] },
            ],
          },
        ],
      }),
    );

    const backup = await buildBackupJson("t1");
    const tps = backup!.rounds[0].teamPairings;
    expect(tps[0].homeTeamRank).toBe(0);
    expect(tps[0].awayTeamRank).toBe(1);
    expect(tps[1].homeTeamRank).toBe(1);
    expect(tps[1].awayTeamRank).toBeNull();
  });
});
