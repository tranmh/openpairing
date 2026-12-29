import { loadWithdrawalBadges } from "@/lib/league/struck-matches";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { isTeamSystem } from "@/lib/tournament-types";
import { teamCreateSchema } from "@/lib/validations/team";
import { requireTournamentAccess, requireTournamentReadAccess } from "@/lib/auth-helpers";
import { getTranslations } from "next-intl/server";
import { logAudit, userActor } from "@/lib/audit";
import { authed, parseBody, route } from "@/lib/api/route";
import { lateEntryConflictResponse, noticePayload, requireLateEntryOk } from "@/lib/api/late-entry";
import { applyTeamMissedRounds, lockMissedRounds } from "@/lib/late-entry/apply";
import { decideLateEntry } from "@/lib/late-entry/check";
import { loadLateEntryContext } from "@/lib/late-entry/context";
import { nextTeamStartingRank } from "@/lib/starting-rank";

type Params = { id: string };

export const GET = route<Params>(
  "GET /api/tournaments/[id]/teams",
  { ns: "common" },
  async (_request, { id }) => {
    authed(await requireTournamentReadAccess(id));

    const teams = await db.team.findMany({
      where: { tournamentId: id },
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
        // Team leagues: the club the team plays for (the team table's column).
        leagueClub: { select: { id: true, name: true, shortName: true, zps: true } },
      },
      orderBy: { startingRank: "asc" },
    });

    // League WTO port, phase 5 (SVW WTO § 8 (2)): a withdrawn team's treatment
    // (read only when a team is withdrawn).
    const badges = await loadWithdrawalBadges(db, id, teams);
    return NextResponse.json(
      badges.size > 0 ? teams.map((t) => (badges.has(t.id) ? { ...t, withdrawalTreatment: badges.get(t.id) } : t)) : teams,
    );
  },
);

export const POST = route<Params>(
  "POST /api/tournaments/[id]/teams",
  { ns: "common", onError: lateEntryConflictResponse },
  async (request, { id }) => {
    const tE = await getTranslations("apiError");
    const tApi = await getTranslations("tournamentApi");
    const authResult = authed(await requireTournamentAccess(id));

    const tournament = await db.tournament.findUnique({ where: { id } });
    if (!tournament) {
      return NextResponse.json(
        { error: tE("tournamentNotFound") },
        { status: 404 }
      );
    }

    if (!isTeamSystem(tournament.type)) {
      return NextResponse.json(
        { error: tApi("notTeamType") },
        { status: 400 }
      );
    }

    const { missedRounds = [], ...validated } = await parseBody(request, teamCreateSchema, {
      ns: "common",
      key: "validationFailed",
    });

    // A late team (docs/plans/arbiter-flexibility.md, Phase 4): Swiss team —
    // the missed rounds as team byes; a team round robin / knockout answers
    // the not-paired notice. FIDE mode is Swiss-individual only.
    const lateEntry = await loadLateEntryContext(id, "team");
    const started = lateEntry !== null && lateEntry.situation.kind !== "before-start";
    const decision = await requireLateEntryOk(
      lateEntry
        ? decideLateEntry({ ctx: lateEntry, missedRounds, acks: new Set() })
        : { kind: "ok", fideRevoke: false, notice: null },
      id,
    );

    const { team, changes } = await db.$transaction(async (tx) => {
      // The missed rounds first (global lock order: Round rows before the new
      // entrant's row, which holds the Tournament row's key share).
      await lockMissedRounds(tx, id, missedRounds.map((m) => m.roundNumber));
      // The next starting rank under the Tournament row: two teams entered at
      // the same moment get two numbers (F-A1, as FINDING-11 for players).
      const startingRank = await nextTeamStartingRank(tx, id);
      const created = await tx.team.create({
        data: {
          ...validated,
          startingRank,
          tournamentId: id,
        },
      });
      // A new team has no members yet: the byes carry no board rows.
      const changes = await applyTeamMissedRounds(tx, {
        tournament: { id, boardCount: tournament.boardCount, pointsForBye: tournament.pointsForBye },
        teamId: created.id,
        lineup: [],
        changes: missedRounds,
      });
      await logAudit(
        {
          tournamentId: id,
          actor: userActor(authResult.session),
          type: "TEAM_ADDED",
          entity: { type: "team", id: created.id },
          after: { name: created.name, shortName: created.shortName, startingRank: created.startingRank },
          ...(changes.length > 0 ? { meta: { lateEntry: true, missedRounds: changes } } : {}),
        },
        tx,
      );
      return { team: created, changes };
    });

    const notice = await noticePayload(decision.notice, id);
    return NextResponse.json({ ...team, ...(started ? { missedRounds: changes, notice } : {}) }, { status: 201 });
  },
);
