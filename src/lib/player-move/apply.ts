/**
 * The `tx` writers of a player move (`POST /api/tournaments/[id]/players/move`),
 * in the transaction's order: the round locks and the phase under them
 * (`lockMoveRounds`), the Player locks (`lockMovePlayers`), the writes of
 * the locked plan (`applyPlayerMove`: re-point, move back, withdraw-and-copy),
 * the Tournament rows and the phase under them (`lockMoveTournaments`), the
 * final starting ranks and the RR host (`settlePlayerMove`). The route opens
 * the transaction, raises the blocks between the steps and writes the audit
 * entries. Pure rules: `src/lib/player-move.ts`; reads: `./load.ts`.
 */
import type { Prisma } from "@/generated/prisma/client";
import { applyMissedRounds, insertLateEntryByes, type MissedRoundChange } from "@/lib/late-entry/apply";
import type { MissedRound } from "@/lib/late-entry/missed-rounds";
import {
  buildCopiedPlayerData,
  buildMovedPlayerData,
  buildReactivatedData,
  buildWithdrawnSourceData,
  lateEntrySnapshot,
  planPlayerMove,
  startedWhere,
  type MovablePlayer,
  type MovePlan,
} from "@/lib/player-move";
import { lockTournamentPlayers, lockTournamentRounds, lockTournamentRows } from "@/lib/rounds/lock";
import { settleStartingRanks } from "@/lib/starting-rank";
import { findWamGroupChangeBlock } from "@/lib/wam/group-change";

type Tx = Prisma.TransactionClient;

/** A mover as the route read it: the copied fields, its id and starting rank. */
export type MovingPlayer = MovablePlayer & { id: string; startingRank: number };

/**
 * A requested WAM group not applied to a row reactivated on a move back
 * (review F8): the row keeps `group` because the target's schedule pairs it
 * in `rounds` (WAM_GROUP_SCHEDULE_BOUND). `byesOnly`: its only pairing rows
 * there are byes (late-entry byes) — bound all the same (conservative).
 */
export interface GroupKept {
  name: string;
  group: string | null;
  requested: string;
  reason: "WAM_GROUP_SCHEDULE_BOUND";
  rounds: string;
  byesOnly: boolean;
}

/** One move as the PLAYER_MOVED audit records it — the move link a later move back reads. */
export interface PlayerMoveRecord {
  sourcePlayerId: string;
  targetPlayerId: string;
  mode: string;
  missedRounds: MissedRoundChange[];
  sourceRowDeleted?: true;
  /** The requested WAM group was not applied (the answer and the audit say why). */
  groupKept?: GroupKept;
}

/**
 * The rounds of both tournaments first, each ascending, the two
 * tournaments in id order (global lock order, src/lib/rounds/lock.ts):
 * two moves in opposite directions never wait on each other in a
 * cycle; a type conversion or result entry of either side runs before
 * or after. Under the lock the phase is decided again: a round paired
 * meanwhile asks for the acknowledgement it now needs.
 */
export async function lockMoveRounds(tx: Tx, sourceId: string, destinationTournamentId: string): Promise<MovePlan> {
  for (const t of [sourceId, destinationTournamentId].sort()) await lockTournamentRounds(tx, t);
  return planPlayerMove({
    sourceStarted: (await tx.round.count({ where: startedWhere(sourceId) })) > 0,
    destStarted: (await tx.round.count({ where: startedWhere(destinationTournamentId) })) > 0,
  });
}

/**
 * Then the Player rows (global lock order: after the rounds, before
 * the Tournament rows): every player of each tournament in one
 * statement, the two tournaments in id order — the move updates the
 * source's moved rows and, moving back, the target's reactivated rows
 * one by one, so it never holds some of them while waiting for others
 * (the order of the other one-statement Player lockers: round-1 rating
 * snapshot, player deletion). False when a moved player was deleted (or
 * moved away) since the route's read: the route answers the pre-check's
 * 404, not a P2025 500.
 */
export async function lockMovePlayers(
  tx: Tx,
  sourceId: string,
  destinationTournamentId: string,
  movedIds: readonly string[],
): Promise<boolean> {
  const lockedPlayers = new Map<string, string[]>();
  for (const t of [sourceId, destinationTournamentId].sort()) {
    lockedPlayers.set(t, await lockTournamentPlayers(tx, t));
  }
  const lockedSource = new Set(lockedPlayers.get(sourceId));
  return !movedIds.some((pid) => !lockedSource.has(pid));
}

/**
 * The writes of the plan decided under the locks: re-point (and move back
 * into a started target) or withdraw-and-copy. Returns the moves for the
 * audit and the rows entering the target that `settlePlayerMove` ranks.
 */
/**
 * The group a row reactivated on a move back joins (decision 2026-12-13,
 * open-issues A11): the WAM group the move names — unless the target's
 * schedule paired that row already. A paired WAM player keeps their group
 * (WAM_GROUP_SCHEDULE_BOUND, src/lib/wam/group-change.ts: their games would
 * turn into cross-group games), so such a row keeps its own, and the move
 * says so (`kept`, review F8). A row paired only by byes (late-entry byes)
 * counts as paired too — conservative; `byesOnly` names that case.
 */
async function reactivatedGroupData(
  tx: Tx,
  destinationTournamentId: string,
  rowId: string,
  groupData: { group?: string },
): Promise<{ data: { group?: string }; kept?: GroupKept }> {
  if (groupData.group === undefined) return { data: {} };
  const row = await tx.player.findUnique({ where: { id: rowId }, select: { id: true, name: true, group: true } });
  if (!row) return { data: {} };
  const bound = await findWamGroupChangeBlock(tx, destinationTournamentId, row, groupData.group);
  if (!bound) return { data: groupData };
  const games = await tx.pairing.count({
    where: {
      round: { tournamentId: destinationTournamentId },
      blackPlayerId: { not: null },
      OR: [{ whitePlayerId: row.id }, { blackPlayerId: row.id }],
    },
  });
  return {
    data: {},
    kept: {
      name: row.name,
      group: row.group,
      requested: groupData.group,
      reason: "WAM_GROUP_SCHEDULE_BOUND",
      rounds: String(bound.params?.rounds ?? ""),
      byesOnly: games === 0,
    },
  };
}

export async function applyPlayerMove(
  tx: Tx,
  input: {
    sourceId: string;
    destinationTournamentId: string;
    lockedPlan: MovePlan;
    /** The movers, by their source starting rank. */
    ordered: readonly MovingPlayer[];
    /** `ordered`'s ids. */
    movedIds: string[];
    /** Moving back: mover id → the target row reactivated for them. */
    reactivate: ReadonlyMap<string, string>;
    /** A WAM target: the group the rows entering it join (a reactivated row too, unless paired there: `reactivatedGroupData`). */
    groupData: { group?: string };
    missedRounds: readonly MissedRound[];
    /** The source row's withdrawal reason ("moved to B"). */
    withdrawnReason: string;
  },
): Promise<{ moves: PlayerMoveRecord[]; ranked: string[] }> {
  const { sourceId, destinationTournamentId, lockedPlan, ordered, movedIds, reactivate, groupData, missedRounds } = input;
  const reason = input.withdrawnReason;
  // Rows entering the target get a provisional starting rank here and
  // their final one once the move holds the target's Tournament row
  // (`settlePlayerMove`): read before that lock, an add of the
  // same moment took the same number (follow-up F-A1 of FINDING-11).
  const ranked: string[] = [];
  const PROVISIONAL_RANK = 0;
  const moves: PlayerMoveRecord[] = [];
  // A move back applies the missed rounds only where the reactivated row has nothing.
  const reactivatedByes = (playerId: string) =>
    lockedPlan.lateEntryInTarget
      ? applyMissedRounds(tx, {
          tournamentId: destinationTournamentId,
          playerId,
          changes: missedRounds,
          onlyEmptyRounds: true,
        })
      : Promise.resolve([]);

  if (lockedPlan.mode === "repoint") {
    const repointed = ordered.filter((p) => !reactivate.has(p.id));
    for (const p of repointed) {
      await tx.player.update({
        where: { id: p.id },
        data: {
          ...buildMovedPlayerData({ destinationTournamentId, startingRank: PROVISIONAL_RANK }),
          ...groupData,
          ...(lockedPlan.lateEntryInTarget ? lateEntrySnapshot(p) : {}),
        },
      });
      ranked.push(p.id);
    }
    if (repointed.length > 0) {
      await clearSourceBaggage(
        tx,
        sourceId,
        destinationTournamentId,
        repointed.map((p) => p.id),
      );
    }
    // Moving back into the started target (B → A after A → B): the
    // person's withdrawn row there comes back with its games, and the
    // source row — the source has not started, so it holds no game — is
    // deleted with everything that hangs off it (the cascades of the
    // player DELETE: team place, subgroup, stage slots, exclusions,
    // check-ins, forbidden pairs, magic links). Its registration follows
    // the person when the reactivated row has none.
    const keptGroups = new Map<string, GroupKept>();
    for (const p of ordered) {
      const existing = reactivate.get(p.id);
      if (!existing) continue;
      const joined = await reactivatedGroupData(tx, destinationTournamentId, existing, groupData);
      if (joined.kept) keptGroups.set(p.id, joined.kept);
      await tx.player.update({ where: { id: existing }, data: { ...buildReactivatedData(), ...joined.data } });
      if ((await tx.registration.count({ where: { playerId: existing } })) === 0) {
        await tx.registration.updateMany({
          where: { playerId: p.id },
          data: { tournamentId: destinationTournamentId, playerId: existing },
        });
      } else {
        // The person is registered in the target already: the source
        // row's registration would stay behind without a player (the
        // relation sets playerId to null) — an approved entry in the
        // source for someone who plays elsewhere.
        await tx.registration.deleteMany({ where: { playerId: p.id } });
      }
      await tx.player.delete({ where: { id: p.id } });
    }
    for (const p of ordered) {
      const existing = reactivate.get(p.id);
      if (existing) {
        const changes = await reactivatedByes(existing);
        const kept = keptGroups.get(p.id);
        moves.push({
          sourcePlayerId: p.id,
          targetPlayerId: existing,
          mode: "reactivated",
          missedRounds: changes,
          sourceRowDeleted: true,
          ...(kept ? { groupKept: kept } : {}),
        });
        continue;
      }
      const changes = lockedPlan.lateEntryInTarget
        ? await insertLateEntryByes(tx, { tournamentId: destinationTournamentId, playerId: p.id, missedRounds })
        : [];
      moves.push({ sourcePlayerId: p.id, targetPlayerId: p.id, mode: "repointed", missedRounds: changes });
    }
  } else {
    const now = new Date();
    // Who keeps a roster place in the source: a member with board games.
    const boardGames = await tx.boardPairing.findMany({
      where: { OR: [{ whitePlayerId: { in: movedIds } }, { blackPlayerId: { in: movedIds } }] },
      select: { whitePlayerId: true, blackPlayerId: true },
    });
    const withBoardGames = new Set(boardGames.flatMap((b) => [b.whitePlayerId, b.blackPlayerId]));
    for (const p of ordered) {
      await tx.player.update({ where: { id: p.id }, data: buildWithdrawnSourceData({ now, reason }) });
      if (!withBoardGames.has(p.id)) await tx.teamMember.deleteMany({ where: { playerId: p.id } });
      const existing = reactivate.get(p.id);
      let targetPlayerId: string;
      let changes: MissedRoundChange[];
      let kept: GroupKept | undefined;
      if (existing) {
        const joined = await reactivatedGroupData(tx, destinationTournamentId, existing, groupData);
        kept = joined.kept;
        await tx.player.update({ where: { id: existing }, data: { ...buildReactivatedData(), ...joined.data } });
        targetPlayerId = existing;
        changes = await reactivatedByes(existing);
      } else {
        const created = await tx.player.create({
          data: {
            ...buildCopiedPlayerData(p, {
              destinationTournamentId,
              startingRank: PROVISIONAL_RANK,
              destStarted: lockedPlan.lateEntryInTarget,
            }),
            ...groupData,
          } as Prisma.PlayerUncheckedCreateInput,
          select: { id: true },
        });
        targetPlayerId = created.id;
        ranked.push(created.id);
        changes = lockedPlan.lateEntryInTarget
          ? await insertLateEntryByes(tx, { tournamentId: destinationTournamentId, playerId: created.id, missedRounds })
          : [];
      }
      moves.push({
        sourcePlayerId: p.id,
        targetPlayerId,
        mode: existing ? "reactivated" : "copied",
        missedRounds: changes,
        ...(kept ? { groupKept: kept } : {}),
      });
    }
  }
  return { moves, ranked };
}

/** A-scoped rows of re-pointed players (the row now belongs to the target). */
export async function clearSourceBaggage(tx: Tx, sourceId: string, destinationTournamentId: string, movedIds: string[]) {
  await tx.teamMember.deleteMany({ where: { playerId: { in: movedIds } } });
  await tx.forbiddenPair.deleteMany({
    where: {
      tournamentId: sourceId,
      OR: [{ player1Id: { in: movedIds } }, { player2Id: { in: movedIds } }],
    },
  });
  await tx.excludedRound.deleteMany({ where: { playerId: { in: movedIds } } });
  await tx.checkIn.deleteMany({ where: { playerId: { in: movedIds } } });
  // A's stage rosters: every slot of a moved player belongs to a stage of
  // the source (the player was the source's until now).
  await tx.stageSlot.deleteMany({ where: { playerId: { in: movedIds } } });
  // Re-point any registration to the destination so the player's
  // registration record follows them.
  await tx.registration.updateMany({
    where: { playerId: { in: movedIds } },
    data: { tournamentId: destinationTournamentId },
  });
}

/**
 * The Tournament rows last, in id order (`lockTournamentRows`), and the
 * phase as of them — the route compares it with the locked plan. A round
 * generated meanwhile met us here: once we hold the rows, its pairings are
 * committed and visible to the route's re-checks (the generation's own re-check
 * refuses a withdrawn player when we committed first). A round of
 * either side paired since the phase was decided means the writes
 * (`applyPlayerMove`) followed the wrong mode — e.g. a re-point (or a move back that
 * deletes the source row, whose cascade would take the new game with
 * it) out of a source that has just started: refused, rolled back.
 * A round-1 generation of a tournament that had not started when the
 * phase was decided creates a brand-new round the round locks could not
 * see; its Tournament step (markStageActive) locks the same row. If it
 * got there first, it has committed and the re-check sees its
 * round; if the move got there first, the generation waits for this
 * commit and then refuses on the changed participant set (a re-pointed,
 * copied or deleted row; 409 participantsChangedDuringGeneration).
 */
export async function lockMoveTournaments(tx: Tx, sourceId: string, destinationTournamentId: string): Promise<MovePlan> {
  await lockTournamentRows(tx, [sourceId, destinationTournamentId]);
  return planPlayerMove({
    sourceStarted: (await tx.round.count({ where: startedWhere(sourceId) })) > 0,
    destStarted: (await tx.round.count({ where: startedWhere(destinationTournamentId) })) > 0,
  });
}

/** After the Tournament rows and the route's re-checks: the final ranks and the RR host. */
export async function settlePlayerMove(
  tx: Tx,
  input: {
    sourceId: string;
    destinationTournamentId: string;
    lockedPlan: MovePlan;
    ranked: readonly string[];
    movedIds: readonly string[];
    source: { rrHostPlayerId: string | null };
  },
): Promise<void> {
  const { sourceId, destinationTournamentId, lockedPlan, ranked, movedIds, source } = input;
  // The final starting ranks, read under the target's Tournament row: an
  // add that committed before is seen, one waiting for the row reads the
  // maximum after this commit.
  await settleStartingRanks(tx, destinationTournamentId, ranked);

  // Re-point: if the RR host player is being moved out, clear the
  // now-dangling ref (after the Tournament rows: the Tournament step,
  // global lock order). A withdrawn source row stays the host.
  if (lockedPlan.mode === "repoint" && source.rrHostPlayerId && movedIds.includes(source.rrHostPlayerId)) {
    await tx.tournament.update({ where: { id: sourceId }, data: { rrHostPlayerId: null } });
  }
}
