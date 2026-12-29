import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";
import { createEvent } from "../../../helpers/events";
import { uniqueId } from "../../../helpers/unique-id";

/**
 * Team leagues, Phase 3 (docs/plans/team-leagues.md): match dates, venues,
 * postponement. A league division (four teams, one board, three rounds) with
 * draw numbers drawn by lot, the season calendar (round 3 central at a club's
 * venue), a postponement of a round-1 match — requested, the opponent's
 * consent, the director's approval past the division's "only to an earlier
 * date" rule (an explained block he accepts) — then results of round 2
 * entered while that round-1 match is still open, the table counting what
 * is played, a match of the last round that is not moved (SVW WTO § 14 (6),
 * league WTO port phase 7), and the team's calendar feed (stable UID,
 * LOCATION, the postponed marker).
 */

interface FactsJson {
  at: string | null;
  venue: { number: number; name: string; address: string | null } | null;
  central: boolean;
  postponed: boolean;
  postponedFrom: string | null;
}
interface FixtureJson {
  teamPairingId: string;
  roundNumber: number;
  home: { id: string; name: string };
  away: { id: string; name: string } | null;
  facts: FactsJson;
}

const DAYS = ["2026-10-04T12:00:00.000Z", "2026-11-08T13:00:00.000Z", "2027-01-17T13:00:00.000Z"];

test.describe("team leagues: match dates, venues, postponement", () => {
  test("calendar → postponement → consent → approval → later round entered → iCal", async ({ driver }) => {
    const season = await createEvent(driver, { fields: { kind: "LEAGUE_SEASON", seasonLabel: "2026/27" } });
    const t = await driver.createTournament({
      ...new TournamentBuilder().rrTeam(1).withRounds(3).build(),
      name: `Bezirksliga ${uniqueId()}`,
      eventId: season.id,
      pairingsAccordingTo: "MATCH_POINTS_2_1_0",
      postponeOnlyEarlier: true,
    });
    await driver.addPlayersBulk(t.id, generatePlayers(4));
    const players = (await driver.getPlayers(t.id)).sort((a, b) => a.startingRank - b.startingRank);
    const teams: { id: string }[] = [];
    for (const [i, p] of players.entries()) {
      const team = await driver.createTeam(t.id, { name: `Bezirk Team ${i + 1}` });
      await driver.assignMembers(t.id, team.id, [{ playerId: p.id, boardNumber: 1 }]);
      teams.push(team);
    }

    // A club with a venue: team 1 plays for it.
    const club = await driver.rawRequest("POST", "/api/league/clubs", { name: `SK Termin ${uniqueId()}` });
    expect(club.status, JSON.stringify(club.body)).toBe(201);
    const clubId = (club.body as { id: string }).id;
    const venue = await driver.rawRequest("POST", `/api/league/clubs/${clubId}/venues`, { name: "Rathaussaal", city: "Esslingen" });
    expect(venue.status, JSON.stringify(venue.body)).toBe(201);
    const venueId = (venue.body as { id: string }).id;
    expect(
      (await driver.rawRequest("PUT", `/api/tournaments/${t.id}/teams/${teams[0].id}/club`, { leagueClubId: clubId, clubTeamNumber: 1 })).status,
    ).toBe(200);

    // Draw numbers by lot: every team gets one of 1..4.
    const lot = await driver.rawRequest("PUT", `/api/tournaments/${t.id}/draw-numbers`, { mode: "lot" });
    expect(lot.status, JSON.stringify(lot.body)).toBe(200);
    const drawn = (lot.body as { teams: { drawNumber: number | null }[] }).teams.map((x) => x.drawNumber).sort();
    expect(drawn).toEqual([1, 2, 3, 4]);

    await driver.generateRound(t.id); // the whole schedule
    // After the schedule: the draw numbers are fixed.
    expect((await driver.rawRequest("PUT", `/api/tournaments/${t.id}/draw-numbers`, { mode: "lot" })).status).toBe(409);

    // The season calendar: three match days, round 3 central at the club's venue.
    const calendar = await driver.rawRequest("PUT", `/api/league/seasons/${season.id}/calendar`, {
      divisions: [
        {
          tournamentId: t.id,
          matchDays: [
            { roundNumber: 1, dateTime: DAYS[0] },
            { roundNumber: 2, dateTime: DAYS[1] },
            { roundNumber: 3, dateTime: DAYS[2], isCentral: true, centralVenueId: venueId },
          ],
        },
      ],
    });
    expect(calendar.status, JSON.stringify(calendar.body)).toBe(200);

    const fixturesOf = async () =>
      ((await driver.rawRequest("GET", `/api/tournaments/${t.id}/fixtures`)).body as { fixtures: FixtureJson[] }).fixtures;
    let fixtures = await fixturesOf();
    expect(fixtures).toHaveLength(6);
    for (const f of fixtures) expect(f.facts.at).toBe(DAYS[f.roundNumber - 1]);
    for (const f of fixtures.filter((x) => x.roundNumber === 3)) {
      expect(f.facts).toMatchObject({ central: true, venue: { name: "Rathaussaal" } });
    }
    // Team 1's home match outside the central round: its club's venue.
    const team1Home = fixtures.find((f) => f.roundNumber < 3 && f.home.id === teams[0].id);
    if (team1Home) expect(team1Home.facts.venue?.name).toBe("Rathaussaal");

    // A round-1 match is postponed to a later date (the division allows only earlier ones).
    const moved = fixtures.find((f) => f.roundNumber === 1)!;
    const other = fixtures.find((f) => f.roundNumber === 1 && f.teamPairingId !== moved.teamPairingId)!;
    const newDate = "2026-10-25T12:00:00.000Z";
    const request = await driver.rawRequest("POST", `/api/tournaments/${t.id}/team-matches/${moved.teamPairingId}/postponements`, {
      proposedAt: newDate,
      reason: "Bus strike",
    });
    expect(request.status, JSON.stringify(request.body)).toBe(201);
    const requestId = (request.body as { request: { id: string } }).request.id;
    expect((request.body as { ruleBlocks: string[] }).ruleBlocks).toContain("POSTPONEMENT_LATER_DATE");
    // One open request per match.
    expect(
      (await driver.rawRequest("POST", `/api/tournaments/${t.id}/team-matches/${moved.teamPairingId}/postponements`, { proposedAt: newDate })).status,
    ).toBe(409);

    const act = (action: string, acknowledge?: string[]) =>
      driver.rawRequest("PATCH", `/api/tournaments/${t.id}/postponements/${requestId}`, { action, ...(acknowledge ? { acknowledge } : {}) });
    const consent = await act("consent");
    expect(consent.status, JSON.stringify(consent.body)).toBe(200);
    expect((consent.body as { status: string }).status).toBe("CONSENTED");

    // Approval: the rule is an explained block; accepted, the match moves.
    const refused = await act("approve");
    expect(refused.status).toBe(409);
    expect((refused.body as { block: { code: string; overridable: boolean } }).block).toMatchObject({
      code: "POSTPONEMENT_LATER_DATE",
      overridable: true,
    });
    const approved = await act("approve", ["POSTPONEMENT_LATER_DATE"]);
    expect(approved.status, JSON.stringify(approved.body)).toBe(200);
    expect((approved.body as { status: string }).status).toBe("APPROVED");
    // Decided: no second answer.
    expect((await act("refuse")).status).toBe(409);

    const match = await driver.rawRequest("GET", `/api/tournaments/${t.id}/team-matches/${moved.teamPairingId}`);
    expect((match.body as { facts: FactsJson }).facts).toMatchObject({ at: newDate, postponed: true, postponedFrom: DAYS[0] });

    // Results: round 1's other match and all of round 2, while the postponed match is open.
    const order = (teamId: string) => teams.findIndex((x) => x.id === teamId);
    const winHome = (tp: { homeTeam: { id: string }; awayTeam: { id: string } | null }) =>
      order(tp.homeTeam.id) < order(tp.awayTeam!.id) ? "WHITE_WIN" : "BLACK_WIN";
    const round1 = await driver.getRound(t.id, 1);
    const round1Other = (round1.teamPairings ?? []).filter((tp) => tp.id === other.teamPairingId);
    await driver.submitBoardResults(
      t.id,
      1,
      round1Other.flatMap((tp) => tp.boardPairings.map((bp) => ({ boardPairingId: bp.id, result: winHome(tp) }))),
    );
    const round2 = await driver.getRound(t.id, 2);
    await driver.submitBoardResults(
      t.id,
      2,
      (round2.teamPairings ?? []).flatMap((tp) => tp.boardPairings.map((bp) => ({ boardPairingId: bp.id, result: winHome(tp) }))),
    );
    expect((await driver.getRound(t.id, 1)).status).not.toBe("COMPLETED");
    expect((await driver.getRound(t.id, 2)).status).toBe("COMPLETED");

    // The table counts the three played matches (2 match points a win), not only the completed round 2.
    const standings = (await driver.rawRequest("GET", `/api/tournaments/${t.id}/standings`)).body as {
      rows?: { matchPoints: number }[];
    };
    const rows = Array.isArray(standings) ? (standings as { matchPoints: number }[]) : (standings.rows ?? []);
    expect(rows.reduce((sum, r) => sum + r.matchPoints, 0)).toBe(6);

    // The fixture list shows the original date with the moved match.
    fixtures = await fixturesOf();
    expect(fixtures.find((f) => f.teamPairingId === moved.teamPairingId)!.facts.postponedFrom).toBe(DAYS[0]);

    // League WTO port, phase 7 (SVW WTO § 14 (6) S. 2): a match of the last round is not moved —
    // a request names the rule, a direct postpone asks for it (class i), earlier too.
    const lastRound = fixtures.find((f) => f.roundNumber === 3)!;
    const lastRequest = await driver.rawRequest("POST", `/api/tournaments/${t.id}/team-matches/${lastRound.teamPairingId}/postponements`, {
      proposedAt: "2027-01-10T13:00:00.000Z",
    });
    expect(lastRequest.status, JSON.stringify(lastRequest.body)).toBe(201);
    expect((lastRequest.body as { ruleBlocks: string[] }).ruleBlocks).toContain("POSTPONEMENT_LAST_ROUND");
    const lastRequestId = (lastRequest.body as { request: { id: string } }).request.id;
    expect((await driver.rawRequest("PATCH", `/api/tournaments/${t.id}/postponements/${lastRequestId}`, { action: "withdraw" })).status).toBe(200);
    const direct = await driver.rawRequest("PATCH", `/api/tournaments/${t.id}/team-matches/${lastRound.teamPairingId}`, {
      postpone: true,
      scheduledAt: "2027-01-10T13:00:00.000Z",
    });
    expect(direct.status).toBe(409);
    expect((direct.body as { block: { code: string; overridable: boolean } }).block).toMatchObject({ code: "POSTPONEMENT_LAST_ROUND", overridable: true });

    // The calendar feed of a team of the postponed match (public once published).
    await driver.publishTournament(t.id, true);
    const ical = await driver.rawRequest("GET", `/api/public/tournaments/${t.id}/teams/${moved.home.id}/ical`);
    expect(ical.status).toBe(200);
    expect(ical.headers["content-type"]).toContain("text/calendar");
    const text = String(ical.body);
    expect(text).toContain(`UID:match-${moved.teamPairingId}@openpairing2`);
    expect(text).toMatch(/SEQUENCE:\d+/);
    expect(text).toContain("LOCATION:Rathaussaal");
    // Three matches of the team, one of them postponed.
    expect(text.match(/BEGIN:VEVENT/g)).toHaveLength(3);
    expect(text).toMatch(/SUMMARY:[^\r\n]*\(/);

    // The club's public fixtures: home matches only.
    const clubFixtures = await driver.rawRequest("GET", `/api/public/events/${season.id}/clubs/${clubId}/fixtures.json?homeOnly=1`);
    expect(clubFixtures.status).toBe(200);
    const homeOnly = (clubFixtures.body as { fixtures: FixtureJson[] }).fixtures;
    expect(homeOnly.length).toBeGreaterThan(0);
    for (const f of homeOnly) expect(f.home.id).toBe(teams[0].id);
  });
});
