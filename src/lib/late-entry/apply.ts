/**
 * Writers of the missed-round bye rows (docs/plans/arbiter-flexibility.md,
 * Phase 4). They take `tx` and do no audit or backup (src/lib/CLAUDE.md,
 * "Route logic split").
 *
 * The one deliberate write into COMPLETED rounds: a late entrant's bye rows.
 * They never change a round's status. Lock order (src/lib/rounds/lock.ts):
 * the rounds written into are locked first (`lockRounds`, ascending), their
 * status and the entrant's rows in them are re-read under the lock, then the
 * rows under them are written. A transaction that creates the entrant (a
 * new Player / Team row, whose insert holds the key share of the Tournament
 * row) calls `lockMissedRounds` as its first statement, so the rounds still
 * come first; the writers lock them again (held already, no wait). A result entry or a reopen of the same round
 * waits for the lock or is waited for; a round that is no longer COMPLETED
 * when the lock is granted refuses (`LateEntryConflict`, the route's 409).
 */
import type { Prisma } from "@/generated/prisma/client";
import { getByeResult } from "@/lib/pairing/converter";
import { byeBoardSeats, type LineupMember } from "@/lib/pairing/team-board-generator";
import { lockRounds } from "@/lib/rounds/lock";
import { nextTeamMatchNumber } from "@/lib/team/match-order";
import type { LateEntryMessageKey, LateEntryResult, MissedRound } from "./missed-rounds";
import { buildLateEntryByeRows } from "./missed-rounds";

type Tx = Prisma.TransactionClient;

/** A guard that failed under the round lock: the route answers 409 with `tournamentApi.<key>`. */
export class LateEntryConflict extends Error {
  constructor(
    readonly key: LateEntryMessageKey,
    readonly params: Record<string, number>,
  ) {
    super(`LateEntryConflict: ${key}`);
    this.name = "LateEntryConflict";
  }
}

export function isLateEntryConflict(err: unknown): err is LateEntryConflict {
  return err instanceof Error && err.name === "LateEntryConflict";
}

/** What one missed round looked like before and after the write (for the audit entry). */
export interface MissedRoundChange {
  roundNumber: number;
  before: LateEntryResult | null;
  after: LateEntryResult | null;
}

export interface MissedRoundRequest {
  roundNumber: number;
  /** null removes the bye of that round. */
  result: LateEntryResult | null;
}

/**
 * Locks the named rounds of the tournament (`lockRounds`: ascending
 * roundNumber, FOR NO KEY UPDATE). The first statement of a transaction that
 * creates a late entrant with missed rounds — before the entrant row, so the
 * Round rows come first in the global lock order (src/lib/rounds/lock.ts).
 * Nothing to lock for no rounds.
 */
export async function lockMissedRounds(
  tx: Tx,
  tournamentId: string,
  roundNumbers: readonly number[],
): Promise<void> {
  if (roundNumbers.length === 0) return;
  const rounds = await tx.round.findMany({
    where: { tournamentId, roundNumber: { in: [...roundNumbers] } },
    select: { id: true },
  });
  await lockRounds(
    tx,
    rounds.map((r) => r.id),
  );
}

/** Locks the named rounds and returns them with the status committed under the lock. */
async function lockCompletedRounds(
  tx: Tx,
  tournamentId: string,
  roundNumbers: readonly number[],
): Promise<Map<number, string>> {
  await lockMissedRounds(tx, tournamentId, roundNumbers);
  const locked = await tx.round.findMany({
    where: { tournamentId, roundNumber: { in: [...roundNumbers] } },
    select: { id: true, roundNumber: true, status: true },
  });
  const byNumber = new Map(locked.map((r) => [r.roundNumber, r]));
  for (const n of roundNumbers) {
    const round = byNumber.get(n);
    if (!round || round.status !== "COMPLETED") {
      throw new LateEntryConflict("missedRoundNotCompleted", { round: n });
    }
  }
  return new Map(locked.map((r) => [r.roundNumber, r.id]));
}

/**
 * One change per round (decision D8): a round named twice is written once,
 * the later request wins — never two bye rows for one round. The routes
 * refuse a duplicate before (`missedRoundDuplicate`); this keeps the writers
 * safe for any caller (a player move, an MCP tool).
 */
export function onePerRound(changes: readonly MissedRoundRequest[]): MissedRoundRequest[] {
  const perRound = new Map<number, MissedRoundRequest>();
  for (const c of changes) {
    perRound.delete(c.roundNumber);
    perRound.set(c.roundNumber, c);
  }
  return [...perRound.values()];
}

/**
 * A new player's missed rounds: one bye row per round. The rounds must be
 * COMPLETED under the lock; the player is new, so it has no row in them.
 */
export async function insertLateEntryByes(
  tx: Tx,
  input: { tournamentId: string; playerId: string; missedRounds: readonly MissedRound[] },
): Promise<MissedRoundChange[]> {
  return applyMissedRounds(tx, {
    tournamentId: input.tournamentId,
    playerId: input.playerId,
    changes: input.missedRounds,
  });
}

/**
 * Add, change or remove the missed-round byes of an existing player. A round
 * where the player has a game against an opponent is refused; an existing bye
 * row (a late-entry bye, a pairing-allocated bye, a requested bye) is changed
 * or removed. Returns the changes actually made.
 *
 * `onlyEmptyRounds` (a row reactivated by a move back, which played some of
 * the target's rounds before it moved out): a round where the player already
 * has a row — a game or a bye — is left as it is; only the rounds where it
 * has nothing get the requested bye. Decided on the rows read under the lock.
 */
export async function applyMissedRounds(
  tx: Tx,
  input: {
    tournamentId: string;
    playerId: string;
    changes: readonly MissedRoundRequest[];
    onlyEmptyRounds?: boolean;
  },
): Promise<MissedRoundChange[]> {
  if (input.changes.length === 0) return [];
  const requests = onePerRound(input.changes);
  const numbers = requests.map((c) => c.roundNumber);
  const roundIds = await lockCompletedRounds(tx, input.tournamentId, numbers);

  const rows = await tx.pairing.findMany({
    where: {
      roundId: { in: [...roundIds.values()] },
      OR: [{ whitePlayerId: input.playerId }, { blackPlayerId: input.playerId }],
    },
    select: { id: true, roundId: true, blackPlayerId: true, result: true },
  });
  const rowByRound = new Map(rows.map((r) => [r.roundId, r]));

  const changes: MissedRoundChange[] = [];
  const toCreate: MissedRound[] = [];
  for (const change of requests) {
    const roundId = roundIds.get(change.roundNumber)!;
    const row = rowByRound.get(roundId);
    if (row && input.onlyEmptyRounds) continue;
    if (row && row.blackPlayerId !== null) {
      throw new LateEntryConflict("missedRoundHasGame", { round: change.roundNumber });
    }
    const before = (row?.result as LateEntryResult | undefined) ?? null;
    if (before === change.result) continue;
    if (row && change.result === null) {
      await tx.pairing.delete({ where: { id: row.id } });
    } else if (row && change.result !== null) {
      await tx.pairing.update({ where: { id: row.id }, data: { result: change.result } });
    } else if (change.result !== null) {
      toCreate.push({ roundNumber: change.roundNumber, result: change.result });
    }
    changes.push({ roundNumber: change.roundNumber, before, after: change.result });
  }

  if (toCreate.length > 0) {
    const lastBoards = new Map<number, { id: string; lastBoard: number }>();
    for (const m of toCreate) {
      const roundId = roundIds.get(m.roundNumber)!;
      const agg = await tx.pairing.aggregate({ where: { roundId }, _max: { boardNumber: true } });
      lastBoards.set(m.roundNumber, { id: roundId, lastBoard: agg._max.boardNumber ?? 0 });
    }
    for (const row of buildLateEntryByeRows({ playerId: input.playerId, missedRounds: toCreate, rounds: lastBoards })) {
      await tx.pairing.create({ data: row });
    }
  }
  return changes.sort((a, b) => a.roundNumber - b.roundNumber);
}

/**
 * A team's missed rounds. A team bye is the pairing bye: `TeamPairing` with no
 * away team, `homeScore` = boards × `pointsForBye`, board bye rows for the
 * seatable members (the team context scores it `matchPointsForBye` match
 * points and `pointsForBye` × boards board points, the Swiss team engine as a
 * win). A zero-point missed round is no row at all — the team context scores
 * nothing and the engine reads the absent round as `Z`. So `BYE` creates the
 * row, `ZERO_POINT_BYE` / null remove it.
 */
export async function applyTeamMissedRounds(
  tx: Tx,
  input: {
    tournament: { id: string; boardCount: number; pointsForBye: number };
    teamId: string;
    changes: readonly MissedRoundRequest[];
    /** The team's lineup for the board bye rows (withdrawn members are skipped). */
    lineup: readonly LineupMember[];
  },
): Promise<MissedRoundChange[]> {
  if (input.changes.length === 0) return [];
  const { tournament } = input;
  const requests = onePerRound(input.changes);
  const roundIds = await lockCompletedRounds(
    tx,
    tournament.id,
    requests.map((c) => c.roundNumber),
  );
  const rows = await tx.teamPairing.findMany({
    where: {
      roundId: { in: [...roundIds.values()] },
      OR: [{ homeTeamId: input.teamId }, { awayTeamId: input.teamId }],
    },
    select: { id: true, roundId: true, awayTeamId: true },
  });
  const rowByRound = new Map(rows.map((r) => [r.roundId, r]));
  const byeResult = getByeResult(tournament.pointsForBye);

  const changes: MissedRoundChange[] = [];
  for (const change of requests) {
    const roundId = roundIds.get(change.roundNumber)!;
    const row = rowByRound.get(roundId);
    if (row && row.awayTeamId !== null) {
      throw new LateEntryConflict("missedRoundHasGame", { round: change.roundNumber });
    }
    if (change.result === "HALF_POINT_BYE") {
      throw new LateEntryConflict("missedRoundHalfByeTeam", { round: change.roundNumber });
    }
    const before: LateEntryResult | null = row ? "BYE" : null;
    const after: LateEntryResult | null = change.result === "BYE" ? "BYE" : null;
    if (before === after) continue;
    if (row) {
      await tx.boardPairing.deleteMany({ where: { teamPairingId: row.id } });
      await tx.teamPairing.delete({ where: { id: row.id } });
    } else {
      const teamPairing = await tx.teamPairing.create({
        data: {
          roundId,
          homeTeamId: input.teamId,
          awayTeamId: null,
          homeScore: tournament.boardCount * tournament.pointsForBye,
          awayScore: 0,
          // Listed after the round's matches (the round is locked).
          matchNumber: await nextTeamMatchNumber(tx, roundId),
        },
      });
      for (const seat of byeBoardSeats(input.lineup, tournament.boardCount)) {
        await tx.boardPairing.create({
          data: {
            boardNumber: seat.boardNumber,
            whitePlayerId: seat.playerId,
            blackPlayerId: null,
            result: byeResult,
            whiteIsHome: true,
            teamPairingId: teamPairing.id,
          },
        });
      }
    }
    // A zero-point missed round is stored as no row: reported as null.
    changes.push({ roundNumber: change.roundNumber, before, after });
  }
  return changes.sort((a, b) => a.roundNumber - b.roundNumber);
}
