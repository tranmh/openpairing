import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";
import { allWhiteWins } from "../../../data/result-generators";

/**
 * Arbiter report: "In der Paarungsliste sollten die aktuellen Punkte stehen,
 * spätestens wenn man in manuelle Paarungen oder manuelle Änderungen geht."
 *
 * The round GET that feeds the dashboard pairing list (and its manual-pairing
 * editor) carries `scoresBefore`: playerId → points taken INTO the round, i.e.
 * the standings score after round n-1. Round 1 has an empty map.
 */
test.describe("Round GET — scoresBefore for the arbiter pairing list", () => {
  test("round 1 is empty, round 2 carries each player's round-1 score", async ({ driver }) => {
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(5).build(),
    );
    await driver.addPlayersBulk(tournament.id, generatePlayers(6));

    await driver.generateRound(tournament.id);
    const round1 = await driver.rawRequest("GET", `/api/tournaments/${tournament.id}/rounds/1`);
    expect(round1.status).toBe(200);
    expect((round1.body as { scoresBefore?: unknown }).scoresBefore).toEqual({});

    const pairings = await driver.getPairings(tournament.id, 1);
    await driver.submitResults(tournament.id, 1, allWhiteWins(pairings));
    await driver.generateRound(tournament.id);

    const round2 = await driver.rawRequest("GET", `/api/tournaments/${tournament.id}/rounds/2`);
    expect(round2.status).toBe(200);
    const scores = (round2.body as { scoresBefore: Record<string, number> }).scoresBefore;
    expect(Object.keys(scores)).toHaveLength(6);
    for (const p of pairings) {
      expect(scores[p.whitePlayerId]).toBe(1);
      if (p.blackPlayerId) expect(scores[p.blackPlayerId]).toBe(0);
    }
    expect((round2.body as { teamScoresBefore?: unknown }).teamScoresBefore).toBeUndefined();
  });
});
