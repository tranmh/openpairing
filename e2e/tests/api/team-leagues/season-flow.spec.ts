import { test, expect } from "../../../fixtures/base";
import type { TournamentDriver } from "../../../drivers/tournament-driver";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";
import { createEvent } from "../../../helpers/events";
import { uniqueId } from "../../../helpers/unique-id";

/**
 * Team leagues, Phase 2 (docs/plans/team-leagues.md): a league season with
 * two four-team divisions (Oberliga above Landesliga), a club with a venue, the club
 * number rule, the division fields refused on an individual tournament, and
 * the season rollover — refused while a division is unfinished, then the next
 * season created with the promoted and relegated teams moved and the club
 * links kept. The substitution rule: the Landesliga winner is the club's
 * team II while its team I stays in the Oberliga, so the winner does not go
 * up and the runner-up takes the place; a waiver passes it on once more.
 */

interface RolloverBody {
  plan: {
    refusals: { code: string }[];
    substitutions: { teamId: string; reason: string; substituteId: string | null; passedOver?: string[] }[];
    reprieves: { divisionId: string | null; byTeamId: string; declined: boolean }[];
    divisions: { sourceId: string; teams: { id: string; name: string; movement: string }[] }[];
  };
}

/** A four-team, one-board team round robin of the season (three rounds). */
async function division(driver: TournamentDriver, eventId: string, name: string, fields: Record<string, unknown>) {
  const t = await driver.createTournament({
    ...new TournamentBuilder().rrTeam(1).withRounds(3).build(),
    name,
    eventId,
    ...fields,
  });
  await driver.addPlayersBulk(t.id, generatePlayers(4));
  const players = (await driver.getPlayers(t.id)).sort((a, b) => a.startingRank - b.startingRank);
  const teams = [];
  for (const [i, p] of players.entries()) {
    const team = await driver.createTeam(t.id, { name: `${name} Team ${i + 1}` });
    await driver.assignMembers(t.id, team.id, [{ playerId: p.id, boardNumber: 1 }]);
    teams.push(team);
  }
  return { id: t.id, teams };
}

/**
 * Plays the whole schedule (the team created first wins every match: Team 1
 * on top, Team 4 last) and finishes the division.
 */
async function finish(driver: TournamentDriver, division: { id: string; teams: { id: string }[] }) {
  const order = (teamId: string) => division.teams.findIndex((t) => t.id === teamId);
  await driver.generateRound(division.id); // the whole schedule at once
  for (let n = 1; n <= 3; n++) {
    const round = await driver.getRound(division.id, n);
    const results = (round.teamPairings ?? []).flatMap((tp) =>
      tp.boardPairings.map((bp) => ({
        boardPairingId: bp.id,
        // One board, the home team has white (colorForHome WHITE).
        result: order(tp.homeTeam.id) < order(tp.awayTeam!.id) ? "WHITE_WIN" : "BLACK_WIN",
      })),
    );
    await driver.submitBoardResults(division.id, n, results);
  }
  const t = await driver.getTournament(division.id);
  if (t.status !== "COMPLETED") {
    const res = await driver.rawRequest("PUT", `/api/tournaments/${division.id}`, { action: "setStatus", status: "COMPLETED" });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
  }
}

test.describe("team leagues: season, divisions, clubs, rollover", () => {
  test("a season from its divisions and clubs to the next season", async ({ driver }) => {
    const season = await createEvent(driver, { fields: { kind: "LEAGUE_SEASON", seasonLabel: "2026/27" } });
    expect(season.kind).toBe("LEAGUE_SEASON");

    // Divisions: Oberliga (level 1, one relegated) above Landesliga (level 2, one promoted).
    const ol = await division(driver, season.id, "Oberliga", { leagueLevel: 1, promotionSlots: 0, relegationSlots: 1 });
    const ll = await division(driver, season.id, "Landesliga", { leagueLevel: 2, promotionSlots: 1, relegationSlots: 0 });
    const parent = await driver.rawRequest("PUT", `/api/tournaments/${ll.id}`, { parentDivisionId: ol.id });
    expect(parent.status, JSON.stringify(parent.body)).toBe(200);
    // Not a division below it.
    expect((await driver.rawRequest("PUT", `/api/tournaments/${ol.id}`, { parentDivisionId: ll.id })).status).toBe(400);

    // An individual tournament has no division settings.
    const swiss = await driver.rawRequest("POST", "/api/tournaments", { ...new TournamentBuilder().swiss().build(), leagueLevel: 1 });
    expect(swiss.status).toBe(400);

    // Unfinished divisions: the rollover is refused, with the reasons.
    const rollover = (body: Record<string, unknown>) =>
      driver.rawRequest("POST", `/api/league/seasons/${season.id}/rollover`, { name: "Liga 2027/28", ...body });
    const early = await rollover({ preview: true });
    expect(early.status).toBe(200);
    // Nothing played: both divisions unfinished, and every border rank shared.
    expect((early.body as RolloverBody).plan.refusals.map((r) => r.code).sort()).toEqual([
      "DIVISION_NOT_FINISHED",
      "DIVISION_NOT_FINISHED",
      "ZONE_UNDECIDED",
      "ZONE_UNDECIDED",
    ]);
    expect((await rollover({})).status).toBe(409);

    await finish(driver, ol);
    await finish(driver, ll);

    // Finished: Landesliga's winner comes up, Oberliga's last goes down.
    const ready = (await rollover({ preview: true })).body as RolloverBody;
    expect(ready.plan.refusals).toEqual([]);
    const moved = ready.plan.divisions.flatMap((d) =>
      d.teams.filter((t) => t.movement !== "STAYS").map((t) => `${d.sourceId}:${t.movement}`),
    );
    expect(moved.sort()).toEqual([`${ll.id}:RELEGATED`, `${ol.id}:PROMOTED`].sort());
    const stays = (divisionId: string) =>
      ready.plan.divisions.find((d) => d.sourceId === divisionId)!.teams.find((t) => t.movement === "STAYS")!.id;

    // A point deduction (Phase 2b) on the Oberliga's relegated team: the
    // table counts it, the movements stay the same.
    // (A division's plan lists the teams it holds next season: the relegated
    // Oberliga team under the Landesliga.)
    const movementOf = (plan: RolloverBody["plan"], teamId: string) =>
      plan.divisions.flatMap((d) => d.teams).find((t) => t.id === teamId)?.movement;
    const relegated = ready.plan.divisions.flatMap((d) => d.teams).find((t) => t.movement === "RELEGATED")!.id;
    expect(ol.teams.map((t) => t.id)).toContain(relegated);
    const teamRow = async () => {
      const rows = (await driver.rawRequest("GET", `/api/tournaments/${ol.id}/standings`)).body as {
        rows: { teamId: string; matchPoints: number; gamePoints: number }[];
      };
      return rows.rows.find((r) => r.teamId === relegated)!;
    };
    const before = await teamRow();
    const emptyPenalty = await driver.rawRequest("POST", `/api/tournaments/${ol.id}/team-penalties`, {
      teamId: relegated, matchPoints: 0, boardPoints: 0, reason: "nothing", decidedOn: "2027-05-01",
    });
    expect(emptyPenalty.status).toBe(400);
    const penalty = await driver.rawRequest("POST", `/api/tournaments/${ol.id}/team-penalties`, {
      teamId: relegated, matchPoints: 0, boardPoints: 1, reason: "Late lineup report", decidedOn: "2027-05-01",
    });
    expect(penalty.status, JSON.stringify(penalty.body)).toBe(201);
    expect((await driver.rawRequest("GET", `/api/tournaments/${ol.id}/team-penalties`)).body).toEqual(
      expect.arrayContaining([expect.objectContaining({ teamId: relegated, boardPoints: 1, reason: "Late lineup report" })]),
    );
    const after = await teamRow();
    // League WTO port, phase 1: a team tournament created in a league season
    // gets the SVW WTO default — match points 2-1-0 (§ 15 (1)) — so the
    // board-point deduction lowers the board points only, and a match-point
    // deduction is taken (under 1-½-0 it would be refused, Phase 2b review,
    // finding 17: covered by team-penalties/__tests__/route.test.ts).
    expect((await driver.getTournament(ol.id)).pairingsAccordingTo).toBe("MATCH_POINTS_2_1_0");
    expect(after.matchPoints).toBe(before.matchPoints);
    expect(after.gamePoints).toBe(before.gamePoints - 1);
    const matchPointPenalty = await driver.rawRequest("POST", `/api/tournaments/${ol.id}/team-penalties`, {
      teamId: relegated, matchPoints: 1, boardPoints: 0, reason: "Match points", decidedOn: "2027-05-01",
    });
    expect(matchPointPenalty.status, JSON.stringify(matchPointPenalty.body)).toBe(201);
    expect((await teamRow()).matchPoints).toBe(before.matchPoints - 1);
    const penalized = (await rollover({ preview: true })).body as RolloverBody;
    expect(penalized.plan.refusals).toEqual([]);
    expect(movementOf(penalized.plan, relegated)).toBe("RELEGATED");

    // A club and its venue.
    const club = await driver.rawRequest("POST", "/api/league/clubs", { name: `SV E2E ${uniqueId()}`, zps: "c0327" });
    expect(club.status, JSON.stringify(club.body)).toBe(201);
    const clubId = (club.body as { id: string }).id;
    expect((club.body as { zps: string }).zps).toBe("C0327");
    const venue = await driver.rawRequest("POST", `/api/league/clubs/${clubId}/venues`, { name: "Bürgerhaus", city: "Stuttgart" });
    expect(venue.status).toBe(201);
    expect((venue.body as { number: number }).number).toBe(1);

    // The club's team I stays in the Oberliga, its team II won the Landesliga; II twice: 409.
    const setClub = (tid: string, teamId: string, n: number) =>
      driver.rawRequest("PUT", `/api/tournaments/${tid}/teams/${teamId}/club`, { leagueClubId: clubId, clubTeamNumber: n });
    const [llWinner, llSecond] = ll.teams;
    expect((await setClub(ol.id, stays(ol.id), 1)).status).toBe(200);
    expect((await setClub(ll.id, llWinner.id, 2)).status).toBe(200);
    expect((await setClub(ll.id, llSecond.id, 2)).status).toBe(409);
    // A club that fields teams is not deleted.
    expect((await driver.rawRequest("DELETE", `/api/league/clubs/${clubId}`)).status).toBe(409);

    // Substitution: the winner would play in the club's team I's division, so
    // the runner-up goes up in its place (explained in the plan).
    const substituted = (await rollover({ preview: true })).body as RolloverBody;
    expect(substituted.plan.refusals).toEqual([]);
    expect(substituted.plan.substitutions).toEqual([
      expect.objectContaining({ teamId: llWinner.id, reason: "CLUB_TEAM", substituteId: llSecond.id }),
    ]);
    // The runner-up (the Nachrücker) waives as well: SVW WTO § 11 (4) S. 2 —
    // the Oberliga relegates one team fewer, the place stays closed (league
    // WTO port, phase 6; before it, the place passed to the third).
    const waived = (await rollover({ preview: true, declinedPromotions: [llSecond.id] })).body as RolloverBody;
    expect(waived.plan.substitutions).toEqual([
      expect.objectContaining({ teamId: llWinner.id, reason: "CLUB_TEAM", substituteId: null, passedOver: ["Landesliga Team 2"] }),
    ]);
    expect(waived.plan.reprieves).toEqual([expect.objectContaining({ divisionId: ol.id, byTeamId: llSecond.id, declined: false })]);

    const created = await rollover({ seasonLabel: "2027/28" });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const next = await driver.rawRequest("GET", `/api/events/${(created.body as { eventId: string }).eventId}`);
    const nextEvent = next.body as {
      kind: string;
      seasonLabel: string;
      previousSeasonId: string;
      tournaments: { id: string; name: string; status: string; leagueLevel: number; parentDivisionId: string | null }[];
    };
    expect(nextEvent).toMatchObject({ kind: "LEAGUE_SEASON", seasonLabel: "2027/28", previousSeasonId: season.id });
    const nextOl = nextEvent.tournaments.find((t) => t.name === "Oberliga")!;
    const nextLl = nextEvent.tournaments.find((t) => t.name === "Landesliga")!;
    expect(nextOl).toMatchObject({ status: "SETUP", leagueLevel: 1, parentDivisionId: null });
    expect(nextLl).toMatchObject({ status: "SETUP", leagueLevel: 2, parentDivisionId: nextOl.id });
    expect((await driver.getTeams(nextOl.id)).map((t) => t.name).sort()).toEqual(
      ["Landesliga Team 2", "Oberliga Team 1", "Oberliga Team 2", "Oberliga Team 3"],
    );

    // The club's team II stays in the Landesliga.
    expect((await driver.getTeams(nextLl.id)).map((t) => t.name)).toContain("Landesliga Team 1");
    // The club link travels with the team: two teams this season, two next season.
    const clubView = await driver.rawRequest("GET", `/api/league/clubs/${clubId}`);
    expect((clubView.body as { teams: unknown[] }).teams.length).toBe(4);

    // Rolled over once only.
    expect(((await rollover({ preview: true })).body as RolloverBody).plan.refusals.map((r) => r.code)).toContain("ALREADY_ROLLED_OVER");
  });
});
