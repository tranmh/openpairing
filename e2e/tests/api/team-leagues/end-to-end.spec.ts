import type { APIRequestContext } from "@playwright/test";
import { test, expect } from "../../../fixtures/base";
import { ApiDriver } from "../../../drivers/api-driver";
import type { TournamentDriver } from "../../../drivers/tournament-driver";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";
import { createEvent } from "../../../helpers/events";
import { insertPasswordResetTokenDirect, setLeagueInviteTokenDirect } from "../../../helpers/db-admin";
import { uniqueId } from "../../../helpers/unique-id";
import { resetRateLimitsByPrefix } from "../../../helpers/player-journey";

/**
 * Team leagues end to end (docs/plans/team-leagues.md, "Verification",
 * Phase 5/6): a season with two divisions — an Oberliga (four teams seated
 * from their rosters, one relegated) above a Landesliga in league mode
 * (four clubs' teams, squads and lineups, captains, one promoted, captain
 * results held back from the public until approved). Captain A submits the
 * lineup and the results of round 1's club match, captain B confirms, the
 * director approves; the public table, match card, team page and iCal are
 * checked at every step (held → released as "unconfirmed" once the
 * division's release flag is switched on → approved). A round-2 match is
 * postponed by the director and round 3 entered while it is open; the
 * postponed match is played last. Both divisions finished, the rollover
 * creates the next season with the Landesliga winner promoted and the
 * Oberliga's last relegated.
 */

const BASE_URL = process.env.BASE_URL || "http://localhost:3000";
const DAYS = ["2026-10-04T12:00:00.000Z", "2026-11-08T13:00:00.000Z", "2026-12-06T13:00:00.000Z"];
const POSTPONED_TO = "2027-01-24T13:00:00.000Z";

interface Board {
  id: string;
  boardNumber: number;
  whiteIsHome?: boolean | null;
}
interface Match {
  id: string;
  homeTeam: { id: string; name: string };
  awayTeam: { id: string; name: string } | null;
  boardPairings: Board[];
}
interface CaptainView {
  report: { status: string; allowed: string[] };
  boards: { id: string; boardNumber: number; whiteIsHome: boolean | null; result: string }[];
}
interface CardJson {
  match: {
    id: string;
    homeScore: number | null;
    awayScore: number | null;
    decided: boolean;
    report: "unconfirmed" | "held" | null;
    lineupsPublic: boolean;
    boards: { board: number; home: { name: string } | null; away: { name: string } | null; result: string | null }[];
    facts: { at: string | null; postponed: boolean; postponedFrom: string | null };
  };
}
interface DivisionJson {
  table: { afterRound: number | null; rows: { rank: number; teamId: string; matchPoints: number; gamePoints: number; zone: { zone: string | null } | null }[]; notes: { key: string }[] } | null;
}

/** The board result when the home team wins (`homeWins`) or loses: whiteIsHome known, else the home team White on odd boards. */
function boardResult(b: Board, homeWins: boolean): string {
  const homeWhite = b.whiteIsHome ?? b.boardNumber % 2 === 1;
  return homeWhite === homeWins ? "WHITE_WIN" : "BLACK_WIN";
}

/** A four-team, one-board team round robin seated from rosters (three rounds). */
async function rosterDivision(driver: TournamentDriver, eventId: string, name: string, fields: Record<string, unknown>) {
  const t = await driver.createTournament({
    ...new TournamentBuilder().rrTeam(1).withRounds(3).published().build(),
    name,
    eventId,
    pairingsAccordingTo: "MATCH_POINTS_2_1_0",
    ...fields,
  });
  await driver.addPlayersBulk(t.id, generatePlayers(4));
  const players = (await driver.getPlayers(t.id)).sort((a, b) => a.startingRank - b.startingRank);
  const teams: { id: string; name: string }[] = [];
  for (const [i, p] of players.entries()) {
    const team = await driver.createTeam(t.id, { name: `${name} Team ${i + 1}` });
    await driver.assignMembers(t.id, team.id, [{ playerId: p.id, boardNumber: 1 }]);
    teams.push({ id: team.id, name: team.name });
  }
  return { id: t.id, teams };
}

test.describe("team leagues: end to end", () => {
  test("captains report → director approves → public pages → postponement → rollover", async ({ driver, playwright }) => {
    test.setTimeout(300_000);
    const contexts: APIRequestContext[] = [];
    const freshDriver = async () => {
      const ctx = await playwright.request.newContext({ baseURL: BASE_URL, extraHTTPHeaders: { Accept: "application/json" } });
      contexts.push(ctx);
      return new ApiDriver(ctx, BASE_URL);
    };
    const anon = await playwright.request.newContext({ baseURL: BASE_URL, extraHTTPHeaders: { Accept: "application/json" } });
    contexts.push(anon);
    const pub = async <T>(path: string): Promise<T> => {
      const res = await anon.get(path);
      expect(res.status(), `${path}: ${(await res.text()).slice(0, 300)}`).toBe(200);
      return (await res.json()) as T;
    };
    await resetRateLimitsByPrefix("league-invite-accept:");
    try {
      const uid = uniqueId();
      const season = await createEvent(driver, { fields: { kind: "LEAGUE_SEASON", seasonLabel: "2026/27" } });

      // ── The divisions ──
      const ol = await rosterDivision(driver, season.id, "Oberliga", { leagueLevel: 1, promotionSlots: 0, relegationSlots: 1 });
      const llT = await driver.createTournament({
        ...new TournamentBuilder().rrTeam(2).withRounds(3).published().build(),
        name: "Landesliga",
        eventId: season.id,
        pairingsAccordingTo: "MATCH_POINTS_2_1_0",
        leagueLevel: 2,
        promotionSlots: 1,
        relegationSlots: 0,
        leagueLineups: true,
        leagueReleaseResults: false,
      });
      const ll = llT.id;
      const llSlug = String((llT as unknown as { publicSlug?: string }).publicSlug ?? ll);
      expect((await driver.rawRequest("PUT", `/api/tournaments/${ll}`, { parentDivisionId: ol.id })).status).toBe(200);

      // ── Clubs, teams and squads of the Landesliga ──
      // Created in the order A, C, D, B: starting ranks 1–4, so Berger round 1
      // pairs A–B (the captains' match) and C–D. Strength: A > C > D > B.
      const clubNames = { A: "SK Nordstadt", C: "TSV Ostend", D: "SV Westpark", B: "SF Südhang" } as const;
      const team: Record<string, { id: string; name: string; clubId: string; squad: string[] }> = {};
      for (const key of ["A", "C", "D", "B"] as const) {
        const club = await driver.rawRequest("POST", "/api/league/clubs", { name: `${clubNames[key]} ${uid}` });
        expect(club.status, JSON.stringify(club.body)).toBe(201);
        const clubId = (club.body as { id: string }).id;
        const created = await driver.createTeam(ll, { name: `${clubNames[key]} ${uid}` });
        expect((await driver.rawRequest("PUT", `/api/tournaments/${ll}/teams/${created.id}/club`, { leagueClubId: clubId, clubTeamNumber: 1 })).status).toBe(200);
        const squad: string[] = [];
        for (let i = 1; i <= 2; i++) {
          const res = await driver.rawRequest("POST", `/api/league/seasons/${season.id}/squads`, {
            leagueClubId: clubId,
            name: `${key}-Spieler ${i}`,
            ratingNational: 2000 - i * 50,
            teamNumber: 1,
            approve: true,
          });
          expect(res.status, JSON.stringify(res.body)).toBe(201);
          squad.push((res.body as { id: string }).id);
        }
        team[key] = { id: created.id, name: created.name, clubId, squad };
      }
      const strength = (teamId: string) => ["A", "C", "D", "B"].findIndex((k) => team[k].id === teamId);
      const homeWins = (m: Match) => strength(m.homeTeam.id) < strength(m.awayTeam!.id);

      // ── Captains: A (a new account through the invitation), B (an existing account) ──
      const emailA = `cap-a-${uid}@example.org`.toLowerCase();
      expect((await driver.rawRequest("POST", `/api/league/teams/${team.A.id}/officials`, { email: emailA, role: "CAPTAIN" })).status).toBe(201);
      const tokenA = `e2e-ete-a-${uid}`;
      await setLeagueInviteTokenDirect(emailA, tokenA);
      const capA = await freshDriver();
      const acceptA = await capA.rawRequest("POST", "/api/league/invites/accept", { token: tokenA, account: { name: "Kapitän A", email: emailA, password: "Test123!captain" } });
      expect(acceptA.status, JSON.stringify(acceptA.body)).toBe(200);
      await capA.login(emailA, "Test123!captain");
      const emailB = `cap-b-${uid}@example.org`.toLowerCase();
      const capB = await freshDriver();
      await capB.registerUser("Kapitän B", emailB, "Test123!captain");
      await capB.login(emailB, "Test123!captain");
      expect((await driver.rawRequest("POST", `/api/league/teams/${team.B.id}/officials`, { email: emailB, role: "CAPTAIN" })).status).toBe(201);
      const tokenB = `e2e-ete-b-${uid}`;
      await setLeagueInviteTokenDirect(emailB, tokenB);
      // Final review M2: the existing account confirms its address (a password reset) and signs in again.
      const resetB = `e2e-ete-reset-b-${uid}`;
      await insertPasswordResetTokenDirect(emailB, resetB);
      expect((await capB.rawRequest("POST", "/api/auth/reset-password", { token: resetB, password: "Test123!captain2" })).status).toBe(200);
      await capB.login(emailB, "Test123!captain2");
      expect((await capB.rawRequest("POST", "/api/league/invites/accept", { token: tokenB })).status).toBe(200);

      // ── The schedule and the match days ──
      const generated = await driver.rawRequest("POST", `/api/tournaments/${ll}/rounds?ack=PARTICIPANTS_NOT_SORTED`);
      expect(generated.status, JSON.stringify(generated.body)).toBeLessThan(300);
      const calendar = await driver.rawRequest("PUT", `/api/league/seasons/${season.id}/calendar`, {
        divisions: [{ tournamentId: ll, matchDays: DAYS.map((dateTime, i) => ({ roundNumber: i + 1, dateTime })) }],
      });
      expect(calendar.status, JSON.stringify(calendar.body)).toBe(200);
      const matchesOf = async (n: number) => ((await driver.getRound(ll, n)).teamPairings ?? []) as unknown as Match[];
      const teamOf = (id: string) => Object.values(team).find((x) => x.id === id)!;
      /** The director's lineups for both sides (rank order), then the match's results by strength. */
      const directorLineups = async (m: Match) => {
        for (const [side, teamId] of [["home", m.homeTeam.id], ["away", m.awayTeam!.id]] as const) {
          const res = await driver.rawRequest("PUT", `/api/tournaments/${ll}/team-matches/${m.id}/lineups/${side}`, {
            entries: teamOf(teamId).squad.map((id, i) => ({ board: i + 1, squadEntryId: id })),
          });
          expect(res.status, JSON.stringify(res.body)).toBe(200);
        }
      };
      const directorResults = async (n: number, matchId: string) => {
        const m = (await matchesOf(n)).find((x) => x.id === matchId)!;
        expect(m.boardPairings).toHaveLength(2);
        const res = await driver.rawRequest("PATCH", `/api/tournaments/${ll}/rounds/${n}`, {
          boardResults: m.boardPairings.map((b) => ({ boardPairingId: b.id, result: boardResult(b, homeWins(m)) })),
        });
        expect(res.status, JSON.stringify(res.body)).toBe(200);
      };

      // ── Round 1: the captains' match A–B, and C–D by the director ──
      const round1 = await matchesOf(1);
      const ab = round1.find((m) => [m.homeTeam.id, m.awayTeam?.id].sort().join() === [team.A.id, team.B.id].sort().join())!;
      expect(ab, "A and B meet in round 1").toBeDefined();
      const cd = round1.find((m) => m.id !== ab.id)!;
      await directorLineups(cd);
      await directorResults(1, cd.id);

      const capRoute = (key: "A" | "B") => `/api/league/teams/${team[key].id}/matches/${ab.id}`;
      for (const [key, cap] of [["A", capA], ["B", capB]] as const) {
        const res = await cap.rawRequest("PUT", `${capRoute(key)}/lineup`, { entries: team[key].squad.map((id, i) => ({ board: i + 1, squadEntryId: id })) });
        expect(res.status, JSON.stringify(res.body)).toBe(200);
      }
      const viewA = (await capA.rawRequest("GET", capRoute("A"))).body as CaptainView;
      expect(viewA.report.allowed).toEqual(["enter"]);
      expect(viewA.boards).toHaveLength(2);
      const aIsHome = ab.homeTeam.id === team.A.id;
      const results = viewA.boards.map((b) => ({ boardPairingId: b.id, result: boardResult(b, aIsHome) }));
      const entered = await capA.rawRequest("POST", `${capRoute("A")}/report`, { action: "enter", results });
      expect(entered.status, JSON.stringify(entered.body)).toBe(200);
      // League WTO port, phase 4: the division took the SVW WTO default, report mode DIRECT
      // (§ 13 (1) e) — the entry counts as reported at once, confirmed by rule.
      expect((entered.body as { status: string }).status).toBe("CONFIRMED");

      // Public, release flag off: the entry is held back — no score, no names, not counted.
      const cardPath = `/api/public/tournaments/${llSlug}/matches/${ab.id}`;
      const divisionPath = `/api/public/tournaments/${llSlug}/division.json`;
      const rowOf = (d: DivisionJson, teamId: string) => d.table!.rows.find((r) => r.teamId === teamId)!;
      let card = await pub<CardJson>(cardPath);
      expect(card.match).toMatchObject({ report: "held", homeScore: null, awayScore: null, decided: false, lineupsPublic: false });
      expect(card.match.boards.every((b) => b.result === null && b.home === null && b.away === null)).toBe(true);
      let table = await pub<DivisionJson>(divisionPath);
      expect(rowOf(table, team.A.id)).toMatchObject({ matchPoints: 0, gamePoints: 0 });
      expect(rowOf(table, team.B.id)).toMatchObject({ matchPoints: 0, gamePoints: 0 });
      expect(rowOf(table, team.C.id)).toMatchObject({ matchPoints: 2, gamePoints: 2 });
      expect(table.table!.notes).toContainEqual(expect.objectContaining({ key: "heldBack" }));

      // Captain B has nothing to confirm (DIRECT), only a dispute; still unapproved, still held.
      const confirmed = await capB.rawRequest("POST", `${capRoute("B")}/report`, { action: "confirm" });
      expect(confirmed.status, JSON.stringify(confirmed.body)).toBe(409);
      expect((confirmed.body as { code: string }).code).toBe("REPORT_COUNTS_AS_REPORTED");
      expect(((await capB.rawRequest("GET", capRoute("B"))).body as { report: { allowed: string[] } }).report.allowed).toEqual(["dispute"]);
      expect((await pub<CardJson>(cardPath)).match.report).toBe("held");

      // The division releases captain results before approval: shown, counted, marked "unconfirmed".
      const release = await driver.rawRequest("PUT", `/api/tournaments/${ll}`, { leagueReleaseResults: true });
      expect(release.status, JSON.stringify(release.body)).toBe(200);
      card = await pub<CardJson>(cardPath);
      expect(card.match).toMatchObject({ report: "unconfirmed", decided: true, lineupsPublic: true });
      expect(aIsHome ? card.match.homeScore : card.match.awayScore).toBe(2);
      expect(card.match.boards.map((b) => [b.home?.name, b.away?.name])).toEqual(
        aIsHome ? [["A-Spieler 1", "B-Spieler 1"], ["A-Spieler 2", "B-Spieler 2"]] : [["B-Spieler 1", "A-Spieler 1"], ["B-Spieler 2", "A-Spieler 2"]],
      );
      expect(rowOf(await pub<DivisionJson>(divisionPath), team.A.id)).toMatchObject({ matchPoints: 2, gamePoints: 2 });

      // The director approves: no longer marked.
      const approved = await driver.rawRequest("POST", `/api/tournaments/${ll}/team-matches/${ab.id}/report`, { action: "approve" });
      expect(approved.status, JSON.stringify(approved.body)).toBe(200);
      card = await pub<CardJson>(cardPath);
      expect(card.match).toMatchObject({ report: null, decided: true });
      expect(card.match.facts.at).toBe(DAYS[0]);
      table = await pub<DivisionJson>(divisionPath);
      expect(table.table!.afterRound).toBe(1);
      expect(rowOf(table, team.A.id)).toMatchObject({ rank: 1, matchPoints: 2, gamePoints: 2 });
      expect(rowOf(table, team.B.id)).toMatchObject({ matchPoints: 0 });
      expect(table.table!.notes).not.toContainEqual(expect.objectContaining({ key: "heldBack" }));

      // The team page and the calendar feed of team A.
      const teamPage = await pub<{
        team: { id: string; clubId: string | null };
        place: { rank: number; matchPoints: number } | null;
        fixtures: { teamPairingId: string }[];
        squad: { name: string; stats: { games: number; points: number } | null }[];
      }>(`/api/public/tournaments/${llSlug}/teams/${team.A.id}`);
      expect(teamPage.team).toMatchObject({ id: team.A.id, clubId: team.A.clubId });
      expect(teamPage.place).toMatchObject({ rank: 1, matchPoints: 2 });
      expect(teamPage.fixtures).toHaveLength(3);
      expect(teamPage.squad.map((s) => [s.name, s.stats?.games, s.stats?.points]).sort()).toEqual([
        ["A-Spieler 1", 1, 1],
        ["A-Spieler 2", 1, 1],
      ]);
      const icalA = await anon.get(`/api/public/tournaments/${llSlug}/teams/${team.A.id}/ical`);
      expect(icalA.status()).toBe(200);
      expect(icalA.headers()["content-type"]).toContain("text/calendar");
      const icalText = await icalA.text();
      expect(icalText.match(/BEGIN:VEVENT/g)).toHaveLength(3);
      expect(icalText).toContain(`UID:match-${ab.id}@openpairing2`);

      // ── Round 2: one match postponed by the director, the other played ──
      const round2 = await matchesOf(2);
      const [postponed, played2] = round2;
      // Past round 3's match day: SVW WTO § 14 (6) S. 1 asks first (league WTO port, phase 7); the director accepts.
      const asked = await driver.rawRequest("PATCH", `/api/tournaments/${ll}/team-matches/${postponed.id}`, { scheduledAt: POSTPONED_TO, postpone: true });
      expect(asked.status, JSON.stringify(asked.body)).toBe(409);
      expect((asked.body as { code: string }).code).toBe("POSTPONEMENT_PAST_NEXT_ROUND");
      const move = await driver.rawRequest("PATCH", `/api/tournaments/${ll}/team-matches/${postponed.id}`, {
        scheduledAt: POSTPONED_TO,
        postpone: true,
        acknowledge: ["POSTPONEMENT_PAST_NEXT_ROUND"],
      });
      expect(move.status, JSON.stringify(move.body)).toBe(200);
      await directorLineups(played2);
      await directorResults(2, played2.id);
      // ── Round 3 while the postponed match is open ──
      for (const m of await matchesOf(3)) {
        await directorLineups(m);
        await directorResults(3, m.id);
      }
      expect((await driver.getRound(ll, 2)).status).not.toBe("COMPLETED");
      expect((await driver.getRound(ll, 3)).status).toBe("COMPLETED");
      const postponedCard = await pub<CardJson>(`/api/public/tournaments/${llSlug}/matches/${postponed.id}`);
      expect(postponedCard.match.facts).toMatchObject({ at: POSTPONED_TO, postponed: true, postponedFrom: DAYS[1] });
      expect(postponedCard.match.decided).toBe(false);
      // The table counts every decided match: 2 + 1 + 2 of 6 matches = 5 wins.
      table = await pub<DivisionJson>(divisionPath);
      expect(table.table!.rows.reduce((s, r) => s + r.matchPoints, 0)).toBe(10);
      // The postponed match's feed carries the new date.
      const icalPost = await (await anon.get(`/api/public/tournaments/${llSlug}/teams/${postponed.homeTeam.id}/ical`)).text();
      expect(icalPost).toContain(`UID:match-${postponed.id}@openpairing2`);
      expect(icalPost).toContain("DTSTART:20270124T130000Z");

      // The postponed match is played: the Landesliga is finished.
      await directorLineups(postponed);
      await directorResults(2, postponed.id);
      table = await pub<DivisionJson>(divisionPath);
      expect(table.table!.afterRound).toBe(3);
      expect(table.table!.rows.map((r) => [r.teamId, r.matchPoints])).toEqual([
        [team.A.id, 6],
        [team.C.id, 4],
        [team.D.id, 2],
        [team.B.id, 0],
      ]);
      expect(table.table!.rows[0].zone?.zone).toBe("PROMOTION");

      // ── The Oberliga: played out (team 1 wins every match, team 4 last) ──
      const olOrder = (teamId: string) => ol.teams.findIndex((t) => t.id === teamId);
      await driver.generateRound(ol.id);
      for (let n = 1; n <= 3; n++) {
        const round = (await driver.getRound(ol.id, n)).teamPairings as unknown as Match[];
        await driver.submitBoardResults(
          ol.id,
          n,
          round.flatMap((m) => m.boardPairings.map((b) => ({ boardPairingId: b.id, result: boardResult(b, olOrder(m.homeTeam.id) < olOrder(m.awayTeam!.id)) }))),
        );
      }
      for (const id of [ol.id, ll]) {
        if ((await driver.getTournament(id)).status !== "COMPLETED") {
          const res = await driver.rawRequest("PUT", `/api/tournaments/${id}`, { action: "setStatus", status: "COMPLETED" });
          expect(res.status, JSON.stringify(res.body)).toBe(200);
        }
      }

      // ── The rollover ──
      const rollover = (body: Record<string, unknown>) =>
        driver.rawRequest("POST", `/api/league/seasons/${season.id}/rollover`, { name: `Liga 2027/28 ${uid}`, ...body });
      const preview = await rollover({ preview: true });
      expect(preview.status, JSON.stringify(preview.body)).toBe(200);
      const plan = (preview.body as { plan: { refusals: unknown[]; divisions: { sourceId: string; teams: { id: string; movement: string }[] }[] } }).plan;
      expect(plan.refusals).toEqual([]);
      const movements = plan.divisions.flatMap((d) => d.teams).filter((t) => t.movement !== "STAYS");
      expect(movements.map((t) => [t.id, t.movement]).sort()).toEqual(
        [
          [team.A.id, "PROMOTED"],
          [ol.teams[3].id, "RELEGATED"],
        ].sort(),
      );
      const created = await rollover({ seasonLabel: "2027/28" });
      expect(created.status, JSON.stringify(created.body)).toBe(201);
      const next = (await driver.rawRequest("GET", `/api/events/${(created.body as { eventId: string }).eventId}`)).body as {
        kind: string;
        seasonLabel: string;
        previousSeasonId: string;
        tournaments: { id: string; name: string; status: string; parentDivisionId: string | null }[];
      };
      expect(next).toMatchObject({ kind: "LEAGUE_SEASON", seasonLabel: "2027/28", previousSeasonId: season.id });
      const nextOl = next.tournaments.find((t) => t.name === "Oberliga")!;
      const nextLl = next.tournaments.find((t) => t.name === "Landesliga")!;
      expect(nextLl.parentDivisionId).toBe(nextOl.id);
      expect((await driver.getTeams(nextOl.id)).map((t) => t.name).sort()).toEqual(
        [team.A.name, "Oberliga Team 1", "Oberliga Team 2", "Oberliga Team 3"].sort(),
      );
      expect((await driver.getTeams(nextLl.id)).map((t) => t.name).sort()).toEqual(
        ["Oberliga Team 4", team.B.name, team.C.name, team.D.name].sort(),
      );
    } finally {
      for (const ctx of contexts) await ctx.dispose();
    }
  });
});
