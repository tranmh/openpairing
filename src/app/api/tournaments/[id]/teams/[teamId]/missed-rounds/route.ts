import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { requireTournamentAccess, requireTournamentReadAccess } from "@/lib/auth-helpers";
import { logAudit, userActor } from "@/lib/audit";
import { createAutoBackup } from "@/lib/backup";
import { authed, exit, parseBody, route } from "@/lib/api/route";
import { lateEntryConflictResponse, requireLateEntryOk } from "@/lib/api/late-entry";
import { applyTeamMissedRounds } from "@/lib/late-entry/apply";
import { decideLateEntry } from "@/lib/late-entry/check";
import { loadLateEntryContext } from "@/lib/late-entry/context";
import { missedRoundsBodySchema } from "@/lib/late-entry/missed-rounds";
import { ROUND_WRITE_TX } from "@/lib/tx-policy";

/**
 * The missed rounds of a team in a Swiss team tournament
 * (docs/plans/arbiter-flexibility.md, Phase 4). A team's missed round is the
 * pairing bye (`BYE`: `matchPointsForBye`, `pointsForBye` × boards, a win
 * for the engine) or nothing (`ZERO_POINT_BYE` / null: no row).
 */
type Params = { id: string; teamId: string };

async function teamOr404(id: string, teamId: string) {
  const team = await db.team.findUnique({
    where: { id: teamId, tournamentId: id },
    select: {
      id: true,
      name: true,
      members: { select: { boardNumber: true, player: { select: { id: true, active: true } } } },
    },
  });
  if (!team) {
    const tApi = await getTranslations("tournamentApi");
    exit(NextResponse.json({ error: tApi("teamNotFound") }, { status: 404 }));
  }
  return team;
}

async function teamRounds(id: string, teamId: string) {
  const rows = await db.teamPairing.findMany({
    where: { round: { tournamentId: id }, OR: [{ homeTeamId: teamId }, { awayTeamId: teamId }] },
    select: { awayTeamId: true, round: { select: { roundNumber: true } } },
  });
  const byes = new Set<number>();
  const gameRounds = new Set<number>();
  for (const r of rows) (r.awayTeamId === null ? byes : gameRounds).add(r.round.roundNumber);
  return { byes, gameRounds };
}

export const GET = route<Params>(
  "GET /api/tournaments/[id]/teams/[teamId]/missed-rounds",
  { ns: "common" },
  async (_request, { id, teamId }) => {
    authed(await requireTournamentReadAccess(id));
    await teamOr404(id, teamId);
    const ctx = await loadLateEntryContext(id, "team");
    const { byes, gameRounds } = await teamRounds(id, teamId);
    return NextResponse.json({
      kind: ctx?.situation.kind ?? "before-start",
      editable: ctx?.situation.kind === "team-byes",
      allowedResults: ["ZERO_POINT_BYE", "BYE"],
      rounds: (ctx?.situation.completedRounds ?? []).map((roundNumber) => ({
        roundNumber,
        result: byes.has(roundNumber) ? "BYE" : null,
        hasGame: gameRounds.has(roundNumber),
      })),
    });
  },
);

export const PUT = route<Params>(
  "PUT /api/tournaments/[id]/teams/[teamId]/missed-rounds",
  { ns: "common", onError: lateEntryConflictResponse },
  async (request, { id, teamId }) => {
    const { session } = authed(await requireTournamentAccess(id));
    const team = await teamOr404(id, teamId);
    const body = await parseBody(request, missedRoundsBodySchema, { ns: "common", key: "validationFailed" });

    const ctx = await loadLateEntryContext(id, "team");
    const { gameRounds } = await teamRounds(id, teamId);
    await requireLateEntryOk(
      ctx
        ? decideLateEntry({ ctx, missedRounds: body.missedRounds, gameRounds, acks: new Set() })
        : { kind: "invalid", violation: { key: "missedRoundsNotApplicable", params: {} } },
      id,
    );

    await createAutoBackup(id, "MISSED_ROUNDS_EDITED");
    const changes = await db.$transaction(async (tx) => {
      const changes = await applyTeamMissedRounds(tx, {
        tournament: { id, boardCount: ctx!.boardCount, pointsForBye: ctx!.pointsForBye },
        teamId,
        lineup: team.members.map((m) => ({ playerId: m.player.id, boardNumber: m.boardNumber, active: m.player.active })),
        changes: body.missedRounds,
      });
      if (changes.length > 0) {
        await logAudit(
          {
            tournamentId: id,
            actor: userActor(session),
            type: "TEAM_UPDATED",
            entity: { type: "team", id: teamId },
            meta: { name: team.name, missedRounds: changes },
          },
          tx,
        );
      }
      return changes;
    }, ROUND_WRITE_TX);
    return NextResponse.json({ missedRounds: changes });
  },
);
