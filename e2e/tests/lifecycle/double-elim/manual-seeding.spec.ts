import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";
import type { TournamentDriver, RoundData, PairingData } from "../../../drivers/tournament-driver";

async function generateW1(
  driver: TournamentDriver,
  tid: string,
  opts: { force?: boolean } = {},
): Promise<RoundData> {
  // The pre-R1 sort check 409s when participants aren't rating-descending.
  // MANUAL seeding deliberately violates that order, so callers pass force=1.
  if (opts.force) {
    const res = await driver.rawRequest(
      "POST",
      `/api/tournaments/${tid}/rounds?force=1`,
    );
    if (res.status !== 201) {
      throw new Error(`generate failed: ${res.status} ${JSON.stringify(res.body)}`);
    }
    const created = res.body as { roundNumber: number };
    return driver.getRound(tid, created.roundNumber);
  }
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

test.describe("DOUBLE_ELIMINATION — MANUAL seeding", () => {
  test("custom seeding via PATCH /players/seeding drives W-R1 bracket order", async ({
    driver,
  }) => {
    const config = new TournamentBuilder()
      .knockout({
        bracketFormat: "DOUBLE_ELIMINATION",
        seedingMethod: "MANUAL",
        gamesPerMatch: 1,
      })
      .withRounds(4)
      .build();
    const tournament = await driver.createTournament(config);
    await driver.addPlayersBulk(tournament.id, generatePlayers(8));

    let players = await driver.getPlayers(tournament.id);
    expect(players).toHaveLength(8);

    // Reverse the default order: lowest-rated first, highest-rated last.
    const reversed = [...players].reverse().map((p) => p.id);
    const patchRes = await driver.rawRequest(
      "PATCH",
      `/api/tournaments/${tournament.id}/players/seeding`,
      { playerIds: reversed },
    );
    expect(patchRes.status).toBe(200);

    // Refetch — startingRank should now follow the manual order.
    players = await driver.getPlayers(tournament.id);
    expect(players[0].id).toBe(reversed[0]);
    expect(players[1].id).toBe(reversed[1]);

    // Generate W-R1; with 8 players and standard bracket seeding (1v8,
    // 4v5, 2v7, 3v6) the playerIds should map by rank: rank-1 vs rank-8,
    // rank-4 vs rank-5, rank-2 vs rank-7, rank-3 vs rank-6.
    // Force=1 bypasses the rating-sort preflight that would otherwise 409
    // because MANUAL seeding intentionally diverges from rating order.
    const r1 = await generateW1(driver, tournament.id, { force: true });
    const real = realPairings(r1);
    expect(real).toHaveLength(4);

    const rankById = new Map<string, number>(
      players.map((p) => [p.id, p.startingRank]),
    );
    const matchups = real
      .map((p) => {
        const wr = rankById.get(p.whitePlayerId)!;
        const br = rankById.get(p.blackPlayerId!)!;
        return [Math.min(wr, br), Math.max(wr, br)] as const;
      })
      .sort((a, b) => a[0] - b[0]);
    expect(matchups).toEqual([
      [1, 8],
      [2, 7],
      [3, 6],
      [4, 5],
    ]);
  });

  test("manual seeding endpoint refuses non-MANUAL tournaments", async ({
    driver,
  }) => {
    const config = new TournamentBuilder()
      .knockout({
        bracketFormat: "DOUBLE_ELIMINATION",
        seedingMethod: "BY_RATING",
        gamesPerMatch: 1,
      })
      .withRounds(2)
      .build();
    const tournament = await driver.createTournament(config);
    await driver.addPlayersBulk(tournament.id, generatePlayers(4));
    const players = await driver.getPlayers(tournament.id);

    const res = await driver.rawRequest(
      "PATCH",
      `/api/tournaments/${tournament.id}/players/seeding`,
      { playerIds: players.map((p) => p.id) },
    );
    expect(res.status).toBe(400);
  });
});
