import { test, expect } from "../../fixtures/base";
import { TournamentBuilder } from "../../data/tournament-builder";
import { generatePlayers } from "../../data/player-builder";
import { allWhiteWins, slotAWinsAllGames } from "../../data/result-generators";
import type { TournamentDriver, RoundData } from "../../drivers/tournament-driver";
/**
 * Generate a KO round and fetch its pairings.
 * The KO POST endpoint returns minimal data (no pairings),
 * so we must GET the round separately.
 */
async function generateKoRound(
  driver: TournamentDriver,
  tid: string
): Promise<RoundData> {
  const created = await driver.generateRound(tid);
  return driver.getRound(tid, created.roundNumber);
}

test.describe("Knockout — Public Page", () => {
  test("public tournament page renders for KO tournament", async ({
    driver,
  }) => {
    const config = new TournamentBuilder()
      .knockout()
      .withRounds(2)
      .withPublicSlug()
      .build();
    const tournament = await driver.createTournament(config);
    await driver.addPlayersBulk(tournament.id, generatePlayers(4));

    // Fetch public page — should return 200, not 500
    const res = await driver.rawRequest(
      "GET",
      `/public/tournaments/${tournament.publicSlug ?? tournament.id}`
    );
    expect(res.status).not.toBe(500);
  });
});

test.describe("Knockout — Export Guards", () => {
  // F-B6: the standings and crosstable are built for a knockout, ranked by
  // the bracket (they used to answer 400); F-C3: so is the progress table,
  // the bracket's own (it used to answer 400 too).
  test("F-B6 / F-C3: standings and progress Excel exports are built for KO tournaments", async ({
    driver,
  }) => {
    const config = new TournamentBuilder()
      .knockout()
      .withRounds(2)
      .build();
    const tournament = await driver.createTournament(config);
    await driver.addPlayersBulk(tournament.id, generatePlayers(4));

    for (const type of ["standings", "standings-2col", "crosstable", "progress"]) {
      const res = await driver.rawRequest(
        "GET",
        `/api/tournaments/${tournament.id}/export/excel?type=${type}`
      );
      expect(res.status, type).toBe(200);
      expect(res.headers["content-type"], type).toContain("spreadsheetml");
    }
  });
});

test.describe("Knockout — Single Elimination", () => {
  test("8-player bracket, 3 rounds to winner", async ({ driver }) => {
    const config = new TournamentBuilder()
      .knockout()
      .withRounds(3)
      .build();
    const tournament = await driver.createTournament(config);
    expect(tournament.type).toBe("KNOCKOUT");

    await driver.addPlayersBulk(tournament.id, generatePlayers(8));

    // Round 1: 4 matches (quarterfinals)
    const r1 = await generateKoRound(driver, tournament.id);
    const r1Real = r1.pairings!.filter((p) => p.blackPlayerId);
    expect(r1Real).toHaveLength(4);

    await driver.submitResults(tournament.id, 1, allWhiteWins(r1.pairings!));

    // Round 2: 2 matches (semifinals)
    const r2 = await generateKoRound(driver, tournament.id);
    const r2Real = r2.pairings!.filter((p) => p.blackPlayerId);
    expect(r2Real).toHaveLength(2);

    await driver.submitResults(tournament.id, 2, allWhiteWins(r2.pairings!));

    // Round 3: 1 match (final)
    const r3 = await generateKoRound(driver, tournament.id);
    const r3Real = r3.pairings!.filter((p) => p.blackPlayerId);
    expect(r3Real).toHaveLength(1);

    await driver.submitResults(tournament.id, 3, allWhiteWins(r3.pairings!));

    // driver.getStandings() must work for KO tournaments (bug: was returning undefined)
    const standings = await driver.getStandings(tournament.id);
    expect(standings).toBeDefined();
    // Every entrant, the champion included before the bracket is closed (altbach-day FINDING-30).
    expect(standings.length).toBe(8);
    expect(standings.map((s) => s.rank)).toEqual([1, 2, 3, 3, 5, 5, 5, 5]);
    // KO standings should be sorted by rank
    for (let i = 1; i < standings.length; i++) {
      expect(standings[i].rank).toBeGreaterThanOrEqual(standings[i - 1].rank);
    }
  });

  test("6-player bracket — bye handling", async ({ driver }) => {
    const config = new TournamentBuilder()
      .knockout()
      .withRounds(3)
      .build();
    const tournament = await driver.createTournament(config);

    await driver.addPlayersBulk(tournament.id, generatePlayers(6));

    // Round 1: 8-slot bracket with 6 players → 2 byes + 2 real matches
    const r1 = await generateKoRound(driver, tournament.id);
    const r1Real = r1.pairings!.filter((p) => p.blackPlayerId);
    const r1Byes = r1.pairings!.filter((p) => !p.blackPlayerId);

    expect(r1Real).toHaveLength(2);
    expect(r1Byes).toHaveLength(2);

    await driver.submitResults(tournament.id, 1, allWhiteWins(r1.pairings!));

    // Round 2: 4 players remain → 2 matches (semifinals)
    const r2 = await generateKoRound(driver, tournament.id);
    const r2Real = r2.pairings!.filter((p) => p.blackPlayerId);
    expect(r2Real).toHaveLength(2);

    await driver.submitResults(tournament.id, 2, allWhiteWins(r2.pairings!));

    // Round 3: final
    const r3 = await generateKoRound(driver, tournament.id);
    const r3Real = r3.pairings!.filter((p) => p.blackPlayerId);
    expect(r3Real).toHaveLength(1);

    await driver.submitResults(tournament.id, 3, allWhiteWins(r3.pairings!));

    const standings = await driver.getStandings(tournament.id);
    expect(standings).toBeDefined();
    expect(standings.length).toBeGreaterThan(0);
  });

  test("multi-game matches (2 games per match)", async ({ driver }) => {
    const config = new TournamentBuilder()
      .knockout({ gamesPerMatch: 2 })
      .withRounds(2)
      .build();
    const tournament = await driver.createTournament(config);

    await driver.addPlayersBulk(tournament.id, generatePlayers(4));

    // Round 1: 2 bracket slots × 2 games = 4 pairings
    const r1 = await generateKoRound(driver, tournament.id);
    const r1Real = r1.pairings!.filter((p) => p.blackPlayerId);
    expect(r1Real).toHaveLength(4);

    // Each bracket slot should have 2 pairings
    const slots = new Set(r1Real.map((p) => (p as Record<string, unknown>).koBracketSlot));
    expect(slots.size).toBe(2);
    for (const slot of slots) {
      const slotPairings = r1Real.filter(
        (p) => (p as Record<string, unknown>).koBracketSlot === slot
      );
      expect(slotPairings).toHaveLength(2);
    }

    // `allWhiteWins` aggregates to a draw for `gamesPerMatch >= 2`: colors
    // alternate per game within a slot, so awarding every white-side wins
    // gives slot A game 1 and slot B game 2 — 1-1, tied. Use the slot-
    // aware helper so the SAME player (slot A) wins both games of each
    // multi-game match and the aggregate is decisive.
    await driver.submitResults(tournament.id, 1, slotAWinsAllGames(r1.pairings!));

    // Round 2: final — 1 slot × 2 games = 2 pairings
    const r2 = await generateKoRound(driver, tournament.id);
    const r2Real = r2.pairings!.filter((p) => p.blackPlayerId);
    expect(r2Real).toHaveLength(2);

    await driver.submitResults(tournament.id, 2, slotAWinsAllGames(r2.pairings!));

    const standings = await driver.getStandings(tournament.id);
    expect(standings).toBeDefined();
    expect(standings.length).toBeGreaterThan(0);
  });
});
