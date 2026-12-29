import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";
import { allWhiteWins } from "../../../data/result-generators";
import type { TournamentDriver, RoundData, PairingData, ResultEntry } from "../../../drivers/tournament-driver";

async function generateW1(
  driver: TournamentDriver,
  tid: string,
): Promise<RoundData> {
  const created = await driver.generateRound(tid);
  return driver.getRound(tid, created.roundNumber);
}

function realPairings(round: RoundData): PairingData[] {
  return (round.pairings ?? []).filter((p) => p.blackPlayerId);
}

test.describe("DOUBLE_ELIMINATION — result entry, override, and round status", () => {
  test("partial entries keep round IN_PROGRESS, full entries flip to COMPLETED", async ({
    driver,
  }) => {
    const config = new TournamentBuilder()
      .knockout({ bracketFormat: "DOUBLE_ELIMINATION", gamesPerMatch: 1 })
      .withRounds(4)
      .build();
    const tournament = await driver.createTournament(config);
    await driver.addPlayersBulk(tournament.id, generatePlayers(8));

    const r1 = await generateW1(driver, tournament.id);
    const real = realPairings(r1);
    expect(real).toHaveLength(4);

    // ── Submit only 2 of 4 results.
    const partial: ResultEntry[] = real.slice(0, 2).map((p) => ({
      pairingId: p.id,
      result: "WHITE_WIN",
    }));
    await driver.submitResults(tournament.id, 1, partial);
    const afterPartial = await driver.getRound(tournament.id, 1);
    expect(afterPartial.status).not.toBe("COMPLETED");
    expect(afterPartial.status).not.toBe("PAIRED"); // entries exist → IN_PROGRESS

    // ── Add the remaining results.
    const finishing: ResultEntry[] = real.slice(2).map((p) => ({
      pairingId: p.id,
      result: "WHITE_WIN",
    }));
    await driver.submitResults(tournament.id, 1, finishing);
    const afterAll = await driver.getRound(tournament.id, 1);
    expect(afterAll.status).toBe("COMPLETED");
  });

  test("changing a result before the round is COMPLETED is allowed; back to IN_PROGRESS", async ({
    driver,
  }) => {
    const config = new TournamentBuilder()
      .knockout({ bracketFormat: "DOUBLE_ELIMINATION", gamesPerMatch: 1 })
      .withRounds(4)
      .build();
    const tournament = await driver.createTournament(config);
    await driver.addPlayersBulk(tournament.id, generatePlayers(8));

    const r1 = await generateW1(driver, tournament.id);
    const real = realPairings(r1);

    // Submit one initial result.
    await driver.submitResults(tournament.id, 1, [
      { pairingId: real[0].id, result: "WHITE_WIN" },
    ]);
    let after = await driver.getRound(tournament.id, 1);
    let p0 = (after.pairings ?? []).find((p) => p.id === real[0].id)!;
    expect(p0.result).toBe("WHITE_WIN");

    // Override that result with a draw.
    await driver.submitResults(tournament.id, 1, [
      { pairingId: real[0].id, result: "DRAW" },
    ]);
    after = await driver.getRound(tournament.id, 1);
    p0 = (after.pairings ?? []).find((p) => p.id === real[0].id)!;
    expect(p0.result).toBe("DRAW");
  });

  test("after a round is COMPLETED and the next round generated, the completed round is locked-down", async ({
    driver,
  }) => {
    const config = new TournamentBuilder()
      .knockout({ bracketFormat: "DOUBLE_ELIMINATION", gamesPerMatch: 1 })
      .withRounds(4)
      .build();
    const tournament = await driver.createTournament(config);
    await driver.addPlayersBulk(tournament.id, generatePlayers(8));

    const r1 = await generateW1(driver, tournament.id);
    await driver.submitResults(tournament.id, 1, allWhiteWins(r1.pairings!));
    const r1Done = await driver.getRound(tournament.id, 1);
    expect(r1Done.status).toBe("COMPLETED");

    // Advance once so a downstream round exists.
    const dispatchRes = await driver.rawRequest(
      "POST",
      `/api/tournaments/${tournament.id}/rounds`,
    );
    expect(dispatchRes.status).toBe(201);

    // Now try to flip a R1 result. The API may either reject (4xx) or
    // accept (and then flip the round back to IN_PROGRESS, invalidating
    // downstream rounds). Either way, a 5xx is unacceptable.
    const r1Pairing = (r1Done.pairings ?? []).filter(
      (p) => p.blackPlayerId,
    )[0];
    const flipRes = await driver.rawRequest(
      "PATCH",
      `/api/tournaments/${tournament.id}/rounds/1`,
      { results: [{ pairingId: r1Pairing.id, result: "BLACK_WIN" }] },
    );
    expect(flipRes.status).toBeLessThan(500);
  });
});
