import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireTournamentAccess, requireTournamentReadAccess } from "@/lib/auth-helpers";
import { logAudit, userActor } from "@/lib/audit";
import { authed, blocked, parseBody, route } from "@/lib/api/route";
import { ackSearchParams, parseAcknowledgements } from "@/lib/blocks/acks";
import { matchFactsJson } from "@/lib/league/match-facts";
import { loadMatchFacts } from "@/lib/league/match-facts-load";
import { planMatchFactsPatch } from "@/lib/league/match-facts-plan";
import { struckMatchRefusal } from "@/lib/league/struck-matches";
import { hasOpenRequest, loadPostponementSchedule } from "@/lib/league/postponement-apply";
import { sendPostponementMails } from "@/lib/league/postponement-mail";
import { getLocale } from "next-intl/server";
import {
  clubInSeason,
  effectiveDateOf,
  findMatchRound,
  isDecided,
  loadClubScope,
  lockMatch,
  resolveVenue,
  venueInDivision,
} from "@/lib/league/match-facts-apply";
import {
  answerBlocks,
  auditAcceptedBlocks,
  leagueNotFound,
  leagueRefusal,
  requireFactsDivision,
} from "@/lib/league/match-facts-route";
import { ROUND_WRITE_TX } from "@/lib/tx-policy";
import { fireMatchRescheduled } from "@/lib/push/change";
import { matchFactsPatchSchema } from "@/lib/validations/match-facts";

type Params = { id: string; matchId: string };

/**
 * The facts of one league match (docs/plans/team-leagues.md, Phase 3): its
 * date, venue, host club and remarks, with the effective values (own → the
 * round's central venue → the home club's venue → the round's date). Team
 * tournaments only (400 `notATeamTournament`).
 */
export const GET = route<Params>("GET /api/tournaments/[id]/team-matches/[matchId]", { ns: "common" }, async (_request, { id, matchId }) => {
  const { access } = authed(await requireTournamentReadAccess(id));
  await requireFactsDivision(id);
  const facts = (await loadMatchFacts(id, { teamPairingIds: [matchId] })).get(matchId);
  if (!facts) return leagueNotFound("matchNotFound");
  // The director's remark is internal: a foreign arbiter (READ_ONLY) reads the public one only (final review B2).
  return NextResponse.json({ id: matchId, facts: matchFactsJson(facts, { remarks: access === "READ_ONLY" ? "public" : "internal" }) });
});

/**
 * Change a match's facts; only the fields sent change. `postpone: true` with
 * `scheduledAt` moves an open match as a postponement (the original date is
 * kept as `postponedFrom`; the division's rules are explained blocks the
 * director accepts with `acknowledge`). Under the round lock (Round row, then
 * the match); in the activity log as SCHEDULE_UPDATED.
 *
 * Scoped ids (review finding 7): a host club fields a team in the league
 * season (400 `hostClubNotInSeason`); a venue belongs to a club of the
 * division or to the match's host club (400 `venueNotInDivision`). A date
 * change while a postponement request is open is refused
 * (POSTPONEMENT_OPEN_REQUEST, finding 9).
 */
export const PATCH = route<Params>("PATCH /api/tournaments/[id]/team-matches/[matchId]", { ns: "common" }, async (request, { id, matchId }) => {
  const { session } = authed(await requireTournamentAccess(id));
  const division = await requireFactsDivision(id);
  const located = await findMatchRound(db, id, matchId);
  if (!located) return leagueNotFound("matchNotFound");
  const body = await parseBody(request, matchFactsPatchSchema, { ns: "common", key: "validationFailed" });
  const acks = parseAcknowledgements({ searchParams: ackSearchParams(request), body });

  let venue: Awaited<ReturnType<typeof resolveVenue>> | undefined;
  if (body.venueId !== undefined) {
    venue = body.venueId === null ? null : await resolveVenue(db, body.venueId);
    if (body.venueId !== null && !venue) return leagueNotFound("venueNotFound");
  }
  if (body.hostClubId) {
    const club = await db.leagueClub.findUnique({ where: { id: body.hostClubId }, select: { id: true } });
    if (!club) return leagueNotFound("clubNotFound");
  }
  // Review finding 7: the club directory is shared across organizers for
  // reading names, but a host club fields a team in the season, and a venue
  // belongs to a club of the division or to the match's host club.
  const scope = venue || body.hostClubId ? await loadClubScope(db, id) : null;
  if (body.hostClubId && !clubInSeason(scope!, body.hostClubId)) return leagueRefusal("hostClubNotInSeason");

  const now = new Date();
  const result = await db.$transaction(async (tx) => {
    const match = await lockMatch(tx, id, matchId, located.roundId);
    if (!match) return leagueNotFound("matchNotFound");
    // League WTO port, phase 5 (SVW WTO § 8 (2)): a struck team's match is never played or moved.
    if (body.postpone) {
      const struck = await struckMatchRefusal(tx, id, match);
      if (struck) blocked(struck, id);
    }
    const hostClubId = body.hostClubId !== undefined ? body.hostClubId : match.hostClubId;
    if (venue && !venueInDivision(scope!, venue.clubId, hostClubId)) return leagueRefusal("venueNotInDivision");
    const effectiveAt = await effectiveDateOf(tx, id, match);
    const plan = planMatchFactsPatch({
      body,
      current: {
        scheduledAt: match.scheduledAt,
        postponedFrom: match.postponedFrom,
        effectiveAt,
        decided: isDecided(match),
        bye: match.awayTeamId === null,
        openRequest: await hasOpenRequest(tx, matchId),
      },
      venue: venue === undefined ? undefined : venue && { id: venue.id, snapshot: venue.snapshot },
      rules: division.rules,
      // League WTO port, phase 7 (SVW WTO § 14 (6)): read only for a postponement under those rules.
      schedule: body.postpone ? await loadPostponementSchedule(tx, division, match.round.roundNumber) : null,
      now,
    });
    if (!plan.ok) return answerBlocks([plan.block], acks, id) as never;
    const accepted = answerBlocks(plan.blocks, acks, id);
    if (Object.keys(plan.data).length > 0) {
      await tx.teamPairing.update({ where: { id: matchId }, data: plan.data });
    }
    const actor = userActor(session);
    await auditAcceptedBlocks(tx, { tournamentId: id, actor, accepted, action: "postponeMatch", teamPairingId: matchId });
    await logAudit(
      {
        tournamentId: id,
        actor,
        type: "SCHEDULE_UPDATED",
        entity: { type: "teamPairing", id: matchId },
        before: {
          scheduledAt: match.scheduledAt,
          postponedFrom: match.postponedFrom,
          venueName: match.venueName,
          hostClubId: match.hostClubId,
          clubRemark: match.clubRemark,
          directorRemark: match.directorRemark,
        },
        after: { ...plan.data },
        meta: { matchFacts: plan.postponed ? "postponed" : "updated", roundNumber: match.round.roundNumber },
      },
      tx,
    );
    return { postponed: plan.postponed, before: effectiveAt, teams: { homeTeamId: match.homeTeamId, awayTeamId: match.awayTeamId } };
  }, ROUND_WRITE_TX);

  const facts = (await loadMatchFacts(id, { teamPairingIds: [matchId] })).get(matchId)!;
  // A new date: the followers of both teams hear of it (after the commit; never fails the request).
  if ((facts.at?.getTime() ?? null) !== (result.before?.getTime() ?? null)) {
    fireMatchRescheduled(located.roundId, result.teams, facts.at);
  }
  // League WTO port, phase 7: a direct postponement — both teams' officials and clubs hear of it.
  if (division.inLeague && result.postponed && facts.at) {
    void sendPostponementMails({ tournamentId: id, matchId, event: "moved", requestId: null, from: result.before, to: facts.at, locale: await getLocale() });
  }
  return NextResponse.json({ id: matchId, postponed: result.postponed, facts: matchFactsJson(facts, { remarks: "internal" }) });
});
