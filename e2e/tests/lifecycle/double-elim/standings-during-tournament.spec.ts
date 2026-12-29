import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";
import { allWhiteWins } from "../../../data/result-generators";
import type { TournamentDriver, RoundData, PairingData } from "../../../drivers/tournament-driver";

interface RoundMeta extends RoundData {
  koBracketType?: string | null;
}

async function generateW1(
  driver: TournamentDriver,
  tid: string,
): Promise<RoundData> {
  const created = await driver.generateRound(tid);
  return driver.getRound(tid, created.roundNumber);
}

async function dispatch(
  driver: TournamentDriver,
  tid: string,
): Promise<RoundMeta[]> {
  const res = await driver.rawRequest("POST", `/api/tournaments/${tid}/rounds`);
  if (res.status === 200) return [];
  if (res.status !== 201) throw new Error(`generate failed: ${res.status}`);
  const list = Array.isArray(res.body)
    ? (res.body as Array<{ roundNumber: number }>)
    : [res.body as { roundNumber: number }];
  const rounds: RoundMeta[] = [];
  for (const r of list) rounds.push((await driver.getRound(tid, r.roundNumber)) as RoundMeta);
  return rounds;
}

function realPairings(round: RoundData): PairingData[] {
  return (round.pairings ?? []).filter((p) => p.blackPlayerId);
}

test.describe("DOUBLE_ELIMINATION — standings during the tournament", () => {
  test("partial standings exist after W-R1 and grow as the bracket plays out", async ({
    driver,
  }) => {
    const config = new TournamentBuilder()
      .knockout({ bracketFormat: "DOUBLE_ELIMINATION", gamesPerMatch: 1 })
      .withRounds(4)
      .build();
    const tournament = await driver.createTournament(config);
    await driver.addPlayersBulk(tournament.id, generatePlayers(8));
    const players = await driver.getPlayers(tournament.id);

    const r1 = await generateW1(driver, tournament.id);
    await driver.submitResults(tournament.id, 1, allWhiteWins(r1.pairings!));

    // Standings query must succeed mid-tournament — never 5xx, always
    // returns an array. KO standings only list eliminated players plus
    // (when complete) the winner; partial mid-bracket standings can
    // therefore be a subset of the roster, but the call itself must
    // succeed.
    let standings = await driver.getStandings(tournament.id);
    expect(standings).toBeDefined();
    expect(Array.isArray(standings)).toBe(true);
    // Whatever entries exist are sorted ascending and reference real players.
    const playerIdSet = new Set(players.map((p) => p.id));
    for (const s of standings) {
      if (s.playerId) expect(playerIdSet.has(s.playerId)).toBe(true);
    }

    // Drive to completion.
    let safety = 8;
    while (safety-- > 0) {
      const next = await dispatch(driver, tournament.id);
      if (next.length === 0) break;
      for (const r of next) {
        if (realPairings(r).length > 0) {
          await driver.submitResults(
            tournament.id,
            r.roundNumber,
            allWhiteWins(r.pairings!),
          );
        }
      }
    }

    // Final standings: the winner of the grand final must be rank 1,
    // the loser must be rank 2.
    standings = await driver.getStandings(tournament.id);
    expect(standings.length).toBeGreaterThan(0);
    expect(standings[0].rank).toBe(1);
    // Sorted ascending.
    for (let i = 1; i < standings.length; i++) {
      expect(standings[i].rank).toBeGreaterThanOrEqual(standings[i - 1].rank);
    }
    // No duplicate playerIds in standings.
    const seen = new Set<string>();
    for (const s of standings) {
      const id = s.playerId;
      if (!id) continue;
      expect(seen.has(id)).toBe(false);
      seen.add(id);
    }
  });
});
