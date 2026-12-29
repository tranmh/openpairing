import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";
import type { TournamentDriver, RoundData } from "../../../drivers/tournament-driver";

/**
 * Generate W-R1 and return the freshly hydrated round (POST returns
 * minimal payload — must GET to see pairings).
 */
async function generateW1(
  driver: TournamentDriver,
  tid: string,
): Promise<RoundData> {
  const created = await driver.generateRound(tid);
  return driver.getRound(tid, created.roundNumber);
}

interface PairingShape {
  id: string;
  whitePlayerId: string;
  blackPlayerId: string | null;
  result: string;
  koBracketSlot?: number | null;
  koMatchNumber?: number | null;
  boardNumber: number;
}

function pairingsOf(round: RoundData): PairingShape[] {
  return (round.pairings ?? []) as unknown as PairingShape[];
}

test.describe("DOUBLE_ELIMINATION — bracket construction", () => {
  test("32 players: W-R1 has exactly 16 matches, no byes", async ({
    driver,
  }) => {
    const config = new TournamentBuilder()
      .knockout({ bracketFormat: "DOUBLE_ELIMINATION" })
      .withRounds(6)
      .build();
    const tournament = await driver.createTournament(config);
    await driver.addPlayersBulk(tournament.id, generatePlayers(32));

    const r1 = await generateW1(driver, tournament.id);
    const all = pairingsOf(r1);

    // 32 = 2^5, perfect bracket → all real matches, no byes.
    const real = all.filter((p) => p.blackPlayerId);
    const byes = all.filter((p) => !p.blackPlayerId);
    expect(real).toHaveLength(16);
    expect(byes).toHaveLength(0);

    // Every pairing has koBracketSlot set in the W-bracket.
    for (const p of real) {
      expect(p.koBracketSlot).toBeGreaterThan(0);
      expect(p.koMatchNumber).toBe(1);
    }

    // Slots cover the whole bracket: 1..16 each appear exactly once
    // (single game per match → one row per slot).
    const slotSet = new Set(real.map((p) => p.koBracketSlot));
    expect(slotSet.size).toBe(16);
  });

  test("30 players: top 2 seeds get byes; 14 matches + 2 bye rows", async ({
    driver,
  }) => {
    const config = new TournamentBuilder()
      .knockout({ bracketFormat: "DOUBLE_ELIMINATION" })
      .withRounds(6)
      .build();
    const tournament = await driver.createTournament(config);
    // Default rating spread: index 1=2400 desc by 25 → seed 1 has highest rating.
    await driver.addPlayersBulk(tournament.id, generatePlayers(30));

    const players = await driver.getPlayers(tournament.id);
    // After API resort, players are by startingRank ascending. Seed 1 = top.
    const top2Ids = new Set([players[0].id, players[1].id]);

    const r1 = await generateW1(driver, tournament.id);
    const all = pairingsOf(r1);
    const real = all.filter((p) => p.blackPlayerId);
    const byes = all.filter((p) => !p.blackPlayerId);

    expect(real).toHaveLength(14);
    expect(byes).toHaveLength(2);

    // Byes go to the top 2 seeds.
    for (const bye of byes) {
      expect(top2Ids.has(bye.whitePlayerId)).toBe(true);
    }
  });

  test("24 players: top 8 seeds get byes; 8 matches + 8 bye rows", async ({
    driver,
  }) => {
    const config = new TournamentBuilder()
      .knockout({ bracketFormat: "DOUBLE_ELIMINATION" })
      .withRounds(6)
      .build();
    const tournament = await driver.createTournament(config);
    await driver.addPlayersBulk(tournament.id, generatePlayers(24));

    const players = await driver.getPlayers(tournament.id);
    const top8Ids = new Set(players.slice(0, 8).map((p) => p.id));

    const r1 = await generateW1(driver, tournament.id);
    const real = pairingsOf(r1).filter((p) => p.blackPlayerId);
    const byes = pairingsOf(r1).filter((p) => !p.blackPlayerId);

    expect(real).toHaveLength(8);
    expect(byes).toHaveLength(8);
    for (const bye of byes) {
      expect(top8Ids.has(bye.whitePlayerId)).toBe(true);
    }
  });

  test("5 players: bracket size 8 → 1 match + 3 byes", async ({ driver }) => {
    const config = new TournamentBuilder()
      .knockout({ bracketFormat: "DOUBLE_ELIMINATION" })
      .withRounds(4)
      .build();
    const tournament = await driver.createTournament(config);
    await driver.addPlayersBulk(tournament.id, generatePlayers(5));

    const r1 = await generateW1(driver, tournament.id);
    const real = pairingsOf(r1).filter((p) => p.blackPlayerId);
    const byes = pairingsOf(r1).filter((p) => !p.blackPlayerId);

    // 5 players → 8-slot bracket → 3 byes in W-R1 (top 3 seeds advance).
    expect(real).toHaveLength(1);
    expect(byes).toHaveLength(3);
  });

  test("8 players: koMatchNumber is 1 for every R1 pairing (single-game)", async ({
    driver,
  }) => {
    const config = new TournamentBuilder()
      .knockout({ bracketFormat: "DOUBLE_ELIMINATION", gamesPerMatch: 1 })
      .withRounds(4)
      .build();
    const tournament = await driver.createTournament(config);
    await driver.addPlayersBulk(tournament.id, generatePlayers(8));

    const r1 = await generateW1(driver, tournament.id);
    const real = pairingsOf(r1).filter((p) => p.blackPlayerId);
    expect(real).toHaveLength(4);
    for (const p of real) expect(p.koMatchNumber).toBe(1);

    // Each match has unique koBracketSlot, slots are 1..4 covering the whole R1 layout.
    const slots = real.map((p) => p.koBracketSlot).sort((a, b) => (a ?? 0) - (b ?? 0));
    expect(slots).toEqual([1, 2, 3, 4]);
  });

  test("8 players, koGamesPerMatch=3: each slot has 3 pairings with alternating colors", async ({
    driver,
  }) => {
    const config = new TournamentBuilder()
      .knockout({ bracketFormat: "DOUBLE_ELIMINATION", gamesPerMatch: 3 })
      .withRounds(4)
      .build();
    const tournament = await driver.createTournament(config);
    await driver.addPlayersBulk(tournament.id, generatePlayers(8));

    const r1 = await generateW1(driver, tournament.id);
    const real = pairingsOf(r1).filter((p) => p.blackPlayerId);
    // 4 slots × 3 games each = 12 rows.
    expect(real).toHaveLength(12);

    const bySlot = new Map<number, PairingShape[]>();
    for (const p of real) {
      const s = p.koBracketSlot ?? 0;
      if (!bySlot.has(s)) bySlot.set(s, []);
      bySlot.get(s)!.push(p);
    }
    expect(bySlot.size).toBe(4);

    for (const [, games] of bySlot) {
      games.sort((a, b) => (a.koMatchNumber ?? 0) - (b.koMatchNumber ?? 0));
      expect(games.map((g) => g.koMatchNumber)).toEqual([1, 2, 3]);
      // Game 1 white === game 2 black === game 3 white
      expect(games[0].whitePlayerId).toBe(games[1].blackPlayerId);
      expect(games[0].blackPlayerId).toBe(games[1].whitePlayerId);
      expect(games[2].whitePlayerId).toBe(games[0].whitePlayerId);
    }
  });
});
