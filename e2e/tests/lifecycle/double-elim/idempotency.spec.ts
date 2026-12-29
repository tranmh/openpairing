import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";
import { allWhiteWins } from "../../../data/result-generators";

test.describe("DOUBLE_ELIMINATION — idempotency / double-dispatch protection", () => {
  test("POST /rounds when no completed round exists 4xx, never 5xx", async ({
    driver,
  }) => {
    const config = new TournamentBuilder()
      .knockout({ bracketFormat: "DOUBLE_ELIMINATION", gamesPerMatch: 1 })
      .withRounds(4)
      .build();
    const tournament = await driver.createTournament(config);
    await driver.addPlayersBulk(tournament.id, generatePlayers(8));

    // Generate R1 (succeeds).
    const r1 = await driver.rawRequest(
      "POST",
      `/api/tournaments/${tournament.id}/rounds`,
    );
    expect(r1.status).toBe(201);

    // Try to generate again BEFORE submitting any results — must 4xx, not 5xx.
    const r2 = await driver.rawRequest(
      "POST",
      `/api/tournaments/${tournament.id}/rounds`,
    );
    expect(r2.status).toBeGreaterThanOrEqual(400);
    expect(r2.status).toBeLessThan(500);
  });

  test("POST /rounds when the latest round is COMPLETED but no advance results would be produced 4xx, never 5xx", async ({
    driver,
  }) => {
    // Reaching the case "every match COMPLETED but dispatcher decides no
    // round to create" is brittle to set up — instead, exercise the
    // legitimate idempotent flow: complete R1, dispatch once (creates
    // W-R2 + L-R1), dispatch again immediately. Since the latest WINNER
    // round is still PAIRED (just-created), we expect 4xx, never 500.
    const config = new TournamentBuilder()
      .knockout({ bracketFormat: "DOUBLE_ELIMINATION", gamesPerMatch: 1 })
      .withRounds(4)
      .build();
    const tournament = await driver.createTournament(config);
    await driver.addPlayersBulk(tournament.id, generatePlayers(8));

    const r1Created = await driver.generateRound(tournament.id);
    const r1 = await driver.getRound(tournament.id, r1Created.roundNumber);
    await driver.submitResults(tournament.id, 1, allWhiteWins(r1.pairings!));

    // Dispatch once — succeeds, creates W-R2 + L-R1.
    const dispatch1 = await driver.rawRequest(
      "POST",
      `/api/tournaments/${tournament.id}/rounds`,
    );
    expect(dispatch1.status).toBe(201);

    // Dispatch again — neither R2 nor L-R1 has results yet, so the
    // dispatcher has no new work. 4xx, never 5xx.
    const dispatch2 = await driver.rawRequest(
      "POST",
      `/api/tournaments/${tournament.id}/rounds`,
    );
    expect(dispatch2.status).toBeGreaterThanOrEqual(400);
    expect(dispatch2.status).toBeLessThan(500);
  });

  test("POST /rounds after tournament completion 4xx, never 5xx", async ({
    driver,
  }) => {
    // Drive a 4-player DE to completion, then call POST /rounds twice
    // more — both must return a clean 4xx (tournamentAlreadyCompleted),
    // never 5xx.
    const config = new TournamentBuilder()
      .knockout({ bracketFormat: "DOUBLE_ELIMINATION", gamesPerMatch: 1 })
      .withRounds(4)
      .build();
    const tournament = await driver.createTournament(config);
    await driver.addPlayersBulk(tournament.id, generatePlayers(4));

    const r1Created = await driver.generateRound(tournament.id);
    const r1 = await driver.getRound(tournament.id, r1Created.roundNumber);
    await driver.submitResults(tournament.id, 1, allWhiteWins(r1.pairings!));

    let safety = 8;
    while (safety-- > 0) {
      const res = await driver.rawRequest(
        "POST",
        `/api/tournaments/${tournament.id}/rounds`,
      );
      if (res.status === 200) break;
      expect(res.status).toBe(201);
      const list = Array.isArray(res.body)
        ? (res.body as Array<{ roundNumber: number }>)
        : [res.body as { roundNumber: number }];
      for (const r of list) {
        const round = await driver.getRound(tournament.id, r.roundNumber);
        if (round.pairings && round.pairings.some((p) => p.blackPlayerId)) {
          await driver.submitResults(
            tournament.id,
            r.roundNumber,
            allWhiteWins(round.pairings),
          );
        }
      }
    }
    expect(safety).toBeGreaterThan(0);

    const t = await driver.getTournament(tournament.id);
    expect(t.status).toBe("COMPLETED");

    // Now hammer POST /rounds twice — both 4xx (tournamentAlreadyCompleted),
    // never 5xx.
    for (let i = 0; i < 2; i++) {
      const res = await driver.rawRequest(
        "POST",
        `/api/tournaments/${tournament.id}/rounds`,
      );
      expect(res.status).toBeGreaterThanOrEqual(400);
      expect(res.status).toBeLessThan(500);
    }
  });
});
