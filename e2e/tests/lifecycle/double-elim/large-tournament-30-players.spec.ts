import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { deTestRoster } from "../../../data/de-test-roster";
import type {
  TournamentDriver,
  RoundData,
  PairingData,
  ResultEntry,
} from "../../../drivers/tournament-driver";

interface RoundMeta extends RoundData {
  koBracketType?: string | null;
  koTiebreakStage?: string | null;
  koRoundIndex?: number | null;
}

async function dispatch(
  driver: TournamentDriver,
  tid: string,
): Promise<{ status: number; rounds: RoundMeta[] }> {
  const res = await driver.rawRequest("POST", `/api/tournaments/${tid}/rounds`);
  if (res.status === 200) return { status: 200, rounds: [] };
  if (res.status !== 201) return { status: res.status, rounds: [] };
  const list = Array.isArray(res.body)
    ? (res.body as Array<{ roundNumber: number }>)
    : [res.body as { roundNumber: number }];
  const rounds: RoundMeta[] = [];
  for (const r of list) rounds.push((await driver.getRound(tid, r.roundNumber)) as RoundMeta);
  return { status: 201, rounds };
}

function realPairings(round: RoundData): PairingData[] {
  return (round.pairings ?? []).filter((p) => p.blackPlayerId);
}

/**
 * Deterministic results: for every match, the player with the higher
 * starting rank (i.e. lower startingRank number, since seeded 1..N
 * descending by rating) wins. Ratings are stable across the whole
 * tournament so the bracket plays out identically every run.
 */
function higherSeedWins(
  pairings: PairingData[],
  rankByPlayerId: Map<string, number>,
): ResultEntry[] {
  return pairings
    .filter((p) => p.blackPlayerId)
    .map((p) => {
      const wRank = rankByPlayerId.get(p.whitePlayerId) ?? 999;
      const bRank = rankByPlayerId.get(p.blackPlayerId!) ?? 999;
      // Lower rank number = higher seed (better player).
      return {
        pairingId: p.id,
        result: wRank < bRank ? "WHITE_WIN" : "BLACK_WIN",
      };
    });
}

test.describe("DOUBLE_ELIMINATION — 30-player FIDE+DWZ roster", () => {
  test.setTimeout(120_000);

  test("plays to completion with realistic ratings; deterministic top seeds win", async ({
    driver,
  }) => {
    const config = new TournamentBuilder()
      .knockout({
        bracketFormat: "DOUBLE_ELIMINATION",
        seedingMethod: "BY_RATING",
        gamesPerMatch: 1,
      })
      .withRounds(8)
      .build();
    config.koTiebreakPolicy = "ARMAGEDDON";
    config.sortingDisplay = "INTERNATIONAL_RATING";
    const tournament = await driver.createTournament(config);
    expect(tournament.type).toBe("KNOCKOUT");

    // Use the 30-player FIDE+DWZ roster.
    await driver.addPlayersBulk(tournament.id, deTestRoster() as unknown as Record<string, unknown>[]);
    const players = await driver.getPlayers(tournament.id);
    expect(players).toHaveLength(30);

    // Build rank-by-id (after API resort, startingRank is 1..N by FIDE rating).
    const rankByPlayerId = new Map<string, number>();
    for (const p of players) rankByPlayerId.set(p.id, p.startingRank);

    // Top 2 seeds (Carlsen, Caruana) get byes in W-R1: 30 players → 32-slot
    // bracket → 2 byes for the highest-rated 2 seeds.
    const r1Created = await driver.generateRound(tournament.id);
    const r1 = (await driver.getRound(
      tournament.id,
      r1Created.roundNumber,
    )) as RoundMeta;
    const r1Real = realPairings(r1);
    const r1Byes = (r1.pairings ?? []).filter((p) => !p.blackPlayerId);
    expect(r1Real).toHaveLength(14);
    expect(r1Byes).toHaveLength(2);
    // Bye recipients are the top 2 by starting rank.
    const byeRanks = r1Byes.map((p) => rankByPlayerId.get(p.whitePlayerId) ?? 99).sort();
    expect(byeRanks).toEqual([1, 2]);

    await driver.submitResults(
      tournament.id,
      1,
      higherSeedWins(r1.pairings!, rankByPlayerId),
    );

    // Drive the tournament to completion. The dispatch loop is bounded
    // generously (32-slot DE has many phases in both brackets).
    let safety = 30;
    while (safety-- > 0) {
      const res = await dispatch(driver, tournament.id);
      if (res.status === 200) break;
      expect(res.status).toBe(201);
      for (const r of res.rounds) {
        if (realPairings(r).length === 0) continue;
        await driver.submitResults(
          tournament.id,
          r.roundNumber,
          higherSeedWins(r.pairings!, rankByPlayerId),
        );
      }
    }
    expect(safety).toBeGreaterThan(0);

    const t = await driver.getTournament(tournament.id);
    expect(t.status).toBe("COMPLETED");

    // Final standings: 30 entries, ordered by rank, no orphan players.
    const standings = await driver.getStandings(tournament.id);
    expect(standings).toBeDefined();
    expect(standings.length).toBeGreaterThan(0);
    const standingPlayerIds = new Set(
      standings.map((s) => s.playerId).filter(Boolean) as string[],
    );
    // Every roster player must have a final ranking row.
    for (const p of players) {
      expect(standingPlayerIds.has(p.id)).toBe(true);
    }
    // Standings sorted ascending by rank.
    for (let i = 1; i < standings.length; i++) {
      expect(standings[i].rank).toBeGreaterThanOrEqual(standings[i - 1].rank);
    }

    // Expectation: with deterministic "higher seed wins", Carlsen (rank 1)
    // is the W-bracket champion and meets Caruana (rank 2) — who would have
    // dropped only in the W-final, then run the L-bracket — in the grand
    // final. Carlsen wins.
    const carlsen = players.find((p) => p.startingRank === 1)!;
    expect(standings[0].playerId).toBe(carlsen.id);
  });
});
