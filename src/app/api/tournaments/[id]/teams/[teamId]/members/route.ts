// src/app/api/tournaments/[id]/teams/[teamId]/members/route.ts
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { memberAssignmentSchema } from "@/lib/validations/team";
import { duplicateLineupPlayer } from "@/lib/team/check-order";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { getTranslations } from "next-intl/server";
import { logAudit, userActor } from "@/lib/audit";
import { authed, parseBody, route } from "@/lib/api/route";

type Params = { id: string; teamId: string };

export const PUT = route<Params>(
  "PUT /api/tournaments/[id]/teams/[teamId]/members",
  { ns: "common" },
  async (request, { id, teamId }) => {
    const tApi = await getTranslations("tournamentApi");
    const authResult = authed(await requireTournamentAccess(id));

    const team = await db.team.findUnique({
      where: { id: teamId, tournamentId: id },
    });
    if (!team) {
      return NextResponse.json({ error: tApi("teamNotFound") }, { status: 404 });
    }

    const { members } = await parseBody(request, memberAssignmentSchema, {
      ns: "common",
      key: "validationFailed",
    });

    // Validate all players belong to this tournament
    if (members.length > 0) {
      const playerIds = members.map((m) => m.playerId);
      const players = await db.player.findMany({
        where: { id: { in: playerIds }, tournamentId: id },
        select: { id: true, name: true },
      });
      // One player on two boards: named, with the boards (it used to read
      // "players do not belong to this tournament").
      const duplicate = duplicateLineupPlayer(members);
      if (duplicate) {
        const name = players.find((p) => p.id === duplicate.playerId)?.name ?? duplicate.playerId;
        return NextResponse.json(
          {
            code: "LINEUP_DUPLICATE_PLAYER",
            error: tApi("lineupDuplicatePlayer", { player: name, boards: duplicate.boards.join(", ") }),
          },
          { status: 400 },
        );
      }
      if (players.length !== playerIds.length) {
        return NextResponse.json(
          { error: tApi("playersNotInTournament") },
          { status: 400 }
        );
      }

      // Check no player is assigned to another team in this tournament
      const existingAssignments = await db.teamMember.findMany({
        where: {
          playerId: { in: playerIds },
          teamId: { not: teamId },
          team: { tournamentId: id },
        },
        include: { team: { select: { name: true } } },
      });
      if (existingAssignments.length > 0) {
        const names = existingAssignments.map(
          (a) => a.team.name
        );
        return NextResponse.json(
          {
            error: tApi("playersAlreadyOnOtherTeams", { teams: names.join(", ") }),
          },
          { status: 409 }
        );
      }

      // Validate board numbers are sequential starting from 1
      const sortedBoards = [...members]
        .sort((a, b) => a.boardNumber - b.boardNumber)
        .map((m) => m.boardNumber);
      const expected = sortedBoards.map((_, i) => i + 1);
      if (JSON.stringify(sortedBoards) !== JSON.stringify(expected)) {
        return NextResponse.json(
          { error: tApi("boardsNotSequential") },
          { status: 400 }
        );
      }
    }

    // Replace all members in a transaction. The replace-all semantics emit a
    // single audit event with the full diff (added/removed boards) rather
    // than one row per member — keeps the activity feed readable for large
    // lineups.
    await db.$transaction(async (tx) => {
      const before = await tx.teamMember.findMany({
        where: { teamId },
        select: { playerId: true, boardNumber: true },
        orderBy: { boardNumber: "asc" },
      });
      await tx.teamMember.deleteMany({ where: { teamId } });
      if (members.length > 0) {
        await tx.teamMember.createMany({
          data: members.map((m) => ({
            playerId: m.playerId,
            boardNumber: m.boardNumber,
            teamId,
          })),
        });
      }
      const auditType = members.length >= before.length ? "TEAM_MEMBER_ADDED" : "TEAM_MEMBER_REMOVED";
      await logAudit(
        {
          tournamentId: id,
          actor: userActor(authResult.session),
          type: auditType,
          entity: { type: "team", id: teamId },
          before: { members: before },
          after: {
            members: members
              .map((m) => ({ playerId: m.playerId, boardNumber: m.boardNumber }))
              .sort((a, b) => a.boardNumber - b.boardNumber),
          },
        },
        tx,
      );
    });

    // Return updated team with members
    const updated = await db.team.findUnique({
      where: { id: teamId },
      include: {
        members: {
          include: {
            player: {
              select: {
                id: true,
                name: true,
                ratingNational: true,
                ratingInternational: true,
              },
            },
          },
          orderBy: { boardNumber: "asc" },
        },
      },
    });

    return NextResponse.json(updated);
  },
);
