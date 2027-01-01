/**
 * A knockout result changed after a later round was paired from it
 * (altbach-day FINDING-05).
 *
 * Advancement reads the results once, when it pairs the next round; it never
 * rewrites a round already paired. Flipping a decided match afterwards (a
 * reopened round, an approved portal submission, a resolved dispute, another
 * pick for a level match) would leave the player who now lost paired in the
 * next round and the new winner in none. While the later matches of the two
 * players have no result (players only, not teams) the two change seats there:
 * the new winner takes the old one's place and the other way round (decision
 * 2026-12-30). Once one has a result the change is refused with the explained
 * block KO_RESULT_LATER_ROUND: the arbiter clears that result by hand first, or
 * deletes the later rounds (latest first) and pairs again. A correction that keeps the winner (a
 * win into a forfeit win, a typo in a game the match does not hinge on) and
 * the first result of an open match stay free. A double elimination's result
 * entry recalculates both brackets instead, after the arbiter accepted what is
 * lost (ko-recalculate.ts).
 *
 * Covers every bracket round: KNOCKOUT (single and double elimination, the
 * grand final and its reset, tiebreak sub-rounds), KNOCKOUT_TEAM, a knockout
 * or placement stage of a pipeline. Score rounds (Swiss, round robin, WAM
 * groups) never depend on who won.
 *
 * `tx` writers' helpers: the snapshot is taken under the round lock before
 * the write, the check after it, so a refusal rolls the write back. No audit,
 * no translation (src/lib/CLAUDE.md, "Route logic split").
 */
import type { Prisma } from "@/generated/prisma/client";
import type { BlockInstance } from "@/lib/blocks/response";
import {
  individualBracketRounds,
  matchChainOf,
  matchOutcomes,
  teamBracketRounds,
  type BracketRound,
  type MatchOutcome,
} from "@/lib/knockout/bracket-ranking";
import { lowerStarters } from "@/lib/knockout/split-start";
import { lockRounds } from "@/lib/rounds/lock";
import { TEAM_MATCH_ORDER } from "@/lib/team/match-order";
import { recalculateBrackets, type BracketPlace, type RecalculateRequest } from "./ko-recalculate";
import { isBracketRound } from "./round-system";

type Tx = Prisma.TransactionClient;

const ROUND_COLUMNS = {
  id: true,
  tournamentId: true,
  roundNumber: true,
  stageId: true,
  pairingSystem: true,
  koBracketType: true,
  koRoundIndex: true,
  koTiebreakStage: true,
  koParentRoundNumber: true,
  koManualResolutions: true,
  wamPhase: true,
} as const;

const GAME_COLUMNS = {
  pairings: {
    select: { koBracketSlot: true, koMatchNumber: true, gameWeight: true, whitePlayerId: true, blackPlayerId: true, result: true },
  },
  teamPairings: {
    orderBy: TEAM_MATCH_ORDER,
    select: {
      koBracketSlot: true,
      koMatchNumber: true,
      gameWeight: true,
      homeTeamId: true,
      awayTeamId: true,
      homeScore: true,
      awayScore: true,
      boardPairings: { select: { result: true } },
    },
  },
} as const;

/** Who won a match before and after a change; only a decided match counts as "before". */
export function flippedMatches(before: readonly MatchOutcome[], after: readonly MatchOutcome[]): MatchOutcome[] {
  const afterBySlot = new Map(after.map((m) => [m.slot, m]));
  return before.filter((m) => m.winner !== null && afterBySlot.get(m.slot)?.winner !== m.winner);
}

/**
 * The first later round holding a player (or team) of a flipped match, or
 * null. `laterRounds` maps each participant to the first later round they
 * are in.
 */
export function laterRoundOf(flipped: readonly MatchOutcome[], laterRounds: ReadonlyMap<string, number>): number | null {
  let first: number | null = null;
  for (const m of flipped) {
    for (const id of [m.a, m.b]) {
      const n = laterRounds.get(id);
      if (n !== undefined && (first === null || n < first)) first = n;
    }
  }
  return first;
}

/** A bracket round's state before a result write: its matches and the later rounds' participants. */
export interface KoOutcomeSnapshot {
  roundNumber: number;
  team: boolean;
  /** The round's match chain: its classical round and tiebreak sub-rounds. */
  chainRoundIds: string[];
  before: MatchOutcome[];
  laterRounds: Map<string, number>;
  latestRoundNumber: number;
  /** The later rounds, in play order. */
  laterRoundIds: string[];
  /** A double elimination: what its recalculation needs (ko-recalculate.ts). */
  double?: { tournamentId: string; stageId: string | null; splitStart: boolean; round: BracketPlace };
}

/** The brackets only a double elimination has. */
const DOUBLE_ONLY = new Set(["LOSER", "GRAND_FINAL", "GRAND_FINAL_RESET"]);

type LoadedRound = Awaited<ReturnType<typeof loadRounds>>[number];

function loadRounds(tx: Tx, where: Prisma.RoundWhereInput) {
  return tx.round.findMany({
    where,
    orderBy: { roundNumber: "asc" },
    select: { ...ROUND_COLUMNS, ...GAME_COLUMNS },
  });
}

function bracketRounds(rounds: readonly LoadedRound[], team: boolean): BracketRound[] {
  return team ? teamBracketRounds(rounds) : individualBracketRounds(rounds);
}

/**
 * Before a result write of a round (under its lock): null when the round is
 * not a bracket round or no later round of its bracket exists — then nothing
 * can depend on it. The round's whole match chain is read (a changed game of
 * a level classical match moves the winner its tiebreak decided, too); the
 * chain's own sub-rounds are not "later rounds".
 */
export async function snapshotKoOutcome(tx: Tx, roundId: string): Promise<KoOutcomeSnapshot | null> {
  const meta = await tx.round.findUnique({ where: { id: roundId }, select: ROUND_COLUMNS });
  if (!meta) return null;
  const tournament = await tx.tournament.findUnique({ where: { id: meta.tournamentId }, select: { type: true } });
  const stage =
    !meta.pairingSystem && meta.stageId
      ? await tx.stage.findUnique({ where: { id: meta.stageId }, select: { pairingSystem: true } })
      : null;
  if (!isBracketRound({ ...meta, stagePairingSystem: stage?.pairingSystem ?? null }, tournament?.type ?? "")) return null;

  // Every round of the bracket (the stage's, in a pipeline), this one included.
  const rounds = await loadRounds(tx, {
    tournamentId: meta.tournamentId,
    ...(meta.stageId ? { stageId: meta.stageId } : {}),
  });
  if (!rounds.some((r) => r.roundNumber > meta.roundNumber)) return null;
  const team = rounds.some((r) => r.teamPairings.length > 0);
  const chain = matchChainOf(bracketRounds(rounds, team), meta.roundNumber);
  const chainNumbers = new Set(chain.map((r) => r.roundNumber));
  chainNumbers.add(meta.roundNumber);

  const later = rounds.filter((r) => r.roundNumber > meta.roundNumber && !chainNumbers.has(r.roundNumber));
  if (later.length === 0) return null;
  const laterRounds = new Map<string, number>();
  for (const r of later) {
    const ids = team
      ? r.teamPairings.flatMap((tp) => [tp.homeTeamId, tp.awayTeamId])
      : r.pairings.flatMap((p) => [p.whitePlayerId, p.blackPlayerId]);
    for (const id of ids) if (id && !laterRounds.has(id)) laterRounds.set(id, r.roundNumber);
  }
  return {
    roundNumber: meta.roundNumber,
    team,
    chainRoundIds: rounds.filter((r) => chainNumbers.has(r.roundNumber)).map((r) => r.id),
    before: matchOutcomes(chain),
    laterRounds,
    latestRoundNumber: later[later.length - 1].roundNumber,
    laterRoundIds: later.map((r) => r.id),
    // A later round exists: in a double elimination one of them is of the loser bracket or behind it.
    ...(rounds.some((r) => DOUBLE_ONLY.has(r.koBracketType ?? ""))
      ? { double: { tournamentId: meta.tournamentId, stageId: meta.stageId, splitStart: lowerStarters(bracketRounds(rounds, team)).size > 0, round: meta } }
      : {}),
  };
}

/** KO_RESULT_LATER_ROUND for a change that flips a match a later round was paired from. */
export function koLaterRoundBlock(snapshot: KoOutcomeSnapshot, laterRound: number): BlockInstance {
  const params = { roundNumber: snapshot.roundNumber, laterRound, latestRound: snapshot.latestRoundNumber };
  return {
    code: "KO_RESULT_LATER_ROUND",
    error: { ns: "tournamentApi", key: "koResultChangesLaterRound", params },
    params,
    workaroundParams: { deleteRound: { roundNumber: snapshot.latestRoundNumber } },
  };
}

/**
 * After the write (same transaction): the block when a decided match now has
 * another winner (or none) while a later round holds one of its players. The
 * round is re-read, so a stored pick for a level match counts too.
 */
export async function koOutcomeChangeBlock(
  tx: Tx,
  snapshot: KoOutcomeSnapshot | null,
  recalculate?: RecalculateRequest,
): Promise<BlockInstance | null> {
  if (!snapshot) return null;
  const chain = bracketRounds(await loadRounds(tx, { id: { in: snapshot.chainRoundIds } }), snapshot.team);
  const after = matchOutcomes(chain);
  const flipped = flippedMatches(snapshot.before, after);
  const laterRound = laterRoundOf(flipped, snapshot.laterRounds);
  if (laterRound === null) return null;
  if (await changeSeatsInLaterRounds(tx, snapshot, flipped, after)) return null;
  // Double elimination, entered by the arbiter: both brackets again from here on, once accepted.
  if (recalculate && snapshot.double && !snapshot.team) {
    const affected = flipped
      .filter((m) => snapshot.laterRounds.has(m.a) || snapshot.laterRounds.has(m.b))
      .map((m) => ({ a: m.a, b: m.b, winner: after.find((x) => x.slot === m.slot)?.winner ?? null }));
    const answer = await recalculateBrackets(tx, { ...snapshot.double, laterRoundIds: snapshot.laterRoundIds, latestRoundNumber: snapshot.latestRoundNumber, flipped: affected }, recalculate);
    if (answer !== "impossible") return answer;
  }
  return koLaterRoundBlock(snapshot, laterRound);
}

/**
 * The players of every flipped match change seats in the later rounds — only
 * when all of their matches there are untouched (no result, no online or
 * matched broadcast game, no result sent in). True when done. A match that
 * lost its winner without getting another one (a result cleared) has nobody
 * to seat: false.
 */
async function changeSeatsInLaterRounds(
  tx: Tx,
  snapshot: KoOutcomeSnapshot,
  flipped: readonly MatchOutcome[],
  after: readonly MatchOutcome[],
): Promise<boolean> {
  if (snapshot.team) return false;
  const affected = flipped.filter((m) => snapshot.laterRounds.has(m.a) || snapshot.laterRounds.has(m.b));
  if (affected.some((m) => !after.find((x) => x.slot === m.slot)?.winner)) return false;
  // Later rounds after this one (held): ascending, the global lock order.
  await lockRounds(tx, snapshot.laterRoundIds);
  const other = new Map(affected.flatMap((m) => [[m.a, m.b], [m.b, m.a]] as const));
  const ids = [...other.keys()];
  const games = await tx.pairing.findMany({
    where: {
      roundId: { in: snapshot.laterRoundIds },
      OR: [{ whitePlayerId: { in: ids } }, { blackPlayerId: { in: ids } }],
    },
    select: {
      id: true,
      whitePlayerId: true,
      blackPlayerId: true,
      result: true,
      onlineGame: { select: { id: true } },
      broadcastGame: { select: { id: true } },
      _count: { select: { resultSubmissions: true } },
    },
  });
  const untouched = games.every(
    (g) => g.blackPlayerId === null || (g.result === "NOT_PLAYED" && !g.onlineGame && !g.broadcastGame && g._count.resultSubmissions === 0),
  );
  if (!untouched) return false;
  for (const g of games) {
    await tx.pairing.update({
      where: { id: g.id },
      data: {
        whitePlayerId: other.get(g.whitePlayerId) ?? g.whitePlayerId,
        blackPlayerId: g.blackPlayerId && (other.get(g.blackPlayerId) ?? g.blackPlayerId),
      },
    });
  }
  return true;
}
