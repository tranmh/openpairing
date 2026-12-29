import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { logAudit, userActor } from "@/lib/audit";
import { lockTournamentPlayers, lockTournamentRow } from "@/lib/rounds/lock";
import { blocked } from "@/lib/api/route";
import { startedWhere } from "@/lib/player-move";
import {
  AUTO_ASSIGN_GROUPS_REFUSAL,
  canAutoAssignGroups,
  scheveningenGroupsScheduleBoundBlock,
  splitScheveningenGroups,
} from "@/lib/tournament-settings/scheveningen-groups";
import { ROUND_WRITE_TX } from "@/lib/tx-policy";
import type { PutActionContext } from "./context";

/**
 * PUT { action: "autoAssignGroups" }: the Scheveningen groups A / B by rating,
 * for a ROUND_ROBIN in rrMode scheveningen only (`canAutoAssignGroups`;
 * 400 AUTO_ASSIGN_GROUPS_NOT_SCHEVENINGEN otherwise). One transaction: every
 * player of the tournament first (`lockTournamentPlayers`, global lock order
 * in src/lib/rounds/lock.ts), the active players read under that lock, their
 * groups written, the changes audited (none: no entry). Once a round that is
 * not a PENDING placeholder exists: the explained 409
 * SCHEVENINGEN_GROUPS_SCHEDULE_BOUND.
 *
 * Serialised with round generation at the Tournament row (review F5): the
 * player lock is FOR NO KEY UPDATE, which a pairing insert's FK key share
 * does not conflict with; every round-creating transaction takes the
 * Tournament row at its Tournament step (`markStageActive`) and holds it to
 * commit. So, players first, then the Tournament row (`lockTournamentRow`,
 * the global order of src/lib/rounds/lock.ts: Player rows before the
 * Tournament row; afterwards only the players already held are written),
 * then the started rounds are read in a new statement: a generation that
 * held the row has committed and its round is seen. A generation that comes
 * later waits at its own Tournament step (round 1 already at its rating
 * snapshot, an UPDATE of every player) and commits a round planned from the
 * groups as read before this action — open issue (group D, F5): its
 * in-transaction re-check does not compare groups.
 */
export async function autoAssignGroups({ id, tc, tApi, authResult }: PutActionContext): Promise<Response> {
  const tournament = await db.tournament.findUnique({
    where: { id },
    select: { type: true, rrMode: true, sortingDisplay: true },
  });

  if (!tournament) {
    return NextResponse.json({ error: tc("notFound") }, { status: 404 });
  }
  if (!canAutoAssignGroups(tournament)) {
    return NextResponse.json(
      { error: tApi(AUTO_ASSIGN_GROUPS_REFUSAL.key), code: AUTO_ASSIGN_GROUPS_REFUSAL.code },
      { status: 400 },
    );
  }

  const split = await db.$transaction(async (tx) => {
    await lockTournamentPlayers(tx, id);
    await lockTournamentRow(tx, id);
    const paired = await tx.round.findMany({ where: startedWhere(id), select: { roundNumber: true } });
    if (paired.length > 0) blocked(scheveningenGroupsScheduleBoundBlock(paired.map((r) => r.roundNumber)), id);
    const players = await tx.player.findMany({
      where: { tournamentId: id, active: true },
      orderBy: { startingRank: "asc" },
      select: {
        id: true,
        group: true,
        ratingNational: true,
        ratingInternational: true,
      },
    });
    const result = splitScheveningenGroups(players, tournament.sortingDisplay);
    const before = new Map(players.map((p) => [p.id, p.group]));
    for (const a of result.assignments) {
      await tx.player.update({
        where: { id: a.id },
        data: { group: a.group },
      });
    }
    const changed = result.assignments
      .filter((a) => before.get(a.id) !== a.group)
      .map((a) => ({ playerId: a.id, from: before.get(a.id) ?? null, to: a.group }));
    // Nothing regrouped (every group already as split): nothing to audit.
    if (changed.length === 0) return result;
    await logAudit(
      {
        tournamentId: id,
        actor: userActor(authResult.session),
        type: "TOURNAMENT_SETTINGS_UPDATED",
        entity: { type: "tournament", id },
        meta: {
          action: "autoAssignGroups",
          groupA: result.groupA,
          groupB: result.groupB,
          changed,
        },
      },
      tx,
    );
    return result;
  }, ROUND_WRITE_TX);

  return NextResponse.json({ success: true, groupA: split.groupA, groupB: split.groupB });
}
