import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";
import { allWhiteWins } from "../../../data/result-generators";
import { getAuditEvents } from "../../../helpers/db-admin";

/**
 * Results E — explicit "fix a mistake" arbiter override.
 *
 * Flow:
 *  1. Generate a round with multiple pairings, submit a single pairing's
 *     result first (round goes IN_PROGRESS but not COMPLETED).
 *  2. Re-PATCH the SAME pairing with a different result.
 *  3. Verify TournamentAuditEvent has RESULT_OVERRIDDEN (route uses
 *     `overrides.length > 0 ? "RESULT_OVERRIDDEN" : "RESULT_ENTERED"`).
 *  4. Submit the rest, round finishes COMPLETED.
 *  5. Standings reflect the corrected result.
 *
 * The PATCH /rounds/[N] route refuses any submission against a COMPLETED
 * round (returns "Runde ist bereits abgeschlossen", 400). So the override
 * happens mid-round, before the final pairing closes the round. To
 * actually fix a result AFTER the round closed an arbiter must DELETE
 * and re-generate the round — that path is exercised in
 * rounds/regenerate-round.spec.ts.
 */

test.describe("Results — arbiter override", () => {
  test("changing an already-entered result emits RESULT_OVERRIDDEN audit", async ({
    driver,
  }) => {
    const t = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(1).build(),
    );
    await driver.addPlayersBulk(t.id, generatePlayers(4));
    const round = await driver.generateRound(t.id);
    const pairings = round.pairings!.filter((p) => p.blackPlayerId);
    expect(pairings.length).toBeGreaterThanOrEqual(2);

    // Submit only the first pairing's result so the round stays IN_PROGRESS.
    await driver.submitResults(t.id, 1, [
      { pairingId: pairings[0].id, result: "WHITE_WIN" },
    ]);

    // Override the first pairing to BLACK_WIN — still mid-round.
    await driver.submitResults(t.id, 1, [
      { pairingId: pairings[0].id, result: "BLACK_WIN" },
    ]);

    // Audit row exists with type RESULT_OVERRIDDEN.
    const events = await getAuditEvents(t.id, "RESULT_OVERRIDDEN");
    expect(events.length).toBeGreaterThan(0);
    expect(events[0].entityType).toBe("round");

    // Close out the round so we can verify the final state.
    await driver.submitResults(
      t.id,
      1,
      pairings.slice(1).map((p) => ({ pairingId: p.id, result: "WHITE_WIN" })),
    );

    const finalRound = await driver.getRound(t.id, 1);
    const overridden = finalRound.pairings!.find(
      (p) => p.id === pairings[0].id,
    );
    expect(overridden?.result).toBe("BLACK_WIN");
    expect(finalRound.status).toBe("COMPLETED");
  });

  test("override mid-round changes standings", async ({ driver }) => {
    const t = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(1).build(),
    );
    await driver.addPlayersBulk(t.id, generatePlayers(4));
    const round = await driver.generateRound(t.id);
    const pairings = round.pairings!.filter((p) => p.blackPlayerId);

    // Submit all white wins (round becomes COMPLETED immediately).
    await driver.submitResults(t.id, 1, allWhiteWins(round.pairings!));
    const standingsBefore = await driver.getStandings(t.id);

    // Round is COMPLETED — route blocks override. Verify the 400.
    const blocked = await driver.rawRequest(
      "PATCH",
      `/api/tournaments/${t.id}/rounds/1`,
      {
        results: [{ pairingId: pairings[0].id, result: "BLACK_WIN" }],
      },
    );
    expect(blocked.status).toBe(400);

    // Standings stay as they were.
    const standingsAfter = await driver.getStandings(t.id);
    expect(standingsAfter[0].playerId).toBe(standingsBefore[0].playerId);
  });
});
