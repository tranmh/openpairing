import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { isSystem } from "@/lib/tournament-types";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { detectClubConflicts, drawGroups } from "@/lib/wam/group-assignment";
import { wamRounds } from "@/lib/planned-rounds";
import { WAM_MIN_PLAYERS, wamGroupSize } from "@/lib/wam/group-size-solver";
import { loadWamDrawPlayers } from "@/lib/wam/load-draw";
import { logAudit, userActor } from "@/lib/audit";
import { getTranslations } from "next-intl/server";
import { wamGroupsCreateSchema } from "@/lib/validations/wam";
import { errorResponse } from "@/lib/api-error";
import { authed, blocked, exit, parseBody, route } from "@/lib/api/route";
import { lockTournamentPlayers, lockTournamentRow } from "@/lib/rounds/lock";
import { ROUND_WRITE_TX } from "@/lib/tx-policy";
import { findWamGroupsClearBlock } from "@/lib/wam/group-change";

type Params = { id: string };

/** The players the draw works with, for the draw dialog: ratings, boosts, clubs and today's groups. */
export const GET = route<Params>("GET /api/tournaments/[id]/wam-groups", { ns: "common" }, async (_request, { id }) => {
  const tApi = await getTranslations("tournamentApi");
  authed(await requireTournamentAccess(id, { readsOnlyThisTournament: true }));
  const tournament = await db.tournament.findUnique({ where: { id }, select: { type: true, boardCount: true, sortingDisplay: true } });
  if (!tournament || !isSystem(tournament.type, "WAM")) {
    return NextResponse.json({ error: tApi("notWamTournament") }, { status: 400 });
  }
  return NextResponse.json({ groupSize: wamGroupSize(tournament.boardCount), players: await loadWamDrawPlayers(id, tournament.sortingDisplay) });
});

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

    const { session } = authed(await requireTournamentAccess(id));

    const tournament = await db.tournament.findUnique({
      where: { id },
      select: { type: true, status: true, boardCount: true, sortingDisplay: true, wamGameForm: true },
    });

    if (!tournament || !isSystem(tournament.type, "WAM")) {
      return NextResponse.json({ error: tApi("notWamTournament") }, { status: 400 });
    }
    if (tournament.status !== "SETUP") {
      return NextResponse.json({ error: tApi("mustBeInSetup") }, { status: 400 });
    }

    const body = await parseBody(request, wamGroupsCreateSchema, {
      ns: "tournamentApi",
      key: "invalidMethod",
    });

    const players = (await loadWamDrawPlayers(id, tournament.sortingDisplay)).map((p) => ({ ...p, boost: body.boosts?.[p.id] ?? p.boost }));
    if (players.length < WAM_MIN_PLAYERS) {
      return NextResponse.json({ error: tApi("wamRequiresMinPlayers") }, { status: 400 });
    }

    const groupSize = body.groupSize ?? wamGroupSize(tournament.boardCount);
    const { groups, moves } = body.groups ? { groups: body.groups, moves: [] } : drawGroups(players, groupSize, body.method);
    const conflicts = detectClubConflicts(groups, players);

    // Groups arranged by hand hold every active player exactly once.
    const seated = groups.flatMap((g) => g.playerIds);
    const active = new Set(players.map((p) => p.id));
    const complete = seated.length === active.size && new Set(seated).size === active.size && seated.every((p) => active.has(p));
    if (!complete || new Set(groups.map((g) => g.groupName)).size !== groups.length) {
      return NextResponse.json({ error: tApi("participantsChangedDuringGeneration") }, { status: 409 });
    }

    // Every player first, in one statement (global lock order,
    // src/lib/rounds/lock.ts): the per-player writes below must not hold
    // some rows while waiting for others a round-1 rating snapshot or a
    // player deletion's FOR UPDATE already holds. A player deleted since the
    // read above is skipped (not a P2025 500).
    await db.$transaction(async (tx) => {
      const locked = new Set(await lockTournamentPlayers(tx, id));
      await lockTournamentRow(tx, id);
      // A schedule made meanwhile was paired from the groups as they were.
      const paired = await tx.round.count({ where: { tournamentId: id, status: { not: "PENDING" } } });
      if (paired > 0) exit(NextResponse.json({ error: tApi("mustBeInSetup") }, { status: 409 }));
      for (const g of groups) {
        await tx.player.updateMany({ where: { tournamentId: id, id: { in: g.playerIds.filter((p) => locked.has(p)) } }, data: { group: g.groupName } });
      }
      const boosted = Object.entries(body.boosts ?? {}).filter(([playerId]) => locked.has(playerId));
      for (const [playerId, wamRatingBoost] of boosted) {
        await tx.player.update({ where: { id: playerId }, data: { wamRatingBoost } });
      }
      await tx.tournament.update({
        where: { id },
        data: {
          rounds: wamRounds(tournament, Math.max(...groups.map((g) => g.playerIds.length))),
          ...(body.groupSize === undefined ? {} : { boardCount: body.groupSize }),
        },
      });
      await logAudit(
        {
          tournamentId: id,
          actor: userActor(session),
          type: "TOURNAMENT_SETTINGS_UPDATED",
          entity: { type: "tournament", id },
          meta: { action: "wamGroups", method: body.groups ? "MANUAL" : body.method, sizes: groups.map((g) => g.playerIds.length) },
        },
        tx,
      );
    }, ROUND_WRITE_TX);

    return NextResponse.json({ groups, moves, conflicts });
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
