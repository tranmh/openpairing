import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";
import type {
  TournamentDriver,
  RoundData,
  PairingData,
  ResultEntry,
} from "../../../drivers/tournament-driver";

async function generateW1(
  driver: TournamentDriver,
  tid: string,
): Promise<RoundData> {
  const created = await driver.generateRound(tid);
  return driver.getRound(tid, created.roundNumber);
}

interface PairingShape extends PairingData {
  koBracketSlot: number | null;
  koMatchNumber: number | null;
}

function realPairings(round: RoundData): PairingShape[] {
  return ((round.pairings ?? []) as unknown as PairingShape[]).filter(
    (p) => p.blackPlayerId,
  );
}

test.describe("DOUBLE_ELIMINATION — multi-game match decided early", () => {
  test("5-game match: 3-0 lead after game 3 closes the round, games 4-5 stay NOT_PLAYED", async ({
    driver,
  }) => {
    const config = new TournamentBuilder()
      .knockout({
        bracketFormat: "DOUBLE_ELIMINATION",
        gamesPerMatch: 5,
      })
      .withRounds(4)
      .build();
    // FIDE_FULL keeps the policy chain available, but we won't trigger a
    // tiebreak here — every match resolves in 3 games. Force the policy
    // explicitly so the underlying tournament has a non-MANUAL chain.
    config.koTiebreakPolicy = "FIDE_FULL";
    const tournament = await driver.createTournament(config);
    await driver.addPlayersBulk(tournament.id, generatePlayers(8));

    const r1 = await generateW1(driver, tournament.id);
    const all = realPairings(r1);
    // 4 slots × 5 games = 20 rows.
    expect(all).toHaveLength(20);

    // Each slot's white-of-game-1 wins games 1-3, games 4-5 stay
    // unplayed (NOT_PLAYED). With per-player aggregation, that's 3-0
    // for the player who's anchored as "white of game 1", which exceeds
    // the 2 games remaining → match-decided.
    const bySlot = new Map<number, PairingShape[]>();
    for (const p of all) {
      const slot = p.koBracketSlot ?? 0;
      if (!bySlot.has(slot)) bySlot.set(slot, []);
      bySlot.get(slot)!.push(p);
    }

    const results: ResultEntry[] = [];
    for (const [, games] of bySlot) {
      games.sort((a, b) => (a.koMatchNumber ?? 0) - (b.koMatchNumber ?? 0));
      const playerA = games[0].whitePlayerId; // anchor (game-1 white)
      for (let g = 0; g < 3; g++) {
        // game 1: A is white → WHITE_WIN (A scores)
        // game 2: A is black → BLACK_WIN (A scores)
        // game 3: A is white → WHITE_WIN
        const aIsWhite = games[g].whitePlayerId === playerA;
        results.push({
          pairingId: games[g].id,
          result: aIsWhite ? "WHITE_WIN" : "BLACK_WIN",
        });
      }
      // games 4-5 left as NOT_PLAYED on purpose.
    }

    await driver.submitResults(tournament.id, 1, results);

    const after = await driver.getRound(tournament.id, 1);
    expect(after.status).toBe("COMPLETED");

    // Verify games 4-5 really did stay NOT_PLAYED (no auto-fill).
    const stillUnplayed = (after.pairings ?? []).filter(
      (p) => p.result === "NOT_PLAYED" && p.blackPlayerId,
    );
    // 4 slots × 2 unplayed games = 8 rows still NOT_PLAYED.
    expect(stillUnplayed).toHaveLength(8);

    // Advancement should still go through cleanly: dispatch produces W-R2.
    const dispatchRes = await driver.rawRequest(
      "POST",
      `/api/tournaments/${tournament.id}/rounds`,
    );
    expect(dispatchRes.status).toBe(201);
  });

  test("5-game match: 2.5-0.5 after game 3 keeps the round IN_PROGRESS (lead = remaining)", async ({
    driver,
  }) => {
    // Sanity counterpart: ensure we don't aggressively close rounds when
    // the trailing player can still tie. Lead 2 with 2 games left →
    // ongoing.
    const config = new TournamentBuilder()
      .knockout({
        bracketFormat: "DOUBLE_ELIMINATION",
        gamesPerMatch: 5,
      })
      .withRounds(4)
      .build();
    config.koTiebreakPolicy = "FIDE_FULL";
    const tournament = await driver.createTournament(config);
    await driver.addPlayersBulk(tournament.id, generatePlayers(8));

    const r1 = await generateW1(driver, tournament.id);
    const all = realPairings(r1);

    const bySlot = new Map<number, PairingShape[]>();
    for (const p of all) {
      const slot = p.koBracketSlot ?? 0;
      if (!bySlot.has(slot)) bySlot.set(slot, []);
      bySlot.get(slot)!.push(p);
    }

    const results: ResultEntry[] = [];
    for (const [, games] of bySlot) {
      games.sort((a, b) => (a.koMatchNumber ?? 0) - (b.koMatchNumber ?? 0));
      const playerA = games[0].whitePlayerId;
      // game 1: A wins, game 2: A wins, game 3: DRAW → A 2.5, B 0.5.
      const g1 = games[0].whitePlayerId === playerA ? "WHITE_WIN" : "BLACK_WIN";
      const g2 = games[1].whitePlayerId === playerA ? "WHITE_WIN" : "BLACK_WIN";
      results.push({ pairingId: games[0].id, result: g1 });
      results.push({ pairingId: games[1].id, result: g2 });
      results.push({ pairingId: games[2].id, result: "DRAW" });
    }

    await driver.submitResults(tournament.id, 1, results);

    const after = await driver.getRound(tournament.id, 1);
    // Lead is 2; remaining is 2; trailer can still draw 2.5-2.5 → not
    // decided. Round must NOT be COMPLETED.
    expect(after.status).not.toBe("COMPLETED");
  });
});
