/**
 * Double-elimination simulator for the arbiter-cases tests (A06). Mirrors the
 * round generator `src/lib/pairing/round-generation/knockout-double-elim.ts`
 * (opening round shared with single elimination, the koTotalRounds-based
 * "winner consumed" guard, loser-bracket bye counts, withdrawn players,
 * grand final and reset, a withdrawn grand-final participant) and records
 * every round as the `BracketRound` rows `buildBracketRanking` and the
 * progress table read. One game per match; every game decisive.
 */
import { loserBracketHistory, planDoubleElimRounds, planGrandFinalAdvancement, type PrevDoubleElimRound } from "../../round-dispatch";
import { generateBracketFromPlayerIds, generateKoRoundPairings, nextPowerOf2, resolveByes } from "../../bracket";
import type { KoBracketSlot, KoGrandFinalMode, KoMatchResult } from "../../types";
import type { BracketRound } from "../../bracket-ranking";

export type Bracket = "WINNER" | "LOSER" | "GRAND_FINAL" | "GRAND_FINAL_RESET";

export interface ArbiterSimOptions {
  mode: KoGrandFinalMode;
  /** True when white wins the game (called once per real game, in play order). */
  whiteWins: (white: string, black: string, roundNumber: number) => boolean;
  /** Withdraw these players once the round with this number is completed. */
  withdrawAfter?: ReadonlyMap<number, readonly string[]>;
  /** Called after every completed round with the rounds so far. */
  onRound?: (rounds: readonly BracketRound[], withdrawn: ReadonlySet<string>) => void;
}

export interface ArbiterSimResult {
  rounds: BracketRound[];
  /** Null when the bracket ended without a grand final decided on the board. */
  championId: string | null;
  runnerUpId: string | null;
  /** How the simulation ended. */
  end: "grandFinal" | "reset" | "decided" | "stuck";
  stuckReason: string | null;
  losses: Map<string, number>;
  withdrawn: Set<string>;
  koTotalRounds: number;
}

/** Deterministic PRNG (mulberry32). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const ids = (n: number) => Array.from({ length: n }, (_, i) => `p${i + 1}`);
export const num = (id: string) => Number(id.slice(1));

export function simulateArbiterDoubleElim(playerIds: string[], opts: ArbiterSimOptions): ArbiterSimResult {
  const rounds: BracketRound[] = [];
  const losses = new Map(playerIds.map((p) => [p, 0]));
  const withdrawn = new Set<string>();
  const koTotalRounds = Math.max(1, Math.log2(nextPowerOf2(playerIds.length)));

  const record = (bracket: Bracket, roundIndex: number, slots: KoBracketSlot[] | null, rows?: { slot: number; a: string; b: string | null }[]) => {
    const roundNumber = rounds.length + 1;
    const list =
      rows ??
      generateKoRoundPairings(slots!, 1).matches.map((m) => ({ slot: m.slotNumber, a: m.whitePlayerId, b: m.blackPlayerId }));
    const games = list.map(({ slot, a, b }) => {
      if (b === null) return { slot, matchNumber: 1, a, b, aScore: 0, bScore: 0, open: 0 };
      const w = opts.whiteWins(a, b, roundNumber);
      const loser = w ? b : a;
      losses.set(loser, (losses.get(loser) ?? 0) + 1);
      return { slot, matchNumber: 1, a, b, aScore: w ? 1 : 0, bScore: w ? 0 : 1, open: 0 };
    });
    rounds.push({
      roundNumber,
      koBracketType: bracket,
      koRoundIndex: roundIndex,
      koTiebreakStage: null,
      koParentRoundNumber: null,
      koManualResolutions: null,
      games,
    });
    opts.onRound?.(rounds, withdrawn);
    for (const id of opts.withdrawAfter?.get(roundNumber) ?? []) withdrawn.add(id);
  };

  const result = (r: BracketRound) =>
    r.games
      .filter((g) => g.b !== null)
      .map(
        (g): KoMatchResult => ({
          slotNumber: g.slot!,
          playerAId: g.a,
          playerBId: g.b!,
          playerAScore: g.aScore,
          playerBScore: g.bScore,
        }),
      );
  const loadPrev = (type: "WINNER" | "LOSER"): PrevDoubleElimRound | null => {
    const r = [...rounds].reverse().find((x) => x.koBracketType === type);
    if (!r) return null;
    return {
      bracketType: type,
      roundIndex: r.koRoundIndex!,
      matchResults: result(r),
      byeSlots: r.games.filter((g) => g.b === null).map((g) => ({ slotNumber: g.slot!, playerId: g.a })),
    };
  };
  const winnerOf = (m: KoMatchResult) => (m.playerAScore > m.playerBScore ? m.playerAId : m.playerBId);
  const done = (end: ArbiterSimResult["end"], championId: string | null, runnerUpId: string | null): ArbiterSimResult => ({
    rounds,
    championId,
    runnerUpId,
    end,
    stuckReason: null,
    losses,
    withdrawn,
    koTotalRounds,
  });
  const stuck = (reason: string): ArbiterSimResult => ({ ...done("stuck", null, null), stuckReason: reason });

  // Opening round (shared with single elimination).
  const { playableSlots, byeAdvancers } = resolveByes(generateBracketFromPlayerIds(playerIds));
  const r1 = generateKoRoundPairings(playableSlots, 1).matches.map((m) => ({ slot: m.slotNumber, a: m.whitePlayerId, b: m.blackPlayerId }));
  for (const adv of byeAdvancers) r1.push({ slot: adv.slotNumber, a: adv.playerId!, b: null });
  record("WINNER", 0, null, r1);

  for (let step = 0; step < 300; step++) {
    const last = [...rounds].reverse().find((r) => r.koBracketType === "GRAND_FINAL" || r.koBracketType === "GRAND_FINAL_RESET");
    if (last?.koBracketType === "GRAND_FINAL_RESET") {
      const m = result(last)[0];
      const champ = winnerOf(m);
      return done("reset", champ, champ === m.playerAId ? m.playerBId : m.playerAId);
    }
    if (last?.koBracketType === "GRAND_FINAL") {
      const m = result(last)[0];
      const lp = loadPrev("LOSER");
      const lb = lp?.matchResults[0] ? winnerOf(lp.matchResults[0]) : (lp?.byeSlots[0]?.playerId ?? null);
      if (!lb) return stuck("GF without loser-bracket champion");
      const wb = lb === m.playerAId ? m.playerBId : m.playerAId;
      const adv = planGrandFinalAdvancement(m, wb, lb, opts.mode);
      if (adv.tournamentComplete) return done("grandFinal", adv.championId, adv.runnerUpId);
      if (!adv.resetRound) return stuck("GF unresolved");
      if (adv.resetRound.slots.some((s) => s.playerId && withdrawn.has(s.playerId))) {
        return done("decided", null, null);
      }
      record("GRAND_FINAL_RESET", 0, adv.resetRound.slots);
      continue;
    }

    const rawWinner = loadPrev("WINNER");
    if (!rawWinner) return stuck("no winner round");
    const prevLoser = loadPrev("LOSER");
    // The route's koTotalRounds-based guard.
    let prevWinner = rawWinner;
    if (prevLoser !== null && prevLoser.roundIndex >= koTotalRounds - 1) {
      const fm = rawWinner.matchResults[0];
      const champ = fm ? winnerOf(fm) : (rawWinner.byeSlots[0]?.playerId ?? null);
      if (champ) prevWinner = { ...rawWinner, matchResults: [], byeSlots: [{ slotNumber: 1, playerId: champ }] };
    }
    // Mirrors the route: loser-bracket rests so far and who played a
    // loser-bracket game (waiting droppers have not).
    const { loserByeCounts, loserBracketPlayers } = loserBracketHistory(
      rounds.flatMap((r, i) =>
        r.koBracketType === "LOSER" ? r.games.map((g) => ({ roundNumber: i, white: g.a, black: g.b })) : [],
      ),
    );
    const d = planDoubleElimRounds(prevWinner, prevLoser, { loserByeCounts, withdrawn, loserBracketPlayers });
    if (d.winnerTiedMatches.length + d.loserTiedMatches.length > 0) return stuck("tied match");
    if (d.tournamentComplete) return done("decided", null, null);
    if (d.rounds.length === 0) return stuck("no rounds");
    for (const p of d.rounds) record(p.bracketType as Bracket, p.roundIndex, p.slots);
  }
  return stuck("did not finish");
}
