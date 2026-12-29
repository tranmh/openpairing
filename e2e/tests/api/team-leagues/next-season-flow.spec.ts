import { test, expect } from "../../../fixtures/base";
import type { TournamentDriver } from "../../../drivers/tournament-driver";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";
import { createEvent } from "../../../helpers/events";
import { uniqueId } from "../../../helpers/unique-id";

/**
 * League WTO port, phase 6 (SVW WTO § 11; docs/plans/league-wto-rules.md):
 * an Oberliga (one relegation place) above a Landesliga (one promotion place).
 * A team withdrawn from the Oberliga goes down in addition to the relegation
 * place (§ 11 (3)); the promotion waivers run the § 11 (4) chain (Nachrücker →
 * one relegation fewer → the team kept up waives → the 2. Nachrücker); a team
 * placed "does not enter"; the club's squad list is carried as PENDING
 * entries. In the new season (no rounds) a team moves between the divisions;
 * a move out of the season is refused.
 */

interface Plan {
  refusals: { code: string }[];
  notices: { code: string; params: Record<string, unknown> }[];
  reprieves: { teamId: string | null; declined: boolean; byTeamId: string }[];
  divisions: { sourceId: string; sizeAfter: number; withdrawnIn: number; teams: { id: string; movement: string }[] }[];
  leaving: { id: string; movement: string }[];
}

async function division(driver: TournamentDriver, eventId: string, name: string, fields: Record<string, unknown>) {
  const t = await driver.createTournament({ ...new TournamentBuilder().rrTeam(1).withRounds(3).build(), name, eventId, ...fields });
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

/** The whole schedule; the team created first wins every match. */
async function finish(driver: TournamentDriver, d: { id: string; teams: { id: string }[] }) {
  const order = (teamId: string) => d.teams.findIndex((t) => t.id === teamId);
  await driver.generateRound(d.id);
  for (let n = 1; n <= 3; n++) {
    const round = await driver.getRound(d.id, n);
    const results = (round.teamPairings ?? []).flatMap((tp) =>
      tp.boardPairings.map((bp) => ({ boardPairingId: bp.id, result: order(tp.homeTeam.id) < order(tp.awayTeam!.id) ? "WHITE_WIN" : "BLACK_WIN" })),
    );
    await driver.submitBoardResults(d.id, n, results);
  }
  if ((await driver.getTournament(d.id)).status !== "COMPLETED") {
    const res = await driver.rawRequest("PUT", `/api/tournaments/${d.id}`, { action: "setStatus", status: "COMPLETED" });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
  }
}

test.describe("team leagues: the next season under SVW WTO § 11 (league WTO port, phase 6)", () => {
  test("withdrawn team, declined promotions, placements, squads carried, team move", async ({ driver }) => {
    const season = await createEvent(driver, { fields: { kind: "LEAGUE_SEASON", seasonLabel: "2026/27" } });
    const ol = await division(driver, season.id, "Oberliga", { leagueLevel: 1, promotionSlots: 0, relegationSlots: 1 });
    const ll = await division(driver, season.id, "Landesliga", { leagueLevel: 2, promotionSlots: 1, relegationSlots: 0 });
    expect((await driver.rawRequest("PUT", `/api/tournaments/${ll.id}`, { parentDivisionId: ol.id })).status).toBe(200);
    await finish(driver, ol);
    await finish(driver, ll);

    // § 11 (3): Oberliga Team 2 withdraws after the last round (the § 8 (2) treatment named first).
    const [ol1, ol2, , ol4] = ol.teams;
    const withdraw = (acknowledge?: string[]) =>
      driver.rawRequest("PATCH", `/api/tournaments/${ol.id}/teams/${ol2.id}`, { active: false, withdrawnAfterRound: 3, ...(acknowledge ? { acknowledge } : {}) });
    let res = await withdraw();
    if (res.status === 409) res = await withdraw([(res.body as { code: string }).code]);
    expect(res.status, JSON.stringify(res.body)).toBe(200);

    const rollover = (body: Record<string, unknown>) =>
      driver.rawRequest("POST", `/api/league/seasons/${season.id}/rollover`, { name: `Liga 2027/28 ${uniqueId()}`, ...body });
    const plan = async (body: Record<string, unknown>) => {
      const r = await rollover({ preview: true, ...body });
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      return (r.body as { plan: Plan }).plan;
    };
    const movement = (p: Plan, teamId: string) => [...p.divisions.flatMap((d) => d.teams), ...p.leaving].find((t) => t.id === teamId)?.movement;

    const withdrawn = await plan({});
    expect(withdrawn.refusals).toEqual([]);
    // The relegation place goes to the last active team; the withdrawn one goes down in addition.
    expect(movement(withdrawn, ol4.id)).toBe("RELEGATED");
    expect(movement(withdrawn, ol2.id)).toBe("RELEGATED");
    expect(withdrawn.notices.map((n) => n.code)).toContain("WITHDRAWN_RELEGATED");
    // The Landesliga plays with one more team: 4 − 1 up + 2 down.
    expect(withdrawn.divisions.find((d) => d.sourceId === ll.id)).toMatchObject({ sizeAfter: 5, withdrawnIn: 1 });

    // § 11 (4): the winner and the Nachrücker waive → the Oberliga relegates one fewer (Team 4 stays).
    const [ll1, ll2, ll3, ll4] = ll.teams;
    const reduced = await plan({ declinedPromotions: [ll1.id, ll2.id] });
    expect(reduced.refusals).toEqual([]);
    expect(reduced.reprieves).toEqual([expect.objectContaining({ teamId: ol4.id, declined: false, byTeamId: ll2.id })]);
    expect(movement(reduced, ol4.id)).toBe("STAYS");
    expect(movement(reduced, ll3.id)).toBe("STAYS");
    // ... Team 4 waives staying up: it goes down, the 2. Nachrücker goes up.
    const chain = await plan({ declinedPromotions: [ll1.id, ll2.id], declinedReprieves: [ol4.id] });
    expect(movement(chain, ol4.id)).toBe("RELEGATED");
    expect(movement(chain, ll3.id)).toBe("PROMOTED");

    // The director's placement: Landesliga Team 4 does not enter; an unknown division is refused.
    const placed = await plan({ placements: [{ teamId: ll4.id, divisionId: null }] });
    expect(movement(placed, ll4.id)).toBe("NOT_ENTERED");
    expect((await plan({ placements: [{ teamId: ll4.id, divisionId: "nope" }] })).refusals.map((r) => r.code)).toEqual(["PLACEMENT_INVALID"]);

    // A club with Oberliga Team 1 and its approved squad list.
    const club = await driver.rawRequest("POST", "/api/league/clubs", { name: `SV Next ${uniqueId()}` });
    const clubId = (club.body as { id: string }).id;
    expect((await driver.rawRequest("PUT", `/api/tournaments/${ol.id}/teams/${ol1.id}/club`, { leagueClubId: clubId, clubTeamNumber: 1 })).status).toBe(200);
    // After the last round the window is closed: the director accepts it (§ 12 (2)).
    const entry = await driver.rawRequest("POST", `/api/league/seasons/${season.id}/squads?ack=SQUAD_WINDOW_CLOSED`, {
      leagueClubId: clubId, name: "Carried, Player", teamNumber: 1, email: "carried@example.org", approve: true,
    });
    expect(entry.status, JSON.stringify(entry.body)).toBe(201);

    const created = await rollover({ seasonLabel: "2027/28", placements: [{ teamId: ll4.id, divisionId: null }] });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const applied = created.body as { eventId: string; divisions: Record<string, string>; squadEntriesCarried: number };
    expect(applied.squadEntriesCarried).toBe(1);
    const nextOl = applied.divisions[ol.id];
    const nextLl = applied.divisions[ll.id];
    expect((await driver.getTeams(nextLl)).map((t) => t.name).sort()).toEqual(
      ["Landesliga Team 2", "Landesliga Team 3", "Oberliga Team 2", "Oberliga Team 4"],
    );

    // The new season's divisions have no round: a team moves between them.
    const mover = (await driver.getTeams(nextLl)).find((t) => t.name === "Landesliga Team 2")!;
    const moved = await driver.rawRequest("POST", `/api/tournaments/${nextLl}/teams/${mover.id}/move`, { targetTournamentId: nextOl });
    expect(moved.status, JSON.stringify(moved.body)).toBe(200);
    expect((await driver.getTeams(nextOl)).map((t) => t.name)).toContain("Landesliga Team 2");
    // Out of the season: refused, explained.
    const outside = await driver.rawRequest("POST", `/api/tournaments/${nextOl}/teams/${mover.id}/move`, { targetTournamentId: ol.id });
    expect(outside.status).toBe(409);
    expect((outside.body as { code: string }).code).toBe("TEAM_MOVE_OTHER_SEASON");
  });
});
