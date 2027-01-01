import { roundPoints, weightOf } from "@/lib/match-format/sections";
import { resolveTiedResults } from "./manual-resolutions";
import { lowerStarters } from "./split-start";
import type { KoMatchResult, KoRankingEntry } from "./types";

/**
 * The ranking of a knockout bracket from its rounds — the arbiter standings,
 * a knockout stage's table and the Endstand read it. Pure.
 *
 * Every entrant of the bracket is listed from its first round on (altbach-day
 * FINDING-30: before any result nobody is ahead of anybody, and the black
 * players were missing). Only a decided match eliminates: its result cannot
 * change any more (the lead exceeds the games still open, or the arbiter
 * picked the winner of a level match; a drawn Armageddon goes to black). A
 * match still open or level keeps both players in.
 *
 * - Players still in share rank 1 (the champion alone, once the bracket is
 *   decided).
 * - Single elimination: the loser of bracket round `i` (of `T`) is placed in
 *   its band, 2^(T-1-i)+1 — the final's loser 2, the semi-finals' 3, … A
 *   played third-place match splits 3 and 4 (FINDING-04).
 * - Double elimination: out with the second loss, or with the lost grand
 *   final under SINGLE_FINAL; the later the elimination, the better the rank
 *   (competition ranking after the players still in) — the grand-final
 *   winner from the loser bracket is the champion (RISK-008).
 * - A player still in who is left out of the next round of their bracket —
 *   withdrawn, their opponent advanced by a bye (FINDING-07) — is out in that
 *   round.
 * - A withdrawn player still in whose next round was never paired — the
 *   bracket was decided without them: a finalist withdrawn before the final,
 *   a grand-final participant before the grand final or its reset — is out
 *   behind the players still in (follow-up F-A7): single elimination in the
 *   band of the round they left, double elimination right after the players
 *   still in. A withdrawn player in a match still open stays in (the arbiter
 *   scores the forfeit). When every player still in withdrew, nobody takes
 *   the title: they keep sharing rank 1.
 */

/** One stored game (or team match game) of a bracket round. */
export interface BracketGame {
  slot: number | null;
  matchNumber: number | null;
  /** White player / home team. */
  a: string;
  /** Black player / away team; null = a bye row. */
  b: string | null;
  aScore: number;
  bScore: number;
  /** Units still to play (an open game; the open boards of a team match), each times the game's weight. */
  open: number;
}

export interface BracketRound {
  roundNumber: number;
  koBracketType: string | null;
  koRoundIndex: number | null;
  koTiebreakStage: string | null;
  koParentRoundNumber: number | null;
  koManualResolutions: unknown;
  games: BracketGame[];
}

export interface BracketRankingInput {
  rounds: readonly BracketRound[];
  /** Rounds of the winner bracket (`Tournament.koTotalRounds`); derived from round 1 when unknown. */
  koTotalRounds: number | null;
  /** `koBracketFormat`; a bracket with loser-bracket or grand-final rounds is double elimination anyway. */
  doubleElimination: boolean;
  grandFinalMode: "SINGLE_FINAL" | "BRACKET_RESET" | null;
  /** Withdrawn players (teams): `Player.active` / `Team.active` false. */
  withdrawn?: ReadonlySet<string>;
}

/**
 * The withdrawn players still in who play no open match, when somebody still
 * in did not withdraw (else nobody is behind anybody: they keep rank 1).
 */
function withdrawnLeftOut(stillIn: Iterable<string>, pending: ReadonlySet<string>, withdrawn: ReadonlySet<string>): string[] {
  const ids = [...stillIn];
  const out = ids.filter((id) => withdrawn.has(id) && !pending.has(id));
  return out.length < ids.length ? out : [];
}

const BRACKET_TYPES = ["WINNER", "LOSER", "THIRD_PLACE", "GRAND_FINAL", "GRAND_FINAL_RESET"];

/** Game points of an individual result, white then black; `open` for a game not played yet. */
export function gamePoints(result: string): { white: number; black: number; open: number } {
  switch (result) {
    case "WHITE_WIN":
    case "WHITE_WIN_FORFEIT":
      return { white: 1, black: 0, open: 0 };
    case "BLACK_WIN":
    case "BLACK_WIN_FORFEIT":
      return { white: 0, black: 1, open: 0 };
    case "DRAW":
    case "DRAW_FORFEIT":
      return { white: 0.5, black: 0.5, open: 0 };
    case "NOT_PLAYED":
      return { white: 0, black: 0, open: 1 };
    default:
      return { white: 0, black: 0, open: 0 };
  }
}

interface Chain {
  head: BracketRound;
  rounds: BracketRound[];
}

/** A classical round with its tiebreak sub-rounds (walked back through `koParentRoundNumber`). */
function chainsOf(rounds: readonly BracketRound[]): Chain[] {
  const byNumber = new Map(rounds.map((r) => [r.roundNumber, r]));
  const chains = new Map<number, Chain>();
  for (const r of [...rounds].sort((x, y) => x.roundNumber - y.roundNumber)) {
    if (r.koTiebreakStage === null) {
      chains.set(r.roundNumber, { head: r, rounds: [r] });
      continue;
    }
    let cursor: BracketRound = r;
    for (let depth = 0; cursor.koParentRoundNumber !== null && depth < 8; depth++) {
      const parent = byNumber.get(cursor.koParentRoundNumber);
      if (!parent) break;
      cursor = parent;
    }
    let chain = cursor.koTiebreakStage === null ? chains.get(cursor.roundNumber) : undefined;
    if (!chain) {
      // A broken parent link: the classical round of the same bracket and index.
      chain = [...chains.values()].find(
        (c) => c.head.koBracketType === r.koBracketType && c.head.koRoundIndex === r.koRoundIndex,
      );
    }
    chain?.rounds.push(r);
  }
  return [...chains.values()].sort((x, y) => x.head.roundNumber - y.head.roundNumber);
}

/**
 * Every bracket round with its tiebreak sub-rounds folded in (the classical
 * round first), in play order: one entry per bracket round, as the ranking
 * and the knockout progress table (`src/lib/reports/knockout-progress.ts`)
 * read them.
 */
export function bracketMatchChains(rounds: readonly BracketRound[]): BracketRound[][] {
  return chainsOf(rounds).map((c) => c.rounds);
}

/**
 * Rounds of the winner bracket: `koTotalRounds` when known, else derived from
 * round 1's slots and the winner-bracket rounds seen (the ranking's bands and
 * the round labels "Final", "Semi-final", … count from it).
 */
export function bracketWinnerRounds(rounds: readonly BracketRound[], koTotalRounds: number | null): number {
  const winner = chainsOf(rounds).filter((c) => c.head.koBracketType === "WINNER" || c.head.koBracketType === null);
  return winnerBracketDepth(koTotalRounds, winner);
}

/**
 * The classical round holding `roundNumber` with its tiebreak sub-rounds (the
 * classical round first): one match chain, as `matchOutcomes` reads it.
 */
export function matchChainOf(rounds: readonly BracketRound[], roundNumber: number): BracketRound[] {
  return chainsOf(rounds).find((c) => c.rounds.some((r) => r.roundNumber === roundNumber))?.rounds ?? [];
}

interface ChainOutcome {
  participants: Set<string>;
  decided: { winner: string; loser: string }[];
  /** Both players of a match still open or level. */
  pending: Set<string>;
}

/** One match of a bracket round (with its tiebreak sub-rounds), as far as it is decided. */
export interface MatchOutcome {
  slot: number;
  /** Game-1 white / home, game-1 black / away. */
  a: string;
  b: string;
  /** Null while the match is open or level without the arbiter's pick. */
  winner: string | null;
}

/**
 * The matches of a classical round and its tiebreak sub-rounds (`rounds`,
 * the classical round first). A match is decided when its result cannot
 * change any more: the lead exceeds the games still open, the arbiter picked
 * the winner of a level match, or a level Armageddon (black has draw odds).
 */
export function matchOutcomes(rounds: readonly BracketRound[]): MatchOutcome[] {
  if (rounds.length === 0) return [];
  // Anchor each slot on game 1 of the classical round; reattribute every
  // game's points by who played it.
  const anchor = new Map<number, { a: string; b: string }>();
  for (const g of [...rounds[0].games].sort((x, y) => (x.matchNumber ?? 1) - (y.matchNumber ?? 1))) {
    if (g.slot === null || g.b === null || anchor.has(g.slot)) continue;
    anchor.set(g.slot, { a: g.a, b: g.b });
  }
  const totals = new Map<number, KoMatchResult & { open: number }>();
  for (const r of rounds) {
    for (const g of r.games) {
      if (g.slot === null || g.b === null) continue;
      const c = anchor.get(g.slot);
      if (!c) continue;
      const aFirst = g.a === c.a;
      const t = totals.get(g.slot) ?? { slotNumber: g.slot, playerAId: c.a, playerBId: c.b, playerAScore: 0, playerBScore: 0, open: 0 };
      t.playerAScore = roundPoints(t.playerAScore + (aFirst ? g.aScore : g.bScore));
      t.playerBScore = roundPoints(t.playerBScore + (aFirst ? g.bScore : g.aScore));
      t.open = roundPoints(t.open + g.open);
      // Teams keep the colours of game 1 in the Armageddon.
      if (r.koTiebreakStage === "ARMAGEDDON") t.levelGoesTo = aFirst ? c.b : c.a;
      totals.set(g.slot, t);
    }
  }
  const raw = [...totals.values()].sort((x, y) => x.slotNumber - y.slotNumber);
  // Stored picks of the arbiter, the deepest round's first (as advancement reads them).
  let resolved: KoMatchResult[] = raw;
  for (let i = rounds.length - 1; i >= 0; i--) {
    resolved = resolveTiedResults(resolved, rounds[i].koManualResolutions);
  }
  return raw.map((m, i) => {
    const r = resolved[i];
    const picked = r.playerAScore !== m.playerAScore || r.playerBScore !== m.playerBScore;
    const diff = roundPoints(r.playerAScore - r.playerBScore);
    let winner: string | null = null;
    if (picked || (diff !== 0 && Math.abs(diff) > m.open)) winner = diff > 0 ? r.playerAId : r.playerBId;
    // Only a match with an Armageddon of its own: the others of the round may still be level.
    else if (diff === 0 && m.open === 0 && m.levelGoesTo) winner = m.levelGoesTo;
    return { slot: m.slotNumber, a: m.playerAId, b: m.playerBId, winner };
  });
}

/**
 * The matches of one match chain (a classical round and its tiebreak
 * sub-rounds, the classical round first) still without a winner: open, or
 * level without the arbiter's pick (`matchOutcomes`). What the knockout
 * generator breaks with a tiebreak sub-round (or answers KO_MATCH_TIED), and
 * what keeps a bracket from counting as decided — one rule for both.
 */
export function undecidedMatches(chain: readonly BracketRound[]): MatchOutcome[] {
  return matchOutcomes(chain).filter((m) => m.winner === null);
}

/**
 * Whether the end of a single-elimination bracket is still undecided once its
 * final was played: the final (the deepest winner-bracket round, its tiebreak
 * sub-rounds included) has a match without a winner, or — with a third-place
 * match (`koThirdPlaceMatch`) — the third-place match has. A level match is
 * not decided until its tiebreak sub-round, Armageddon or the arbiter's pick
 * decides it, so neither the stage close nor the generation's "bracket
 * decided" may come before. No third-place round (a semi-final loser
 * withdrew) leaves only the final.
 */
export function singleEliminationEndUndecided(
  rounds: readonly BracketRound[],
  options: { thirdPlaceMatch: boolean },
): boolean {
  const chains = chainsOf(rounds.filter((r) => r.games.length > 0));
  const final = chains
    .filter((c) => (c.head.koBracketType ?? "WINNER") === "WINNER")
    .reduce<Chain | null>(
      (best, c) =>
        best === null ||
        (c.head.koRoundIndex ?? 0) > (best.head.koRoundIndex ?? 0) ||
        ((c.head.koRoundIndex ?? 0) === (best.head.koRoundIndex ?? 0) && c.head.roundNumber > best.head.roundNumber)
          ? c
          : best,
      null,
    );
  if (final && undecidedMatches(final.rounds).length > 0) return true;
  if (!options.thirdPlaceMatch) return false;
  return chains.some((c) => c.head.koBracketType === "THIRD_PLACE" && undecidedMatches(c.rounds).length > 0);
}

function outcomeOf(chain: Chain): ChainOutcome {
  const participants = new Set<string>();
  for (const r of chain.rounds) {
    for (const g of r.games) {
      participants.add(g.a);
      if (g.b !== null) participants.add(g.b);
    }
  }
  const decided: ChainOutcome["decided"] = [];
  const pending = new Set<string>();
  for (const m of matchOutcomes(chain.rounds)) {
    if (m.winner !== null) decided.push({ winner: m.winner, loser: m.winner === m.a ? m.b : m.a });
    else {
      pending.add(m.a);
      pending.add(m.b);
    }
  }
  return { participants, decided, pending };
}

/** Rounds of the winner bracket: the persisted value, else from round 1's slots, else from the rounds seen. */
function winnerBracketDepth(koTotalRounds: number | null, winnerChains: Chain[]): number {
  if (koTotalRounds && koTotalRounds > 0) return koTotalRounds;
  const first = winnerChains.find((c) => (c.head.koRoundIndex ?? 0) === 0) ?? winnerChains[0];
  const slots = new Set(first?.head.games.map((g, i) => (g.slot !== null ? `s${g.slot}` : `r${i}`)) ?? []);
  const fromSlots = slots.size > 0 ? Math.max(1, Math.ceil(Math.log2(slots.size * 2))) : 1;
  const seen = Math.max(0, ...winnerChains.map((c) => (c.head.koRoundIndex ?? 0) + 1));
  return Math.max(fromSlots, seen);
}

function singleElimination(chains: Chain[], koTotalRounds: number | null, withdrawn: ReadonlySet<string>): KoRankingEntry[] {
  const winner = chains.filter((c) => c.head.koBracketType === "WINNER" || c.head.koBracketType === null);
  const depth = winnerBracketDepth(koTotalRounds, winner);
  const alive = new Set<string>();
  const outAt = new Map<string, number>();
  let pendingBefore = new Set<string>();
  let lastIndex = -1;

  winner.forEach((chain, position) => {
    const index = chain.head.koRoundIndex ?? position;
    const outcome = outcomeOf(chain);
    // Still in, but not in this round: out here (a level match settled by a
    // round made by hand: out in that match's round).
    for (const id of [...alive]) {
      if (outcome.participants.has(id)) continue;
      alive.delete(id);
      outAt.set(id, pendingBefore.has(id) ? Math.max(0, index - 1) : index);
    }
    for (const id of outcome.participants) if (!outAt.has(id)) alive.add(id);
    for (const { loser } of outcome.decided) {
      alive.delete(loser);
      outAt.set(loser, index);
    }
    pendingBefore = outcome.pending;
    lastIndex = index;
  });

  // Withdrawn while still in, the next round never paired (F-A7): out in it.
  for (const id of withdrawnLeftOut(alive, pendingBefore, withdrawn)) {
    alive.delete(id);
    outAt.set(id, lastIndex + 1);
  }

  const rankOf = (index: number) => Math.pow(2, Math.max(0, depth - 1 - index)) + 1;
  const ranks = new Map<string, number>();
  for (const id of alive) ranks.set(id, 1);
  for (const [id, index] of outAt) ranks.set(id, rankOf(index));

  // The third-place match: its winner third, its loser fourth. Level, with
  // one player withdrawn: a walkover for the other one (the generator pairs
  // no tiebreak game with a withdrawn player).
  for (const chain of chains.filter((c) => c.head.koBracketType === "THIRD_PLACE")) {
    for (const m of matchOutcomes(chain.rounds)) {
      const open = chain.rounds.some((r) => r.games.some((g) => g.slot === m.slot && g.open > 0));
      const walkover =
        m.winner === null && !open && withdrawn.has(m.a) !== withdrawn.has(m.b) ? (withdrawn.has(m.a) ? m.b : m.a) : null;
      const w = m.winner ?? walkover;
      if (w === null) continue;
      const l = w === m.a ? m.b : m.a;
      if (ranks.has(w)) ranks.set(w, 3);
      if (ranks.has(l)) ranks.set(l, 4);
    }
  }
  return [...ranks].map(([playerId, rank]) => ({ playerId, rank })).sort((a, b) => a.rank - b.rank);
}

function doubleElimination(
  chains: Chain[],
  grandFinalMode: BracketRankingInput["grandFinalMode"],
  withdrawn: ReadonlySet<string>,
): KoRankingEntry[] {
  const losses = new Map<string, number>();
  /** The loser round index that takes a player in after the first loss. */
  const droppedFrom = new Map<string, number>();
  const outAt = new Map<string, number>();
  const everyone = new Set<string>();
  const finalists = new Set<string>();
  // Who started in the loser bracket (a split start) is one loss short from
  // the first game on, and that bracket is one round ahead.
  const starters = lowerStarters(chains.map((c) => c.head));
  for (const id of starters) losses.set(id, 1);
  const ahead1 = starters.size > 0 ? 1 : 0;

  const bracket = (type: string) => chains.filter((c) => (c.head.koBracketType ?? "WINNER") === type);
  for (const chain of chains) {
    const type = chain.head.koBracketType ?? "WINNER";
    if (type === "THIRD_PLACE") continue;
    const time = chain.head.roundNumber;
    const outcome = outcomeOf(chain);
    for (const id of outcome.participants) everyone.add(id);
    const final = type === "GRAND_FINAL" || type === "GRAND_FINAL_RESET";
    if (final) for (const id of outcome.participants) finalists.add(id);
    for (const { winner: w, loser } of outcome.decided) {
      const n = (losses.get(loser) ?? 0) + 1;
      losses.set(loser, n);
      if (type === "WINNER" && n === 1) droppedFrom.set(loser, (chain.head.koRoundIndex ?? 0) + ahead1);
      const singleFinal = type === "GRAND_FINAL" && (grandFinalMode ?? "SINGLE_FINAL") === "SINGLE_FINAL";
      // Out with the second loss; a grand final under SINGLE_FINAL, a reset,
      // or a grand final the winner-bracket champion won decides the title.
      if (n >= 2 || singleFinal || type === "GRAND_FINAL_RESET" || (final && (losses.get(w) ?? 0) === 0)) {
        outAt.set(loser, time);
      }
    }
  }

  // Still in, but left out of the round their bracket went on with (a
  // withdrawal: the next round was paired without them): out there.
  const latestOf = (list: Chain[]) =>
    list.length === 0
      ? null
      : list.reduce((best, c) => ((c.head.koRoundIndex ?? 0) >= (best.head.koRoundIndex ?? 0) ? c : best));
  const latestWinner = latestOf(bracket("WINNER"));
  const loserChains = bracket("LOSER");
  const latestLoser = latestOf(loserChains);
  const inChain = (c: Chain | null, id: string) => c !== null && outcomeOf(c).participants.has(id);
  for (const id of everyone) {
    if (outAt.has(id) || finalists.has(id)) continue;
    const n = losses.get(id) ?? 0;
    if (n === 0) {
      if (latestWinner && !inChain(latestWinner, id)) outAt.set(id, latestWinner.head.roundNumber);
      continue;
    }
    // One loss: in the loser bracket once the round taking them in exists.
    const intake = droppedFrom.get(id);
    const intakeExists = loserChains.some((c) => (c.head.koRoundIndex ?? 0) >= (intake ?? 0));
    if (intake !== undefined && !intakeExists) continue;
    if (latestLoser && !inChain(latestLoser, id)) outAt.set(id, latestLoser.head.roundNumber);
  }

  // Withdrawn while still in, their next round never paired (F-A7): out
  // after everybody else, right behind the players still in.
  const pending = new Set(chains.flatMap((c) => [...outcomeOf(c).pending]));
  const lastTime = Math.max(0, ...chains.map((c) => c.head.roundNumber));
  for (const id of withdrawnLeftOut(
    [...everyone].filter((id) => !outAt.has(id)),
    pending,
    withdrawn,
  )) {
    outAt.set(id, lastTime + 1);
  }

  const entries: KoRankingEntry[] = [];
  const stillIn = [...everyone].filter((id) => !outAt.has(id));
  for (const id of stillIn) entries.push({ playerId: id, rank: 1 });
  const byTime = [...outAt].sort((a, b) => b[1] - a[1]);
  let ahead = stillIn.length;
  let i = 0;
  while (i < byTime.length) {
    const time = byTime[i][1];
    const group = byTime.filter(([, t]) => t === time);
    for (const [id] of group) entries.push({ playerId: id, rank: ahead + 1 });
    ahead += group.length;
    i += group.length;
  }
  return entries;
}

/**
 * Bracket order of a round's games: by slot (a row without one last), then
 * game number, then player id. The callers read `Pairing` / `TeamPairing`
 * rows ordered by `koMatchNumber` only — the game number, equal for every
 * match of the round — so the rows of one round came in the database's
 * physical order, and entrants sharing a rank (the players still in, those
 * out in the same round) were listed in that order: different on PostgreSQL
 * and PGlite (the sync driver's shadow run, "knockout double bracket-reset —
 * standings").
 */
function byBracketPosition(x: BracketGame, y: BracketGame): number {
  const last = Number.MAX_SAFE_INTEGER;
  return (
    (x.slot ?? last) - (y.slot ?? last) ||
    (x.matchNumber ?? 1) - (y.matchNumber ?? 1) ||
    (x.a < y.a ? -1 : x.a > y.a ? 1 : 0)
  );
}

export function buildBracketRanking(input: BracketRankingInput): KoRankingEntry[] {
  // A round made by hand that holds no game yet says nothing about anybody.
  const rounds = input.rounds
    .filter((r) => r.games.length > 0 && (r.koBracketType === null || BRACKET_TYPES.includes(r.koBracketType)))
    .map((r) => ({ ...r, games: [...r.games].sort(byBracketPosition) }));
  const chains = chainsOf(rounds);
  const double =
    input.doubleElimination ||
    rounds.some((r) => r.koBracketType === "LOSER" || r.koBracketType === "GRAND_FINAL" || r.koBracketType === "GRAND_FINAL_RESET");
  const withdrawn = input.withdrawn ?? new Set<string>();
  return double
    ? doubleElimination(chains, input.grandFinalMode, withdrawn)
    : singleElimination(chains, input.koTotalRounds, withdrawn);
}

/** Individual rounds as the ranking reads them (`Pairing` rows). */
export function individualBracketRounds(
  rounds: readonly (Omit<BracketRound, "games"> & {
    pairings: readonly { koBracketSlot: number | null; koMatchNumber: number | null; whitePlayerId: string; blackPlayerId: string | null; result: string; gameWeight?: number | null }[];
  })[],
): BracketRound[] {
  return rounds.map(({ pairings, ...r }) => ({
    ...r,
    games: pairings.map((p) => {
      const pts = p.blackPlayerId === null ? { white: 0, black: 0, open: 0 } : gamePoints(p.result);
      // A drawn Armageddon: 1 for Black, ½ for White, as `aggregateAcrossTiebreakChain` scores it.
      if (r.koTiebreakStage === "ARMAGEDDON" && pts.white === 0.5 && pts.black === 0.5) pts.black = 1;
      const weight = weightOf(p);
      return {
        slot: p.koBracketSlot,
        matchNumber: p.koMatchNumber,
        a: p.whitePlayerId,
        b: p.blackPlayerId,
        aScore: pts.white * weight,
        bScore: pts.black * weight,
        open: pts.open * weight,
      };
    }),
  }));
}

/** Team rounds as the ranking reads them (`TeamPairing` rows with their boards' results). */
export function teamBracketRounds(
  rounds: readonly (Omit<BracketRound, "games"> & {
    teamPairings: readonly {
      koBracketSlot: number | null;
      koMatchNumber: number | null;
      homeTeamId: string;
      awayTeamId: string | null;
      homeScore: number;
      awayScore: number;
      gameWeight?: number | null;
      boardPairings?: readonly { result: string }[];
    }[];
  })[],
): BracketRound[] {
  return rounds.map(({ teamPairings, ...r }) => ({
    ...r,
    games: teamPairings.map((tp) => ({
      slot: tp.koBracketSlot,
      matchNumber: tp.koMatchNumber,
      a: tp.homeTeamId,
      b: tp.awayTeamId,
      aScore: tp.awayTeamId === null ? 0 : tp.homeScore * weightOf(tp),
      bScore: tp.awayTeamId === null ? 0 : tp.awayScore * weightOf(tp),
      open: tp.awayTeamId === null ? 0 : (tp.boardPairings ?? []).filter((bp) => bp.result === "NOT_PLAYED").length * weightOf(tp),
    })),
  }));
}
