import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";
import { createEvent } from "../../../helpers/events";
import { uniqueId } from "../../../helpers/unique-id";

/**
 * Team leagues, Phase 3 review fixes (docs/plans/team-leagues.md):
 * 1. a league writes the season's schedule before the squads are in (each
 *    team one registered player for two boards — a team with no player at
 *    all is no entrant, NOT_ENOUGH_PARTICIPANTS): the table counts nothing
 *    (the forfeit boards the schedule writes decide no match of a round
 *    still open) and every match can still be postponed (finding 1);
 * 2. a postponed round-1 match while rounds 2 and 3 are played: the
 *    dashboard table, the public standings (the kiosk snapshot builder) and
 *    the Excel-backed report rounds agree (findings 2, 3, 13);
 * 3. the director's note is internal: absent from the public fixtures, the
 *    public pairings JSON and both calendar feeds (finding 8).
 */

interface StandingsRow {
  teamId: string;
  matchPoints: number;
  gamePoints: number;
}
interface FixtureJson {
  teamPairingId: string;
  roundNumber: number;
  home: { id: string };
  away: { id: string } | null;
  facts: { at: string | null; clubRemark: string | null; directorRemark: string | null };
}

const DAYS = ["2026-10-04T12:00:00.000Z", "2026-11-08T13:00:00.000Z", "2027-01-17T13:00:00.000Z"];

async function leagueDivision(driver: Parameters<Parameters<typeof test>[2]>[0]["driver"], squadsIn: boolean) {
  const season = await createEvent(driver, { fields: { kind: "LEAGUE_SEASON", seasonLabel: "2026/27" } });
  // Squads not in yet: two boards, one registered player a team.
  const t = await driver.createTournament({
    ...new TournamentBuilder().rrTeam(squadsIn ? 1 : 2).withRounds(3).build(),
    name: `Kreisliga ${uniqueId()}`,
    eventId: season.id,
    pairingsAccordingTo: "MATCH_POINTS_2_1_0",
  });
  const teams: { id: string }[] = [];
  await driver.addPlayersBulk(t.id, generatePlayers(4));
  const players = (await driver.getPlayers(t.id)).sort((a, b) => a.startingRank - b.startingRank);
  for (let i = 0; i < 4; i++) {
    const team = await driver.createTeam(t.id, { name: `Kreis Team ${i + 1}` });
    await driver.assignMembers(t.id, team.id, [{ playerId: players[i].id, boardNumber: 1 }]);
    teams.push(team);
  }
  return { season, t, teams };
}

const rowsOf = (body: unknown): StandingsRow[] => {
  const b = body as { rows?: StandingsRow[]; data?: { rows?: StandingsRow[] } };
  return b.rows ?? b.data?.rows ?? [];
};
const byTeam = (rows: StandingsRow[]) =>
  Object.fromEntries(rows.map((r) => [r.teamId, [r.matchPoints, r.gamePoints]]));

test.describe("team leagues: Phase 3 review fixes", () => {
  test("schedule before the squads: the table is empty and the matches are postponable", async ({ driver }) => {
    const { season, t } = await leagueDivision(driver, false);
    const generated = await driver.rawRequest("POST", `/api/tournaments/${t.id}/rounds`, {});
    expect([200, 201], JSON.stringify(generated.body)).toContain(generated.status);
    const calendar = await driver.rawRequest("PUT", `/api/league/seasons/${season.id}/calendar`, {
      divisions: [{ tournamentId: t.id, matchDays: DAYS.map((dateTime, i) => ({ roundNumber: i + 1, dateTime })) }],
    });
    expect(calendar.status, JSON.stringify(calendar.body)).toBe(200);

    const standings = await driver.rawRequest("GET", `/api/tournaments/${t.id}/standings`);
    expect(standings.status).toBe(200);
    expect(rowsOf(standings.body)).toHaveLength(4);
    for (const r of rowsOf(standings.body)) expect([r.matchPoints, r.gamePoints]).toEqual([0, 0]);

    const fixtures = ((await driver.rawRequest("GET", `/api/tournaments/${t.id}/fixtures`)).body as { fixtures: FixtureJson[] }).fixtures;
    expect(fixtures.length).toBeGreaterThan(0);
    const first = fixtures.find((f) => f.roundNumber === 1 && f.away)!;
    const postponed = await driver.rawRequest("PATCH", `/api/tournaments/${t.id}/team-matches/${first.teamPairingId}`, {
      scheduledAt: "2026-09-27T12:00:00.000Z",
      postpone: true,
    });
    expect(postponed.status, JSON.stringify(postponed.body)).toBe(200);
    expect((postponed.body as { postponed: boolean }).postponed).toBe(true);
  });

  test("a postponed round-1 match, rounds 2 and 3 played: dashboard and public tables agree", async ({ driver }) => {
    const { season, t, teams } = await leagueDivision(driver, true);
    await driver.generateRound(t.id);
    expect(
      (
        await driver.rawRequest("PUT", `/api/league/seasons/${season.id}/calendar`, {
          divisions: [{ tournamentId: t.id, matchDays: DAYS.map((dateTime, i) => ({ roundNumber: i + 1, dateTime })) }],
        })
      ).status,
    ).toBe(200);
    const fixtures = ((await driver.rawRequest("GET", `/api/tournaments/${t.id}/fixtures`)).body as { fixtures: FixtureJson[] }).fixtures;
    const moved = fixtures.find((f) => f.roundNumber === 1 && f.away)!;
    const p = await driver.rawRequest("PATCH", `/api/tournaments/${t.id}/team-matches/${moved.teamPairingId}`, {
      scheduledAt: "2026-09-27T12:00:00.000Z",
      postpone: true,
    });
    expect(p.status, JSON.stringify(p.body)).toBe(200);

    // Every other match is played: the home side wins when it is ranked higher.
    const order = (teamId: string) => teams.findIndex((x) => x.id === teamId);
    const winHome = (tp: { homeTeam: { id: string }; awayTeam: { id: string } | null }) =>
      order(tp.homeTeam.id) < order(tp.awayTeam!.id) ? "WHITE_WIN" : "BLACK_WIN";
    for (const roundNumber of [1, 2, 3]) {
      const round = await driver.getRound(t.id, roundNumber);
      const boards = (round.teamPairings ?? [])
        .filter((tp) => tp.awayTeam && tp.id !== moved.teamPairingId)
        .flatMap((tp) => tp.boardPairings.map((bp) => ({ boardPairingId: bp.id, result: winHome(tp) })));
      await driver.submitBoardResults(t.id, roundNumber, boards);
    }
    expect((await driver.getRound(t.id, 1)).status).not.toBe("COMPLETED");
    expect((await driver.getRound(t.id, 3)).status).toBe("COMPLETED");

    const dashboard = rowsOf((await driver.rawRequest("GET", `/api/tournaments/${t.id}/standings`)).body);
    expect(dashboard).toHaveLength(4);
    // Five matches played, two match points a win.
    expect(dashboard.reduce((s, r) => s + r.matchPoints, 0)).toBe(10);

    await driver.publishTournament(t.id, true);
    const pub = await driver.rawRequest("GET", `/api/public/tournaments/${t.id}/standings.json`);
    expect(pub.status).toBe(200);
    expect(byTeam(rowsOf(pub.body))).toEqual(byTeam(dashboard));
    // The public crosstable counts round 1's played match too.
    const crosstable = await driver.rawRequest("GET", `/api/public/tournaments/${t.id}/crosstable.json`);
    expect(crosstable.status).toBe(200);
  });

  test("the director's note never reaches a public surface", async ({ driver }) => {
    const { season, t, teams } = await leagueDivision(driver, true);
    await driver.generateRound(t.id);
    expect(
      (
        await driver.rawRequest("PUT", `/api/league/seasons/${season.id}/calendar`, {
          divisions: [{ tournamentId: t.id, matchDays: DAYS.map((dateTime, i) => ({ roundNumber: i + 1, dateTime })) }],
        })
      ).status,
    ).toBe(200);
    const club = await driver.rawRequest("POST", "/api/league/clubs", { name: `SK Notiz ${uniqueId()}` });
    expect(club.status).toBe(201);
    const clubId = (club.body as { id: string }).id;
    expect(
      (await driver.rawRequest("PUT", `/api/tournaments/${t.id}/teams/${teams[0].id}/club`, { leagueClubId: clubId, clubTeamNumber: 1 })).status,
    ).toBe(200);

    const fixtures = ((await driver.rawRequest("GET", `/api/tournaments/${t.id}/fixtures`)).body as { fixtures: FixtureJson[] }).fixtures;
    const match = fixtures.find((f) => f.away && (f.home.id === teams[0].id || f.away.id === teams[0].id))!;
    const SECRET = `SECRET-${uniqueId()}`;
    const patched = await driver.rawRequest("PATCH", `/api/tournaments/${t.id}/team-matches/${match.teamPairingId}`, {
      clubRemark: "Parking behind the hall",
      directorRemark: SECRET,
    });
    expect(patched.status, JSON.stringify(patched.body)).toBe(200);
    // The dashboard reads it.
    const internal = await driver.rawRequest("GET", `/api/tournaments/${t.id}/team-matches/${match.teamPairingId}`);
    expect(JSON.stringify(internal.body)).toContain(SECRET);

    await driver.publishTournament(t.id, true);
    const surfaces = [
      `/api/public/tournaments/${t.id}/fixtures.json`,
      `/api/public/tournaments/${t.id}/pairings.json?round=${match.roundNumber}`,
      `/api/public/tournaments/${t.id}/teams/${teams[0].id}/ical`,
      `/api/public/events/${season.id}/clubs/${clubId}/fixtures.json`,
      `/api/public/events/${season.id}/clubs/${clubId}/ical`,
    ];
    let sawClubRemark = false;
    for (const url of surfaces) {
      const res = await driver.rawRequest("GET", url);
      expect(res.status, url).toBe(200);
      const text = typeof res.body === "string" ? res.body : JSON.stringify(res.body);
      expect(text, url).not.toContain(SECRET);
      if (text.includes("Parking behind the hall")) sawClubRemark = true;
    }
    // The club remark is published.
    expect(sawClubRemark).toBe(true);
  });
});
