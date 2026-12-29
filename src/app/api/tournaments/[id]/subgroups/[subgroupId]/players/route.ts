import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { subgroupMembersSchema } from "@/lib/validations/subgroup";
import {
  requireTournamentAccess,
  requireConfigPermission,
} from "@/lib/auth-helpers";
import { getTranslations } from "next-intl/server";
import { logAudit, userActor } from "@/lib/audit";
import { authed, parseBody, pass, route } from "@/lib/api/route";
import { lockTournamentPlayers } from "@/lib/rounds/lock";
import { ROUND_WRITE_TX } from "@/lib/tx-policy";

type Params = { id: string; subgroupId: string };

/**
 * Replace the subgroup's member set: every listed player is assigned to this
 * subgroup (moving them out of another subgroup if needed — a player carries
 * at most one), current members not listed are unassigned.
 */
export const PUT = route<Params>(
  "PUT /api/tournaments/[id]/subgroups/[subgroupId]/players",
  { ns: "common" },
  async (request, { id, subgroupId }) => {
    const tApi = await getTranslations("tournamentApi");

    const authResult = authed(await requireTournamentAccess(id));
    pass(await requireConfigPermission(authResult.permission));

    const { playerIds: requestedIds } = await parseBody(request, subgroupMembersSchema, {
      ns: "apiError",
      key: "invalidInput",
    });

    const subgroup = await db.subgroup.findUnique({
      where: { id: subgroupId, tournamentId: id },
      select: { id: true, players: { select: { id: true } } },
    });
    if (!subgroup) {
      return NextResponse.json(
        { error: tApi("subgroupNotFound") },
        { status: 404 }
      );
    }

    // Every listed player must belong to this tournament — a foreign id is a
    // caller bug, not a partial success.
    const playerIds = [...new Set(requestedIds)];
    if (playerIds.length > 0) {
      const known = await db.player.count({
        where: { id: { in: playerIds }, tournamentId: id },
      });
      if (known !== playerIds.length) {
        return NextResponse.json(
          { error: tApi("subgroupPlayersNotInTournament") },
          { status: 400 }
        );
      }
    }

    const beforeIds = subgroup.players.map((p) => p.id).sort();
    const afterIds = [...playerIds].sort();

    await db.$transaction(async (tx) => {
      // Every player of the tournament in one statement first (global lock
      // order, src/lib/rounds/lock.ts): the two `id IN (…)` updates below
      // lock their rows in their own order, so without it this could hold
      // some players while waiting for others a round-1 rating snapshot or
      // a player deletion's one-statement lock already holds.
      await lockTournamentPlayers(tx, id);
      const toRemove = beforeIds.filter((pid) => !playerIds.includes(pid));
      if (toRemove.length > 0) {
        await tx.player.updateMany({
          where: { id: { in: toRemove }, tournamentId: id },
          data: { subgroupId: null },
        });
      }
      if (playerIds.length > 0) {
        await tx.player.updateMany({
          where: { id: { in: playerIds }, tournamentId: id },
          data: { subgroupId },
        });
      }
      if (
        beforeIds.length !== afterIds.length ||
        beforeIds.some((v, i) => v !== afterIds[i])
      ) {
        await logAudit(
          {
            tournamentId: id,
            actor: userActor(authResult.session),
            type: "SUBGROUP_UPDATED",
            entity: { type: "subgroup", id: subgroupId },
            before: { playerIds: beforeIds },
            after: { playerIds: afterIds },
          },
          tx,
        );
      }
    }, ROUND_WRITE_TX);

    const updated = await db.subgroup.findUnique({
      where: { id: subgroupId },
      include: {
        players: {
          select: { id: true, name: true, startingRank: true },
          orderBy: { startingRank: "asc" },
        },
      },
    });

    return NextResponse.json(updated);
  },
);
