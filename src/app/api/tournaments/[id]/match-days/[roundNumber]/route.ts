import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireConfigPermission, requireTournamentAccess } from "@/lib/auth-helpers";
import { logAudit, userActor } from "@/lib/audit";
import { authed, parseBody, parseRoundNumber, pass, route } from "@/lib/api/route";
import { clearRoundMatchDates, clubInSeason, loadClubScope, resolveVenue, writeMatchDay } from "@/lib/league/match-facts-apply";
import { loadMatchDates, rescheduledMatches } from "@/lib/league/match-facts-load";
import { leagueNotFound, leagueRefusal, requireFactsDivision } from "@/lib/league/match-facts-route";
import { fireRoundRescheduled } from "@/lib/push/change";
import { lockRound, lockTournamentRow } from "@/lib/rounds/lock";
import { ROUND_WRITE_TX } from "@/lib/tx-policy";
import { matchDayPutSchema } from "@/lib/validations/match-facts";

type Params = { id: string; roundNumber: string };

/**
 * One match day of a league division (docs/plans/team-leagues.md, Phase 3):
 * the date of a round's matches, whether the round is central (every match at
 * one venue) and its venue — stored on the round's `RoundSchedule` row, so the
 * matches without a date of their own follow it. `clearMatchDates` also drops
 * the own date of the round's matches that are not postponed (a postponed
 * match keeps its new date). Team tournaments only. In the activity log as
 * SCHEDULE_UPDATED.
 *
 * A central venue belongs to a club of the league season (400
 * `venueNotInSeason`, review finding 7). The matches whose effective date
 * changed get one push per follower device (`fireRoundRescheduled`, review
 * finding 18).
 */
export const PUT = route<Params>(
  "PUT /api/tournaments/[id]/match-days/[roundNumber]",
  { ns: "common" },
  async (request, { id, roundNumber: rawRound }) => {
    const { permission, session } = authed(await requireTournamentAccess(id));
    pass(await requireConfigPermission(permission));
    await requireFactsDivision(id);
    const roundNumber = parseRoundNumber(rawRound);
    const body = await parseBody(request, matchDayPutSchema, { ns: "common", key: "validationFailed" });
    const tournament = await db.tournament.findUnique({ where: { id }, select: { rounds: true } });
    if (!tournament || roundNumber > tournament.rounds) return leagueNotFound("roundNotFound");
    const centralVenue = body.isCentral && body.centralVenueId ? await resolveVenue(db, body.centralVenueId) : null;
    if (body.isCentral && body.centralVenueId && !centralVenue) return leagueNotFound("venueNotFound");
    // A central round's venue belongs to a club of the season (review finding 7).
    if (centralVenue && !clubInSeason(await loadClubScope(db, id), centralVenue.clubId)) {
      return leagueRefusal("venueNotInSeason");
    }

    const now = new Date();
    const datesBefore = await loadMatchDates(id, [roundNumber]);
    const cleared = await db.$transaction(async (tx) => {
      // The round's row first when it exists (its matches' dates change),
      // then the Tournament row: the serialization point of the division's
      // RoundSchedule rows (`lockScheduleWriters`; global lock order: rounds
      // before the Tournament row).
      const round = await tx.round.findFirst({ where: { tournamentId: id, roundNumber }, select: { id: true } });
      if (round) await lockRound(tx, round.id);
      await lockTournamentRow(tx, id);
      const before = await tx.roundSchedule.findUnique({
        where: { tournamentId_roundNumber: { tournamentId: id, roundNumber } },
        select: { dateTime: true, isCentral: true, centralVenueName: true },
      });
      await writeMatchDay(tx, id, {
        roundNumber,
        dateTime: new Date(body.dateTime),
        isCentral: body.isCentral === true,
        centralVenue: centralVenue && { id: centralVenue.id, snapshot: centralVenue.snapshot },
      });
      const count = body.clearMatchDates && round ? await clearRoundMatchDates(tx, round.id, now) : 0;
      await logAudit(
        {
          tournamentId: id,
          actor: userActor(session),
          type: "SCHEDULE_UPDATED",
          entity: { type: "round", id: String(roundNumber) },
          before: { matchDay: before },
          after: { matchDay: { dateTime: body.dateTime, isCentral: body.isCentral === true, centralVenueName: centralVenue?.snapshot.name ?? null } },
          meta: { matchDay: roundNumber, clearedMatchDates: count },
        },
        tx,
      );
      return count;
    }, ROUND_WRITE_TX);
    // The matches whose date changed: one push per follower device (after the commit; never fails the request).
    for (const [roundId, moved] of rescheduledMatches(datesBefore, await loadMatchDates(id, [roundNumber]))) {
      fireRoundRescheduled(roundId, moved);
    }
    return NextResponse.json({ roundNumber, clearedMatchDates: cleared });
  },
);
