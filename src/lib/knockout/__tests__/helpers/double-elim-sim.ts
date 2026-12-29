import {
  loserBracketHistory,
  planDoubleElimRounds,
  planGrandFinalAdvancement,
} from "../../round-dispatch";
import type { PrevDoubleElimRound } from "../../round-dispatch";
import {
  generateBracketFromPlayerIds,
  generateKoRoundPairings,
  nextPowerOf2,
  resolveByes,
} from "../../bracket";
import type { KoGrandFinalMode, KoMatchResult } from "../../types";
import {
  resolveTiedResults,
  type ManualResolutionEntry,
} from "../../manual-resolutions";

/**
 * Pure in-memory simulation of the DOUBLE_ELIMINATION dispatch loop in
 * `src/app/api/tournaments/[id]/rounds/route.ts`. The route's dispatcher is
 * stateless — the pairing rows of previously created rounds ARE the bracket
 * state — so the simulator reproduces exactly that: every created round is
 * stored as pairing rows, and each dispatch step rebuilds its inputs from
 * the latest COMPLETED round of each bracket, including the
 * `koTotalRounds`-based winner-consumed guard.
 *
 * Games per match is fixed at 1. By default `beats` is always decisive so
 * the tiebreak cascade never fires; `opts.drawIf` marks selected games as
 * drawn, and `opts.resolveTie` plays the arbiter who answers the resulting
 * `koMatchTiedNeedsResolution` 400 by storing a manual resolution on the
 * tied round (mirroring POST /resolve-tied-match) and regenerating.
 */

export interface SimPairingRow {
  koBracketSlot: number;
  whitePlayerId: string;
  blackPlayerId: string | null;
}

export interface SimRoundRecord {
  bracketType:
    | "WINNER"
    | "LOSER"
    | "GRAND_FINAL"
    | "GRAND_FINAL_RESET";
  roundIndex: number;
  rows: SimPairingRow[];
  /** Mirrors `Round.koManualResolutions` (arbiter-picked tied-match winners). */
  manualResolutions: ManualResolutionEntry[];
}

export type SimBracketType = SimRoundRecord["bracketType"];

export interface SimOptions {
  /** Return true when the game between these players is drawn (0.5–0.5). */
  drawIf?: (
    whitePlayerId: string,
    blackPlayerId: string,
    bracket: SimBracketType,
  ) => boolean;
  /**
   * Arbiter stand-in: when a tied match surfaces (the route's 400), return
   * the winnerId to store as a manual resolution on the tied round; the sim
   * then regenerates. When absent, a tied match dead-ends the sim exactly
   * like the unanswered 400 loop.
   */
  resolveTie?: (match: KoMatchResult, bracket: SimBracketType) => string;
}

export interface SimResult {
  completed: boolean;
  /** Non-null when the dispatch loop dead-ended (mirrors a route 400). */
  stuckReason: string | null;
  championId: string | null;
  runnerUpId: string | null;
  rounds: SimRoundRecord[];
  /** Real losses per player (byes never count). */
  lossCount: Map<string, number>;
}

const MAX_STEPS = 200;

export function simulateDoubleElim(
  playerIds: string[],
  beats: (a: string, b: string) => boolean,
  mode: KoGrandFinalMode = "SINGLE_FINAL",
  opts: SimOptions = {},
): SimResult {
  const rounds: SimRoundRecord[] = [];
  const lossCount = new Map<string, number>(playerIds.map((p) => [p, 0]));

  const isDraw = (row: SimPairingRow, bracket: SimBracketType): boolean =>
    row.blackPlayerId !== null &&
    (opts.drawIf?.(row.whitePlayerId, row.blackPlayerId, bracket) ?? false);

  const play = (round: SimRoundRecord) => {
    for (const row of round.rows) {
      if (row.blackPlayerId === null) continue;
      if (isDraw(row, round.bracketType)) continue; // drawn game: nobody loses
      const loser = beats(row.whitePlayerId, row.blackPlayerId)
        ? row.blackPlayerId
        : row.whitePlayerId;
      lossCount.set(loser, (lossCount.get(loser) ?? 0) + 1);
    }
    rounds.push(round);
  };

  const rowsFromSlots = (
    slots: Parameters<typeof generateKoRoundPairings>[0],
  ): SimPairingRow[] =>
    generateKoRoundPairings(slots, 1).matches.map((m) => ({
      koBracketSlot: m.slotNumber,
      whitePlayerId: m.whitePlayerId,
      blackPlayerId: m.blackPlayerId,
    }));

  const matchResult = (
    row: SimPairingRow,
    bracket: SimBracketType,
  ): KoMatchResult => {
    if (isDraw(row, bracket)) {
      return {
        slotNumber: row.koBracketSlot,
        playerAId: row.whitePlayerId,
        playerBId: row.blackPlayerId!,
        playerAScore: 0.5,
        playerBScore: 0.5,
      };
    }
    const whiteWins = beats(row.whitePlayerId, row.blackPlayerId!);
    return {
      slotNumber: row.koBracketSlot,
      playerAId: row.whitePlayerId,
      playerBId: row.blackPlayerId!,
      playerAScore: whiteWins ? 1 : 0,
      playerBScore: whiteWins ? 0 : 1,
    };
  };

  /** Latest round record of a bracket — where /resolve-tied-match stores. */
  const findLastRecord = (bracket: SimBracketType): SimRoundRecord | null => {
    for (let i = rounds.length - 1; i >= 0; i--) {
      if (rounds[i].bracketType === bracket) return rounds[i];
    }
    return null;
  };

  /**
   * Mirrors POST /resolve-tied-match followed by the arbiter regenerating:
   * store the pick on the tied round (same slot overwrites) and count the
   * bracket loss for the resolved loser.
   */
  const storeResolution = (
    record: SimRoundRecord,
    match: KoMatchResult,
    bracket: SimBracketType,
  ): void => {
    const winnerId = opts.resolveTie!(match, bracket);
    const loserId =
      winnerId === match.playerAId ? match.playerBId : match.playerAId;
    record.manualResolutions = [
      ...record.manualResolutions.filter(
        (r) => r.slotNumber !== match.slotNumber,
      ),
      { slotNumber: match.slotNumber, winnerId },
    ];
    lossCount.set(loserId, (lossCount.get(loserId) ?? 0) + 1);
  };

  const loadPrev = (
    bracketType: "WINNER" | "LOSER",
  ): PrevDoubleElimRound | null => {
    for (let i = rounds.length - 1; i >= 0; i--) {
      const r = rounds[i];
      if (r.bracketType !== bracketType) continue;
      return {
        bracketType,
        roundIndex: r.roundIndex,
        // Mirrors the route's loadPrevDoubleElimRound: aggregation applies
        // any stored manual resolutions so resolved ties come out decisive.
        matchResults: resolveTiedResults(
          r.rows
            .filter((row) => row.blackPlayerId !== null)
            .map((row) => matchResult(row, bracketType)),
          r.manualResolutions,
        ),
        byeSlots: r.rows
          .filter((row) => row.blackPlayerId === null)
          .map((row) => ({
            slotNumber: row.koBracketSlot,
            playerId: row.whitePlayerId,
          })),
      };
    }
    return null;
  };

  // ─── Round 1 (mirrors the nextRoundNumber === 1 branch) ──
  const bracketSlots = generateBracketFromPlayerIds(playerIds);
  const { playableSlots, byeAdvancers } = resolveByes(bracketSlots);
  const r1Rows = rowsFromSlots(playableSlots);
  for (const advancer of byeAdvancers) {
    r1Rows.push({
      koBracketSlot: advancer.slotNumber,
      whitePlayerId: advancer.playerId!,
      blackPlayerId: null,
    });
  }
  play({
    bracketType: "WINNER",
    roundIndex: 0,
    rows: r1Rows,
    manualResolutions: [],
  });

  const koTotalRounds = Math.max(1, Math.log2(nextPowerOf2(playerIds.length)));

  const done = (
    championId: string | null,
    runnerUpId: string | null,
  ): SimResult => ({
    completed: true,
    stuckReason: null,
    championId,
    runnerUpId,
    rounds,
    lossCount,
  });
  const stuck = (reason: string): SimResult => ({
    completed: false,
    stuckReason: reason,
    championId: null,
    runnerUpId: null,
    rounds,
    lossCount,
  });

  for (let step = 0; step < MAX_STEPS; step++) {
    // ─── Final-stage handling (mirrors the lastFinalStage branch) ──
    const lastFinalStage = [...rounds]
      .reverse()
      .find(
        (r) =>
          r.bracketType === "GRAND_FINAL" ||
          r.bracketType === "GRAND_FINAL_RESET",
      );

    if (lastFinalStage?.bracketType === "GRAND_FINAL_RESET") {
      const reset = resolveTiedResults(
        [matchResult(lastFinalStage.rows[0], "GRAND_FINAL_RESET")],
        lastFinalStage.manualResolutions,
      )[0];
      if (reset.playerAScore === reset.playerBScore) {
        // Mirrors the route's tied-reset 400 (koMatchTiedNeedsResolution).
        if (!opts.resolveTie) {
          return stuck("koMatchTiedNeedsResolution (tied grand-final reset)");
        }
        storeResolution(lastFinalStage, reset, "GRAND_FINAL_RESET");
        continue;
      }
      const championId =
        reset.playerAScore > reset.playerBScore
          ? reset.playerAId
          : reset.playerBId;
      const runnerUpId =
        championId === reset.playerAId ? reset.playerBId : reset.playerAId;
      return done(championId, runnerUpId);
    }

    if (lastFinalStage?.bracketType === "GRAND_FINAL") {
      const gfMatch = resolveTiedResults(
        [matchResult(lastFinalStage.rows[0], "GRAND_FINAL")],
        lastFinalStage.manualResolutions,
      )[0];
      const prevLoser = loadPrev("LOSER");
      let lbChampionId: string | null = null;
      if (prevLoser) {
        const lm = prevLoser.matchResults[0];
        if (lm) {
          lbChampionId =
            lm.playerAScore > lm.playerBScore ? lm.playerAId : lm.playerBId;
        } else if (prevLoser.byeSlots[0]) {
          lbChampionId = prevLoser.byeSlots[0].playerId;
        }
      }
      if (!lbChampionId) return stuck("noResultsToAdvance (GF: no LB champion)");
      const wbChampionId =
        lbChampionId === gfMatch.playerAId
          ? gfMatch.playerBId
          : gfMatch.playerAId;

      const advance = planGrandFinalAdvancement(
        gfMatch,
        wbChampionId,
        lbChampionId,
        mode,
      );
      if (advance.tiedMatch) {
        // Mirrors the route's tied-GF 400 (koMatchTiedNeedsResolution).
        if (!opts.resolveTie) {
          return stuck("koMatchTiedNeedsResolution (tied grand final)");
        }
        storeResolution(lastFinalStage, advance.tiedMatch, "GRAND_FINAL");
        continue;
      }
      if (advance.tournamentComplete) {
        return done(advance.championId, advance.runnerUpId);
      }
      if (advance.resetRound) {
        play({
          bracketType: "GRAND_FINAL_RESET",
          roundIndex: 0,
          rows: rowsFromSlots(advance.resetRound.slots),
          manualResolutions: [],
        });
        continue;
      }
      return stuck("grand final unresolved");
    }

    // ─── Regular winner/loser dispatch ──────────────────
    const prevWinnerRaw = loadPrev("WINNER");
    if (!prevWinnerRaw) return stuck("noCompletedRoundToAdvance");
    const prevLoser = loadPrev("LOSER");

    // Winner-consumed guard (route ~L2113): after all koTotalRounds L-bracket
    // intakes, stop re-reading the completed WB final and carry the champion
    // as an idle bye slot instead.
    const winnerConsumed =
      prevLoser !== null &&
      koTotalRounds > 0 &&
      prevLoser.roundIndex >= koTotalRounds - 1;

    let prevWinner = prevWinnerRaw;
    if (winnerConsumed) {
      const finalMatch = prevWinnerRaw.matchResults[0];
      let championId: string | null = null;
      if (finalMatch) {
        championId =
          finalMatch.playerAScore > finalMatch.playerBScore
            ? finalMatch.playerAId
            : finalMatch.playerBId;
      } else if (prevWinnerRaw.byeSlots[0]) {
        championId = prevWinnerRaw.byeSlots[0].playerId;
      }
      if (championId) {
        prevWinner = {
          ...prevWinnerRaw,
          matchResults: [],
          byeSlots: [{ slotNumber: 1, playerId: championId }],
        };
      }
    }

    const totalResults =
      prevWinner.matchResults.length +
      prevWinner.byeSlots.length +
      (prevLoser?.matchResults.length ?? 0) +
      (prevLoser?.byeSlots.length ?? 0);
    if (totalResults === 0) return stuck("noResultsToAdvance (empty inputs)");

    // Mirrors the route: loser-bracket rests so far (FINDING-06) and who
    // played a loser-bracket game (waiting droppers have not).
    const { loserByeCounts, loserBracketPlayers } = loserBracketHistory(
      rounds.flatMap((r, i) =>
        r.bracketType === "LOSER"
          ? r.rows.map((row) => ({ roundNumber: i, white: row.whitePlayerId, black: row.blackPlayerId }))
          : [],
      ),
    );
    const dispatch = planDoubleElimRounds(prevWinner, prevLoser, { loserByeCounts, loserBracketPlayers });
    if (
      dispatch.winnerTiedMatches.length > 0 ||
      dispatch.loserTiedMatches.length > 0
    ) {
      // Mirrors the route's tied-match 400 under MANUAL policy. With a
      // resolver, store the picks on the tied bracket's latest round
      // (= where /resolve-tied-match writes) and regenerate.
      if (!opts.resolveTie) {
        return stuck("koMatchTiedNeedsResolution (tied match, MANUAL policy)");
      }
      for (const m of dispatch.winnerTiedMatches) {
        storeResolution(findLastRecord("WINNER")!, m, "WINNER");
      }
      for (const m of dispatch.loserTiedMatches) {
        storeResolution(findLastRecord("LOSER")!, m, "LOSER");
      }
      continue;
    }

    if (dispatch.tournamentComplete) {
      // The route completes without a champion id; the simulator treats a
      // completion that never produced a grand final as suspicious — tests
      // assert championId, so surface it as null.
      return done(null, null);
    }
    if (dispatch.rounds.length === 0) {
      return stuck("noResultsToAdvance (dispatch produced no rounds)");
    }

    for (const planned of dispatch.rounds) {
      play({
        bracketType: planned.bracketType as SimRoundRecord["bracketType"],
        roundIndex: planned.roundIndex,
        rows: rowsFromSlots(planned.slots),
        manualResolutions: [],
      });
    }
  }

  return stuck(`did not finish within ${MAX_STEPS} dispatch steps`);
}

/**
 * Assert the two-loss conservation law: at completion every player except
 * the champion and the runner-up must have exactly 2 real losses (byes are
 * not losses). A player that "vanished" from the bracket shows up here with
 * a single loss and no grand-final appearance.
 */
export function expectTwoLossElimination(
  sim: SimResult,
  playerIds: string[],
): void {
  if (!sim.completed || sim.championId === null) {
    throw new Error(
      `tournament did not complete: ${sim.stuckReason ?? "no champion"}`,
    );
  }
  const finalists = new Set([sim.championId, sim.runnerUpId]);
  for (const p of playerIds) {
    const losses = sim.lossCount.get(p) ?? 0;
    if (finalists.has(p)) {
      if (losses > 2) {
        throw new Error(`finalist ${p} has ${losses} losses (max 2)`);
      }
      continue;
    }
    if (losses !== 2) {
      throw new Error(
        `player ${p} left the bracket with ${losses} loss(es) — ` +
          "double elimination requires exactly 2",
      );
    }
  }
}
