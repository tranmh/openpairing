import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { requireEventAccess } from "@/lib/auth-helpers";
import { logAudit, userActor } from "@/lib/audit";
import { authed, exit, parseBody, route } from "@/lib/api/route";
import { loadSeasonCalendar } from "@/lib/league/calendar-load";
import { clubInSeason, loadClubScope, resolveVenue, writeDivisionCalendar, type MatchDayWrite } from "@/lib/league/match-facts-apply";
import { loadMatchDates, rescheduledMatches } from "@/lib/league/match-facts-load";
import { fireRoundRescheduled } from "@/lib/push/change";
import { lockTournamentRows } from "@/lib/rounds/lock";
import { REAL_TOURNAMENT } from "@/lib/test-copy";
import { TEAM_TYPES } from "@/lib/tournament-types";
import { TOURNAMENT_WRITE_TX } from "@/lib/tx-policy";
import { seasonCalendarPutSchema } from "@/lib/validations/match-facts";

type Params = { id: string };

/**
 * The season calendar of a league season (docs/plans/team-leagues.md,
 * Phase 3): every division's match days (date per round, central rounds with
 * their venue), the venues of the season's clubs, and the conflict notices
 * (a club's two home matches at one venue and time, a team twice on a day).
 */
export const GET = route<Params>("GET /api/league/seasons/[id]/calendar", { ns: "common" }, async (_request, { id }) => {
  authed(await requireEventAccess(id));
  const calendar = await loadSeasonCalendar(id);
  if (!calendar) {
    const tL = await getTranslations("leagueApi");
    return NextResponse.json({ error: tL("seasonNotFound") }, { status: 404 });
  }
  return NextResponse.json(calendar);
});

/**
 * "Apply the season calendar": the listed divisions' match days. Patch
 * semantics (review finding 18): a listed round's day is written (an
 * unchanged one keeps its row and calendar SEQUENCE), a round not listed
 * keeps its day; `replace: true` makes each listed division's list its whole
 * calendar (a round not listed loses its day). A division of another season,
 * not a team tournament or a test copy: 400 `calendarDivisionInvalid`; a
 * round past the division's last: 400 `roundNotFound`; a central venue of a
 * club without a team in the season: 400 `venueNotInSeason` (finding 7).
 * Refused while a tournament of the season is checked out to the offline
 * app. Under the divisions' Tournament rows (`lockTournamentRows`, the
 * serialization point of RoundSchedule rows, as the match-day PUT). One
 * SCHEDULE_UPDATED entry per division that changed; the matches whose date
 * changed get one push per follower device.
 */
export const PUT = route<Params>("PUT /api/league/seasons/[id]/calendar", { ns: "common" }, async (request, { id }) => {
  const { session } = authed(await requireEventAccess(id, { checkoutLock: true }));
  const body = await parseBody(request, seasonCalendarPutSchema, { ns: "common", key: "validationFailed" });
  const tL = await getTranslations("leagueApi");
  const ids = body.divisions.map((d) => d.tournamentId);
  const divisions = await db.tournament.findMany({
    where: { id: { in: ids }, eventId: id, type: { in: [...TEAM_TYPES] }, ...REAL_TOURNAMENT },
    select: { id: true, rounds: true },
  });
  const rounds = new Map(divisions.map((d) => [d.id, d.rounds]));
  if (rounds.size !== new Set(ids).size) exit(NextResponse.json({ error: tL("calendarDivisionInvalid") }, { status: 400 }));

  const venueIds = [...new Set(body.divisions.flatMap((d) => d.matchDays.map((m) => (m.isCentral ? m.centralVenueId : null))).filter((v): v is string => !!v))];
  const venues = new Map<string, NonNullable<Awaited<ReturnType<typeof resolveVenue>>>>();
  const scope = venueIds.length > 0 ? await loadClubScope(db, ids[0]) : null;
  for (const venueId of venueIds) {
    const venue = await resolveVenue(db, venueId);
    if (!venue) exit(NextResponse.json({ error: tL("venueNotFound") }, { status: 404 }));
    if (!clubInSeason(scope!, venue!.clubId)) exit(NextResponse.json({ error: tL("venueNotInSeason") }, { status: 400 }));
    venues.set(venueId, venue!);
  }
  const plans = body.divisions.map((d) => {
    const max = rounds.get(d.tournamentId)!;
    if (d.matchDays.some((m) => m.roundNumber > max)) exit(NextResponse.json({ error: tL("roundNotFound") }, { status: 400 }));
    const days: MatchDayWrite[] = d.matchDays.map((m) => {
      const v = m.isCentral && m.centralVenueId ? venues.get(m.centralVenueId)! : null;
      return { roundNumber: m.roundNumber, dateTime: new Date(m.dateTime), isCentral: m.isCentral === true, centralVenue: v && { id: v.id, snapshot: v.snapshot } };
    });
    return { tournamentId: d.tournamentId, days, max };
  });

  // The rounds whose day may change: the listed ones (and, replacing, every round).
  const touchedRounds = (p: (typeof plans)[number]) =>
    body.replace ? Array.from({ length: p.max }, (_, i) => i + 1) : p.days.map((d) => d.roundNumber);
  const datesBefore = await Promise.all(plans.map((p) => loadMatchDates(p.tournamentId, touchedRounds(p))));

  await db.$transaction(async (tx) => {
    await lockTournamentRows(tx, plans.map((p) => p.tournamentId));
    for (const plan of plans) {
      const changed = await writeDivisionCalendar(tx, plan.tournamentId, plan.days, { replace: body.replace === true });
      if (changed.length === 0) continue;
      await logAudit(
        {
          tournamentId: plan.tournamentId,
          actor: userActor(session),
          type: "SCHEDULE_UPDATED",
          entity: { type: "tournament", id: plan.tournamentId },
          after: {
            matchDays: plan.days
              .filter((d) => changed.includes(d.roundNumber))
              .map((d) => ({ roundNumber: d.roundNumber, dateTime: d.dateTime.toISOString(), isCentral: d.isCentral })),
          },
          meta: { seasonCalendar: id, changedRounds: changed, replace: body.replace === true },
        },
        tx,
      );
    }
  }, TOURNAMENT_WRITE_TX);

  // The matches whose date changed: one push per follower device and round (after the commit; never fails the request).
  for (const [i, plan] of plans.entries()) {
    const after = await loadMatchDates(plan.tournamentId, touchedRounds(plan));
    for (const [roundId, moved] of rescheduledMatches(datesBefore[i], after)) fireRoundRescheduled(roundId, moved);
  }
  return NextResponse.json(await loadSeasonCalendar(id));
});
