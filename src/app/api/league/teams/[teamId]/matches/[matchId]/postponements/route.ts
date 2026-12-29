import { NextResponse } from "next/server";
import { authed, parseBody, route } from "@/lib/api/route";
import { requireTeamOfficialAccess } from "@/lib/auth-helpers";
import { userActor } from "@/lib/audit";
import { db } from "@/lib/db";
import { findMatchRound } from "@/lib/league/match-facts-apply";
import { leagueNotFound } from "@/lib/league/match-facts-route";
import { officialPostponementJson, requestPostponementTx, requireOfficialPostponementDivision } from "@/lib/league/postponement-route";
import { ROUND_WRITE_TX } from "@/lib/tx-policy";
import { sendPostponementMails } from "@/lib/league/postponement-mail";
import { getLocale } from "next-intl/server";
import { postponementRequestSchema } from "@/lib/validations/match-facts";

type Params = { teamId: string; matchId: string };

/**
 * A captain / deputy asks to postpone a match of the team (Phase 5; the
 * Phase 3 state machine with the `teamOfficial` actor): the request names the
 * team as the asking side; the opponent's officials consent or decline, the
 * director decides. A match of another team: 409 POSTPONEMENT_NOT_PARTY.
 * League mode only (409 reportNotLeagueMode, review m10); the answer names
 * people, never their user ids (review m11).
 */
export const POST = route<Params>("POST /api/league/teams/[teamId]/matches/[matchId]/postponements", { ns: "common" }, async (request, { teamId, matchId }) => {
  const { session, team, user } = authed(await requireTeamOfficialAccess(teamId));
  const division = await requireOfficialPostponementDivision(team.tournamentId);
  const located = await findMatchRound(db, division.id, matchId);
  if (!located) return leagueNotFound("matchNotFound");
  const body = await parseBody(request, postponementRequestSchema, { ns: "common", key: "validationFailed" });
  const created = await db.$transaction(
    (tx) =>
      requestPostponementTx(tx, {
        division,
        matchId,
        roundId: located.roundId,
        actor: { kind: "teamOfficial", teamId },
        proposedAt: new Date(body.proposedAt),
        proposedAtText: body.proposedAt,
        reason: body.reason || null,
        userId: user.id,
        auditActor: userActor(session),
        now: new Date(),
      }),
    ROUND_WRITE_TX,
  );
  // League WTO port, phase 7: the other team's officials and the directors hear of it.
  if (division.inLeague) void sendPostponementMails({ tournamentId: division.id, matchId, event: "requested", requestId: created.request.id, ...created.mail, locale: await getLocale() });
  return NextResponse.json({ request: officialPostponementJson(created.request), ruleBlocks: created.ruleBlocks }, { status: 201 });
});
