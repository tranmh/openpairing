import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { isSystem } from "@/lib/tournament-types";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { assignPlayersToGroups, detectClubConflicts } from "@/lib/wam/group-assignment";
import type { WamPlayer } from "@/lib/wam/group-assignment";
import { getTranslations } from "next-intl/server";
import { wamGroupsCreateSchema } from "@/lib/validations/wam";
import { errorResponse } from "@/lib/api-error";
import { authed, blocked, parseBody, route } from "@/lib/api/route";
import { lockTournamentPlayers } from "@/lib/rounds/lock";
import { ROUND_WRITE_TX } from "@/lib/tx-policy";
import { findWamGroupsClearBlock } from "@/lib/wam/group-change";

type Params = { id: string };

const POST_LABEL = "POST /api/tournaments/[id]/wam-groups";

export const POST = route<Params>(
  POST_LABEL,
  {
    ns: "common",
    // This route has always answered an unexpected failure with the thrown
    // error's own message; non-Error throws fall through to the generic 500.
    onError: (err) =>
      err instanceof Error
        ? errorResponse(500, err.message, { route: POST_LABEL, error: err })
        : undefined,
  },
  async (request, { id }) => {
    const tApi = await getTranslations("tournamentApi");

    authed(await requireTournamentAccess(id));

    const tournament = await db.tournament.findUnique({
      where: { id },
      select: { type: true, status: true, boardCount: true },
    });

    if (!tournament || !isSystem(tournament.type, "WAM")) {
      return NextResponse.json({ error: tApi("notWamTournament") }, { status: 400 });
    }
    if (tournament.status !== "SETUP") {
      return NextResponse.json({ error: tApi("mustBeInSetup") }, { status: 400 });
    }

    const { method } = await parseBody(request, wamGroupsCreateSchema, {
      ns: "tournamentApi",
      key: "invalidMethod",
    });

    const players = await db.player.findMany({
      where: { tournamentId: id, active: true },
      select: { id: true, name: true, ratingNational: true, club: true, pointsAdd: true },
      orderBy: { startingRank: "asc" },
    });

    if (players.length < 3) {
      return NextResponse.json({ error: tApi("wamRequiresMinPlayers") }, { status: 400 });
    }

    const wamPlayers: WamPlayer[] = players.map((p) => ({
      id: p.id,
      name: p.name,
      rating: p.ratingNational,
      club: p.club ?? "",
      jokerPoints: p.pointsAdd ?? 0,
    }));

    // boardCount defaults to 1 in schema; fall back to 4 for WAM
    const groupSize = (tournament.boardCount === 4 || tournament.boardCount === 6) ? tournament.boardCount : 4;
    const groups = assignPlayersToGroups(wamPlayers, groupSize, method);
    const conflicts = detectClubConflicts(groups, wamPlayers);

    // Every player first, in one statement (global lock order,
    // src/lib/rounds/lock.ts): the per-player writes below must not hold
    // some rows while waiting for others a round-1 rating snapshot or a
    // player deletion's FOR UPDATE already holds. A player deleted since the
    // read above is skipped (not a P2025 500).
    await db.$transaction(async (tx) => {
      const locked = new Set(await lockTournamentPlayers(tx, id));
      for (const g of groups) {
        for (const playerId of g.playerIds) {
          if (!locked.has(playerId)) continue;
          await tx.player.update({
            where: { id: playerId },
            data: { group: g.groupName },
          });
        }
      }
    }, ROUND_WRITE_TX);

    return NextResponse.json({ groups, conflicts });
  },
);

export const DELETE = route<Params>(
  "DELETE /api/tournaments/[id]/wam-groups",
  { ns: "common" },
  async (_request, { id }) => {
    authed(await requireTournamentAccess(id));

    // Once the schedule paired the groups, their tables depend on them
    // (altbach-day FINDING-28): the explained WAM_GROUP_SCHEDULE_BOUND.
    await db.$transaction(async (tx) => {
      const groupsBlock = await findWamGroupsClearBlock(tx, id);
      if (groupsBlock) blocked(groupsBlock, id);
      await tx.player.updateMany({
        where: { tournamentId: id },
        data: { group: null },
      });
    });

    return NextResponse.json({ success: true });
  },
);
