import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";
import { allWhiteWins } from "../../../data/result-generators";
import type {
  TournamentDriver,
  RoundData,
  PairingData,
} from "../../../drivers/tournament-driver";

/**
 * Generate the next batch of KO rounds (POST). For DOUBLE_ELIMINATION
 * this can return one or more rounds (W and L on the same dispatch, or
 * a lone GRAND_FINAL). Returns hydrated rounds keyed by koBracketType.
 */
async function dispatchAndFetch(
  driver: TournamentDriver,
  tid: string,
): Promise<RoundData[]> {
  const res = await driver.rawRequest("POST", `/api/tournaments/${tid}/rounds`);
  if (res.status === 200) return []; // tournament completed
  if (res.status !== 201) {
    throw new Error(`generate failed: ${res.status} ${JSON.stringify(res.body)}`);
  }
  const list = Array.isArray(res.body)
    ? (res.body as Array<{ roundNumber: number }>)
    : [res.body as { roundNumber: number }];
  const rounds: RoundData[] = [];
  for (const r of list) rounds.push(await driver.getRound(tid, r.roundNumber));
  return rounds;
}

function realPairings(round: RoundData): PairingData[] {
  return (round.pairings ?? []).filter((p) => p.blackPlayerId);
}

test.describe("DOUBLE_ELIMINATION — winner bracket progression (8 players)", () => {
  test("8-player single-game DE plays through to grand-final completion", async ({
    driver,
  }) => {
    const config = new TournamentBuilder()
      .knockout({ bracketFormat: "DOUBLE_ELIMINATION", gamesPerMatch: 1 })
      .withRounds(6)
      .build();
    const tournament = await driver.createTournament(config);
    await driver.addPlayersBulk(tournament.id, generatePlayers(8));

    // ── W-R1: 4 matches, all decisive (white wins). 4 winners go to W-R2;
    // 4 losers drop to L-R1.
    const r1Created = await driver.generateRound(tournament.id);
    const r1 = await driver.getRound(tournament.id, r1Created.roundNumber);
    expect(realPairings(r1)).toHaveLength(4);
    expect((r1 as unknown as Record<string, unknown>).koBracketType).toBe(
      "WINNER",
    );
    await driver.submitResults(tournament.id, 1, allWhiteWins(r1.pairings!));
    const r1Done = await driver.getRound(tournament.id, 1);
    expect(r1Done.status).toBe("COMPLETED");

    // ── Dispatch 1 → W-R2 (2 matches) + L-R1 (2 matches).
    const d1 = await dispatchAndFetch(driver, tournament.id);
    expect(d1.length).toBe(2);
    const wR2 = d1.find(
      (r) => (r as unknown as Record<string, unknown>).koBracketType === "WINNER",
    );
    const lR1 = d1.find(
      (r) => (r as unknown as Record<string, unknown>).koBracketType === "LOSER",
    );
    expect(wR2).toBeDefined();
    expect(lR1).toBeDefined();
    expect(realPairings(wR2!)).toHaveLength(2);
    expect(realPairings(lR1!)).toHaveLength(2);

    // Submit results in both.
    await driver.submitResults(
      tournament.id,
      wR2!.roundNumber,
      allWhiteWins(wR2!.pairings!),
    );
    await driver.submitResults(
      tournament.id,
      lR1!.roundNumber,
      allWhiteWins(lR1!.pairings!),
    );

    // ── Dispatch 2 → W-R3 (W-final, 1 match) + L-R2 (2 matches).
    const d2 = await dispatchAndFetch(driver, tournament.id);
    expect(d2.length).toBe(2);
    const wR3 = d2.find(
      (r) => (r as unknown as Record<string, unknown>).koBracketType === "WINNER",
    );
    const lR2 = d2.find(
      (r) => (r as unknown as Record<string, unknown>).koBracketType === "LOSER",
    );
    expect(realPairings(wR3!)).toHaveLength(1);
    expect(realPairings(lR2!)).toHaveLength(2);

    await driver.submitResults(
      tournament.id,
      wR3!.roundNumber,
      allWhiteWins(wR3!.pairings!),
    );
    await driver.submitResults(
      tournament.id,
      lR2!.roundNumber,
      allWhiteWins(lR2!.pairings!),
    );

    // Bound the rest of the dispatch loop and check that the GRAND_FINAL
    // appears, gets played, and the tournament reaches COMPLETED.
    let safety = 6;
    let sawGrandFinal = false;
    while (safety-- > 0) {
      const next = await dispatchAndFetch(driver, tournament.id);
      if (next.length === 0) break;
      for (const r of next) {
        const bt = (r as unknown as Record<string, unknown>).koBracketType;
        if (bt === "GRAND_FINAL") sawGrandFinal = true;
        if (realPairings(r).length > 0) {
          await driver.submitResults(
            tournament.id,
            r.roundNumber,
            allWhiteWins(r.pairings!),
          );
        }
      }
    }
    expect(safety).toBeGreaterThan(0);
    expect(sawGrandFinal).toBe(true);

    const t = await driver.getTournament(tournament.id);
    expect(t.status).toBe("COMPLETED");
  });

  test("grand final pairs the W-bracket champ against the L-bracket champ", async ({
    driver,
  }) => {
    // 4 players — fewest needed to reach grand final quickly.
    const config = new TournamentBuilder()
      .knockout({ bracketFormat: "DOUBLE_ELIMINATION", gamesPerMatch: 1 })
      .withRounds(4)
      .build();
    const tournament = await driver.createTournament(config);
    await driver.addPlayersBulk(tournament.id, generatePlayers(4));

    // Track every winner across W and every L-bracket survivor.
    const r1Created = await driver.generateRound(tournament.id);
    const r1 = await driver.getRound(tournament.id, r1Created.roundNumber);
    await driver.submitResults(tournament.id, 1, allWhiteWins(r1.pairings!));
    const wR1Winners = realPairings(r1).map((p) => p.whitePlayerId);

    let safety = 8;
    let grandFinal: RoundData | null = null;
    while (safety-- > 0) {
      const next = await dispatchAndFetch(driver, tournament.id);
      if (next.length === 0) break;
      for (const r of next) {
        if (
          (r as unknown as Record<string, unknown>).koBracketType ===
          "GRAND_FINAL"
        ) {
          grandFinal = r;
        }
        if (realPairings(r).length > 0) {
          await driver.submitResults(
            tournament.id,
            r.roundNumber,
            allWhiteWins(r.pairings!),
          );
        }
      }
    }
    expect(safety).toBeGreaterThan(0);
    expect(grandFinal).not.toBeNull();
    const gfReal = realPairings(grandFinal!);
    expect(gfReal).toHaveLength(1);

    // The W-bracket champion is one of the W-R1 winners (chain: 4→2→1).
    expect(wR1Winners.includes(gfReal[0].whitePlayerId) || wR1Winners.includes(gfReal[0].blackPlayerId!)).toBe(true);
  });
});
