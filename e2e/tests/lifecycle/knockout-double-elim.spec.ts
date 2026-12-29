import { test, expect } from "../../fixtures/base";
import { TournamentBuilder } from "../../data/tournament-builder";
import { generatePlayers } from "../../data/player-builder";
import {
  allWhiteWins,
  allDraws,
  resultsForWinner,
} from "../../data/result-generators";
import type {
  PairingData,
  RoundData,
  TournamentDriver,
} from "../../drivers/tournament-driver";

/**
 * Identify the winner-bracket champion from a completed WINNER round under
 * `allWhiteWins` propagation. The last WINNER round has a single real
 * pairing whose white player is, by allWhiteWins, the round winner. As
 * long as upstream rounds were also fed allWhiteWins, that player is the
 * WB champion.
 *
 * Returns null if the round isn't yet the W-final (more than one real
 * pairing) — callers keep their previous value and try again next round.
 */
function trackWbChampion(r: RoundData): string | null {
  if (r.koBracketType !== "WINNER") return null;
  const real = (r.pairings ?? []).filter((p) => p.blackPlayerId !== null);
  if (real.length !== 1) return null;
  return real[0].whitePlayerId;
}

/**
 * Build a result entry list that makes a specific player win all real
 * pairings in the round. Wrapper around `resultsForWinner` that flips to
 * the LB champion (the GF pairing's *other* player) when `mode === "LB"`.
 */
function gfResultsFor(
  r: RoundData,
  wbChampion: string,
  mode: "WB" | "LB",
): ReturnType<typeof resultsForWinner> {
  const real = (r.pairings ?? []).filter((p) => p.blackPlayerId !== null);
  if (real.length !== 1) {
    throw new Error(
      `gfResultsFor: expected exactly 1 real GF pairing, got ${real.length}`,
    );
  }
  const p: PairingData = real[0];
  const lbChampion =
    p.whitePlayerId === wbChampion ? p.blackPlayerId! : p.whitePlayerId;
  const winner = mode === "WB" ? wbChampion : lbChampion;
  return resultsForWinner(r.pairings!, winner);
}

/**
 * Generate ALL rounds returned by the rounds POST. The DOUBLE_ELIMINATION
 * branch returns an array (WINNER + LOSER, or GRAND_FINAL alone). Helper
 * fetches each by roundNumber so we can inspect pairings.
 */
async function generateKoRoundsAll(
  driver: TournamentDriver,
  tid: string,
): Promise<RoundData[]> {
  const res = await driver.rawRequest("POST", `/api/tournaments/${tid}/rounds`);
  if (res.status === 200) {
    // Tournament completed — no new rounds.
    return [];
  }
  if (res.status !== 201) {
    throw new Error(`generate KO rounds failed: ${res.status} ${JSON.stringify(res.body)}`);
  }
  const list = Array.isArray(res.body)
    ? (res.body as Array<{ roundNumber: number; koBracketType: string | null }>)
    : [res.body as { roundNumber: number; koBracketType: string | null }];
  const fetched: RoundData[] = [];
  for (const meta of list) {
    fetched.push(await driver.getRound(tid, meta.roundNumber));
  }
  return fetched;
}

test.describe("Knockout — Double Elimination", () => {
  test("8-player double elimination: full flow through grand final", async ({
    driver,
  }) => {
    const config = new TournamentBuilder()
      .knockout({ bracketFormat: "DOUBLE_ELIMINATION" })
      .withRounds(8) // KO rounds field is informational
      .build();
    const tournament = await driver.createTournament(config);
    expect(tournament.type).toBe("KNOCKOUT");

    await driver.addPlayersBulk(tournament.id, generatePlayers(8));

    // ── W-R1 (4 matches → 4 winners, 4 losers drop) ──
    // The KO POST returns minimal data (no pairings) — fetch the round
    // separately so we can inspect the bracket.
    const r1Created = await driver.generateRound(tournament.id);
    const r1 = await driver.getRound(tournament.id, r1Created.roundNumber);
    const r1Real = (r1.pairings ?? []).filter((p) => p.blackPlayerId);
    expect(r1Real).toHaveLength(4);
    await driver.submitResults(tournament.id, 1, allWhiteWins(r1.pairings!));

    // ── Dispatch 1: creates W-R2 (2 matches) + L-R1 (2 matches) ──
    let createdRounds = await generateKoRoundsAll(driver, tournament.id);
    expect(createdRounds.length).toBe(2);
    const wR2 = createdRounds.find((r) => realCount(r) === 2)!;
    const lR1 = createdRounds.find((r) => r.id !== wR2.id)!;
    expect(realCount(wR2)).toBe(2);
    expect(realCount(lR1)).toBe(2);
    await driver.submitResults(tournament.id, wR2.roundNumber, allWhiteWins(wR2.pairings!));
    await driver.submitResults(tournament.id, lR1.roundNumber, allWhiteWins(lR1.pairings!));

    // ── Dispatch 2: creates W-R3 (1 match = W-bracket final) + L-R2 ──
    createdRounds = await generateKoRoundsAll(driver, tournament.id);
    expect(createdRounds.length).toBeGreaterThanOrEqual(1);
    for (const r of createdRounds) {
      await driver.submitResults(tournament.id, r.roundNumber, allWhiteWins(r.pairings!));
    }

    // Continue dispatching until grand final completes — bound the loop so
    // a regression doesn't hang CI.
    let safety = 6;
    while (safety-- > 0) {
      const next = await generateKoRoundsAll(driver, tournament.id);
      if (next.length === 0) break;
      for (const r of next) {
        if (realCount(r) > 0) {
          await driver.submitResults(tournament.id, r.roundNumber, allWhiteWins(r.pairings!));
        }
      }
    }
    expect(safety).toBeGreaterThan(0);

    // Tournament should be COMPLETED.
    const final = await driver.getTournament(tournament.id);
    expect(final.status).toBe("COMPLETED");
  });

  test("4-player double elimination: 4 → grand final completion", async ({
    driver,
  }) => {
    const config = new TournamentBuilder()
      .knockout({ bracketFormat: "DOUBLE_ELIMINATION" })
      .withRounds(4)
      .build();
    const tournament = await driver.createTournament(config);
    await driver.addPlayersBulk(tournament.id, generatePlayers(4));

    const r1Created = await driver.generateRound(tournament.id);
    const r1 = await driver.getRound(tournament.id, r1Created.roundNumber);
    expect((r1.pairings ?? []).filter((p) => p.blackPlayerId)).toHaveLength(2);
    await driver.submitResults(tournament.id, 1, allWhiteWins(r1.pairings!));

    let safety = 8;
    while (safety-- > 0) {
      const next = await generateKoRoundsAll(driver, tournament.id);
      if (next.length === 0) break;
      for (const r of next) {
        if (realCount(r) > 0) {
          await driver.submitResults(tournament.id, r.roundNumber, allWhiteWins(r.pairings!));
        }
      }
    }
    expect(safety).toBeGreaterThan(0);

    const final = await driver.getTournament(tournament.id);
    expect(final.status).toBe("COMPLETED");
  });

  // ─── Grand-final variant: BRACKET_RESET ────────────────────────────
  // In BRACKET_RESET mode, if the loser-bracket player wins GF1 the route
  // schedules a single GRAND_FINAL_RESET round whose winner takes the title.
  // If the winner-bracket player wins GF1, no reset is needed (LB has its 2nd
  // loss) and the tournament completes immediately — same as SINGLE_FINAL.

  test("BRACKET_RESET: WB wins GF → tournament completes (no reset round)", async ({
    driver,
  }) => {
    const config = new TournamentBuilder()
      .knockout({ bracketFormat: "DOUBLE_ELIMINATION", grandFinalMode: "BRACKET_RESET" })
      .withRounds(4)
      .build();
    const tournament = await driver.createTournament(config);
    await driver.addPlayersBulk(tournament.id, generatePlayers(4));

    const r1Created = await driver.generateRound(tournament.id);
    const r1 = await driver.getRound(tournament.id, r1Created.roundNumber);
    await driver.submitResults(tournament.id, 1, allWhiteWins(r1.pairings!));

    // Track the WB champion via WINNER-round propagation (allWhiteWins makes
    // white win, and the W-final has a single pairing). After the
    // opponent-history color-balancing fix (commit 2627049), the GF pairing
    // may swap white/black between the WB and LB champions — so we can't
    // just say "allWhiteWins makes the WB player win the GF". Track the
    // identity, then drive the GF with `gfResultsFor`.
    let safety = 8;
    let resetSeen = false;
    let wbChampion: string | null = null;
    while (safety-- > 0) {
      const next = await generateKoRoundsAll(driver, tournament.id);
      if (next.length === 0) break;
      for (const r of next) {
        if (r.koBracketType === "GRAND_FINAL_RESET") resetSeen = true;
        if (realCount(r) === 0) continue;
        const wb = trackWbChampion(r);
        if (wb) wbChampion = wb;
        if (r.koBracketType === "GRAND_FINAL") {
          if (!wbChampion) throw new Error("WB champion not tracked before GF");
          await driver.submitResults(
            tournament.id,
            r.roundNumber,
            gfResultsFor(r, wbChampion, "WB"),
          );
        } else {
          await driver.submitResults(tournament.id, r.roundNumber, allWhiteWins(r.pairings!));
        }
      }
    }
    expect(safety).toBeGreaterThan(0);
    expect(resetSeen).toBe(false);

    const final = await driver.getTournament(tournament.id);
    expect(final.status).toBe("COMPLETED");
  });

  test("BRACKET_RESET: LB wins GF → reset round is scheduled and decides the title", async ({
    driver,
  }) => {
    const config = new TournamentBuilder()
      .knockout({ bracketFormat: "DOUBLE_ELIMINATION", grandFinalMode: "BRACKET_RESET" })
      .withRounds(4)
      .build();
    const tournament = await driver.createTournament(config);
    await driver.addPlayersBulk(tournament.id, generatePlayers(4));

    const r1Created = await driver.generateRound(tournament.id);
    const r1 = await driver.getRound(tournament.id, r1Created.roundNumber);
    await driver.submitResults(tournament.id, 1, allWhiteWins(r1.pairings!));

    // Track WB champion through WINNER rounds, then force the LB player to
    // win the GF via `gfResultsFor(r, wbChampion, "LB")`. Pre-color-history
    // (2627049) this was just `allBlackWins` on the GF, but the rebalanced
    // colors can swap white/black between the GF participants — so "LB
    // wins" has to be expressed by identity, not by color.
    let safety = 10;
    let resetSeen = false;
    let resetCompleted = false;
    let wbChampion: string | null = null;
    while (safety-- > 0) {
      const next = await generateKoRoundsAll(driver, tournament.id);
      if (next.length === 0) break;
      for (const r of next) {
        if (realCount(r) === 0) continue;
        const wb = trackWbChampion(r);
        if (wb) wbChampion = wb;
        if (r.koBracketType === "GRAND_FINAL") {
          if (!wbChampion) throw new Error("WB champion not tracked before GF");
          await driver.submitResults(
            tournament.id,
            r.roundNumber,
            gfResultsFor(r, wbChampion, "LB"),
          );
        } else if (r.koBracketType === "GRAND_FINAL_RESET") {
          resetSeen = true;
          await driver.submitResults(tournament.id, r.roundNumber, allWhiteWins(r.pairings!));
          resetCompleted = true;
        } else {
          await driver.submitResults(tournament.id, r.roundNumber, allWhiteWins(r.pairings!));
        }
      }
    }
    expect(safety).toBeGreaterThan(0);
    expect(resetSeen).toBe(true);
    expect(resetCompleted).toBe(true);

    const final = await driver.getTournament(tournament.id);
    expect(final.status).toBe("COMPLETED");
  });

  test("SINGLE_FINAL (default): LB wins GF → no reset, LB is champion", async ({
    driver,
  }) => {
    // Regression guard: pre-feature behavior must be preserved when
    // koGrandFinalMode is unset (NULL) or explicitly SINGLE_FINAL.
    const config = new TournamentBuilder()
      .knockout({ bracketFormat: "DOUBLE_ELIMINATION", grandFinalMode: "SINGLE_FINAL" })
      .withRounds(4)
      .build();
    const tournament = await driver.createTournament(config);
    await driver.addPlayersBulk(tournament.id, generatePlayers(4));

    const r1Created = await driver.generateRound(tournament.id);
    const r1 = await driver.getRound(tournament.id, r1Created.roundNumber);
    await driver.submitResults(tournament.id, 1, allWhiteWins(r1.pairings!));

    let safety = 10;
    let resetSeen = false;
    let wbChampion: string | null = null;
    while (safety-- > 0) {
      const next = await generateKoRoundsAll(driver, tournament.id);
      if (next.length === 0) break;
      for (const r of next) {
        if (realCount(r) === 0) continue;
        if (r.koBracketType === "GRAND_FINAL_RESET") resetSeen = true;
        const wb = trackWbChampion(r);
        if (wb) wbChampion = wb;
        if (r.koBracketType === "GRAND_FINAL") {
          if (!wbChampion) throw new Error("WB champion not tracked before GF");
          // LB wins GF1 — under SINGLE_FINAL that's sufficient to decide.
          await driver.submitResults(
            tournament.id,
            r.roundNumber,
            gfResultsFor(r, wbChampion, "LB"),
          );
        } else {
          await driver.submitResults(tournament.id, r.roundNumber, allWhiteWins(r.pairings!));
        }
      }
    }
    expect(safety).toBeGreaterThan(0);
    expect(resetSeen).toBe(false);

    const final = await driver.getTournament(tournament.id);
    expect(final.status).toBe("COMPLETED");
  });

  test("BRACKET_RESET: tied reset round does NOT silently complete the tournament", async ({
    driver,
  }) => {
    // Regression guard: a draw (per-player aggregate tie) on the reset
    // round must NOT mark the tournament COMPLETED. Symmetric with how a
    // tied GF1 is handled: surface for manual resolution rather than
    // crowning a non-decided result.
    const config = new TournamentBuilder()
      .knockout({ bracketFormat: "DOUBLE_ELIMINATION", grandFinalMode: "BRACKET_RESET" })
      .withRounds(4)
      .build();
    const tournament = await driver.createTournament(config);
    await driver.addPlayersBulk(tournament.id, generatePlayers(4));

    const r1Created = await driver.generateRound(tournament.id);
    const r1 = await driver.getRound(tournament.id, r1Created.roundNumber);
    await driver.submitResults(tournament.id, 1, allWhiteWins(r1.pairings!));

    let safety = 12;
    let resetRoundNumber: number | null = null;
    let wbChampion: string | null = null;
    while (safety-- > 0) {
      const next = await generateKoRoundsAll(driver, tournament.id);
      if (next.length === 0) break;
      for (const r of next) {
        if (realCount(r) === 0) continue;
        const wb = trackWbChampion(r);
        if (wb) wbChampion = wb;
        if (r.koBracketType === "GRAND_FINAL") {
          if (!wbChampion) throw new Error("WB champion not tracked before GF");
          // LB wins GF1 → BRACKET_RESET schedules the reset round.
          await driver.submitResults(
            tournament.id,
            r.roundNumber,
            gfResultsFor(r, wbChampion, "LB"),
          );
        } else if (r.koBracketType === "GRAND_FINAL_RESET") {
          resetRoundNumber = r.roundNumber;
          await driver.submitResults(tournament.id, r.roundNumber, allDraws(r.pairings!));
        } else {
          await driver.submitResults(tournament.id, r.roundNumber, allWhiteWins(r.pairings!));
        }
      }
      // Once we've fed the tied reset, stop dispatching — what we want to
      // verify is that the route does NOT auto-complete.
      if (resetRoundNumber !== null) break;
    }
    expect(resetRoundNumber).not.toBeNull();

    const final = await driver.getTournament(tournament.id);
    expect(final.status).not.toBe("COMPLETED");

    // The next dispatch should refuse to complete with a tied-match error.
    const res = await driver.rawRequest("POST", `/api/tournaments/${tournament.id}/rounds`);
    // Explained block (docs/plans/arbiter-flexibility.md): 409 KO_MATCH_TIED,
    // the tiedMatches wire shape unchanged.
    expect(res.status).toBe(409);
    const body = res.body as { error?: string; code?: string; tiedMatches?: unknown };
    expect(body.code).toBe("KO_MATCH_TIED");
    expect(body.tiedMatches).toBeDefined();
  });

  test("KNOCKOUT_TEAM with DOUBLE_ELIMINATION is refused at create, on the bracket format", async ({
    driver,
  }) => {
    const config = new TournamentBuilder()
      .knockout({ bracketFormat: "DOUBLE_ELIMINATION" })
      .withRounds(2)
      .build();
    config.type = "KNOCKOUT_TEAM";
    // Refused when it is set up (altbach-day FINDING-17), no longer only when
    // round 1 is generated; a tournament stored with it before meets the
    // explained block KO_TEAM_DOUBLE_ELIMINATION there
    // (e2e/tests/api/altbach-day/06-derived-teams.spec.ts, S06-2).
    const res = await driver.rawRequest("POST", "/api/tournaments", config);
    expect(res.status, JSON.stringify(res.body)).toBe(400);
    const body = res.body as { details?: { path?: unknown[] }[] };
    expect((body.details ?? []).some((i) => (i.path ?? []).includes("koBracketFormat"))).toBe(true);
  });
});

function realCount(round: RoundData): number {
  return (round.pairings ?? []).filter((p) => p.blackPlayerId).length;
}
