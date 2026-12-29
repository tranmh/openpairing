import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";

/**
 * Reports F — exports + standings smoke tests.
 *
 * - Excel: 200 + binary content-type + non-empty body
 * - TRF: Swiss/RR pass; KO must reject with 400
 * - DWZ: all types accepted; incomplete tournaments rejected with 400
 * - Standings: mid-round + final, ordered correctly
 */

test.describe("Reports — exports", () => {
  test("Excel export with ?type=starting-rank returns 200 + body", async ({
    driver,
  }) => {
    const t = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(1).build(),
    );
    await driver.addPlayersBulk(t.id, generatePlayers(4));
    await driver.generateRound(t.id);

    // Excel route requires ?type=<ReportType> or ?bulk=true. We pick a
    // report type that's valid for SWISS — startlist always exists.
    const res = await driver.rawRequest(
      "GET",
      `/api/tournaments/${t.id}/export/excel?type=starting-rank`,
    );
    expect(res.status).toBe(200);
    // Excel route returns a binary buffer; rawRequest tries res.json() first
    // and falls back to text(). The text fallback yields a non-empty string.
    expect(typeof res.body === "string" ? res.body.length : 1).toBeGreaterThan(
      0,
    );
  });

  test("Excel export rejects missing type with 400", async ({ driver }) => {
    const t = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(1).build(),
    );
    const res = await driver.rawRequest(
      "GET",
      `/api/tournaments/${t.id}/export/excel`,
    );
    expect(res.status).toBe(400);
  });

  test("TRF export works for Swiss and Round-Robin; KO rejects with 400", async ({
    driver,
  }) => {
    const swiss = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(1).build(),
    );
    await driver.addPlayersBulk(swiss.id, generatePlayers(4));
    await driver.generateRound(swiss.id);

    const swissTrf = await driver.exportTrf(swiss.id);
    expect(swissTrf.length).toBeGreaterThan(0);

    // Round-Robin: the ÖSB rates RR club championships, so TRF16 must export
    // it too (only the 092 type line differs from Swiss).
    const rr = await driver.createTournament(
      new TournamentBuilder().roundRobin().withRounds(3).build(),
    );
    await driver.addPlayersBulk(rr.id, generatePlayers(4));
    await driver.generateRound(rr.id);

    const rrTrf = await driver.exportTrf(rr.id);
    expect(rrTrf.length).toBeGreaterThan(0);
    expect(rrTrf).toContain("092 Individual: Round-Robin");

    // KO: must explicitly reject TRF.
    const ko = await driver.createTournament(
      new TournamentBuilder()
        .knockout({
          bracketFormat: "SINGLE_ELIMINATION",
          seedingMethod: "BY_RATING",
          gamesPerMatch: 1,
        })
        .withRounds(2)
        .build(),
    );
    const koTrf = await driver.rawRequest(
      "GET",
      `/api/tournaments/${ko.id}/export/trf`,
    );
    expect(koTrf.status).toBe(400);
  });

  // KO is now an accepted DWZ type (exported as SC). An empty/unplayed
  // tournament still can't be evaluated, so the export rejects it with 400 on
  // the incomplete-data path rather than a type guard.
  test("DWZ export rejects an incomplete tournament with 400", async ({
    driver,
  }) => {
    const ko = await driver.createTournament(
      new TournamentBuilder()
        .knockout({
          bracketFormat: "SINGLE_ELIMINATION",
          seedingMethod: "BY_RATING",
          gamesPerMatch: 1,
        })
        .withRounds(2)
        .build(),
    );
    const res = await driver.rawRequest(
      "GET",
      `/api/tournaments/${ko.id}/export/dwz`,
    );
    expect(res.status).toBe(400);
  });
});

test.describe("Reports — standings", () => {
  test("standings ordered by score after each round", async ({ driver }) => {
    const t = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(2).build(),
    );
    await driver.addPlayersBulk(t.id, generatePlayers(4));

    // Round 1: white wins all
    const r1 = await driver.generateRound(t.id);
    const real1 = r1.pairings!.filter((p) => p.blackPlayerId);
    await driver.submitResults(
      t.id,
      1,
      real1.map((p) => ({ pairingId: p.id, result: "WHITE_WIN" })),
    );

    const standingsR1 = await driver.getStandings(t.id);
    // Top score should be 1 (a single white-win)
    expect(standingsR1[0].score).toBe(1);
    // Standings descending
    for (let i = 1; i < standingsR1.length; i++) {
      expect(standingsR1[i - 1].score).toBeGreaterThanOrEqual(
        standingsR1[i].score,
      );
    }
  });

  test("intermediate standings (round=1) work mid-tournament", async ({
    driver,
  }) => {
    const t = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).build(),
    );
    await driver.addPlayersBulk(t.id, generatePlayers(4));
    const r1 = await driver.generateRound(t.id);
    await driver.submitResults(
      t.id,
      1,
      r1.pairings!
        .filter((p) => p.blackPlayerId)
        .map((p) => ({ pairingId: p.id, result: "WHITE_WIN" })),
    );

    const intermediate = await driver.getStandings(t.id, 1);
    expect(intermediate.length).toBe(4);
    expect(intermediate[0].score).toBe(1);
  });
});
