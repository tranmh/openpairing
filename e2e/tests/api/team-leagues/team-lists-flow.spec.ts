import type { APIRequestContext } from "@playwright/test";
import { test, expect } from "../../../fixtures/base";
import { ApiDriver } from "../../../drivers/api-driver";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { createEvent } from "../../../helpers/events";
import { rateLimitCountDirect, setLeagueInviteTokenDirect } from "../../../helpers/db-admin";
import { uniqueId } from "../../../helpers/unique-id";
import { resetRateLimitsByPrefix } from "../../../helpers/player-journey";

/**
 * League WTO port, phases 2–3 (docs/plans/league-wto-port.md; the rule text
 * docs/plans/league-wto-rules.md): the team lists of SVW WTO § 12 and the
 * changes during the season, through the API, with the division defaults of
 * the SVW preset (a team tournament created in a league season):
 * - a team's list: 16 places (the 17th is SQUAD_LIST_TOO_LONG), one person a
 *   regular of one team only (SQUAD_TOO_MANY_TEAMS), a reserve only in a
 *   higher team (SQUAD_RESERVE_NOT_HIGHER);
 * - a captain confirms the team's participation;
 * - a lineup plays from the team's list only (LINEUP_NOT_ON_TEAM_LIST);
 * - festgespielt: a reserve nominated three times in the higher team no longer
 *   plays in the lower team, where he is a regular (LINEUP_LOCK_IN);
 * - from round 1 a new entry is a late entry: PENDING, the director's
 *   approval mails the division's officials;
 * - once the third-last round is played the window is closed (SQUAD_WINDOW_CLOSED).
 */

const BASE_URL = process.env.BASE_URL || "http://localhost:3000";

interface BlockBody {
  code?: string;
  block?: { code: string; overridable: boolean };
}
interface Match {
  id: string;
  homeTeam: { id: string };
  awayTeam: { id: string } | null;
}

test.describe("team leagues: the WTO's team lists and the changes during the season", () => {
  test("list rules → participation → lineups from the list → festgespielt → late entry → window closed", async ({ driver, playwright }) => {
    const contexts: APIRequestContext[] = [];
    await resetRateLimitsByPrefix("league-invite-accept:");
    try {
      const season = await createEvent(driver, { fields: { kind: "LEAGUE_SEASON", seasonLabel: "2026/27" } });
      const squads = `/api/league/seasons/${season.id}/squads`;
      // Landesliga (level 1): four first teams, two boards, three rounds.
      const ll = await driver.createTournament({
        ...new TournamentBuilder().rrTeam(2).withRounds(3).build(),
        name: `Landesliga ${uniqueId()}`,
        eventId: season.id,
        pairingsAccordingTo: "MATCH_POINTS_2_1_0",
        leagueLineups: true,
        leagueLevel: 1,
      });
      // Kreisliga (level 2): the clubs' second teams.
      const kl = await driver.createTournament({
        ...new TournamentBuilder().rrTeam(2).withRounds(3).build(),
        name: `Kreisliga ${uniqueId()}`,
        eventId: season.id,
        pairingsAccordingTo: "MATCH_POINTS_2_1_0",
        leagueLineups: true,
        leagueLevel: 2,
      });
      const club: Record<string, string> = {};
      const team: Record<string, string> = {};
      for (const k of ["A", "B", "C", "D"]) {
        const res = await driver.rawRequest("POST", "/api/league/clubs", { name: `Club ${k} ${uniqueId()}` });
        expect(res.status, JSON.stringify(res.body)).toBe(201);
        club[k] = (res.body as { id: string }).id;
        team[`${k}1`] = (await driver.createTeam(ll.id, { name: `Club ${k} ${uniqueId()}` })).id;
        expect((await driver.rawRequest("PUT", `/api/tournaments/${ll.id}/teams/${team[`${k}1`]}/club`, { leagueClubId: club[k], clubTeamNumber: 1 })).status).toBe(200);
      }
      for (const k of ["A", "B", "C", "D"]) {
        team[`${k}2`] = (await driver.createTeam(kl.id, { name: `Club ${k} II ${uniqueId()}` })).id;
        expect((await driver.rawRequest("PUT", `/api/tournaments/${kl.id}/teams/${team[`${k}2`]}/club`, { leagueClubId: club[k], clubTeamNumber: 2 })).status).toBe(200);
      }
      const add = (k: string, name: string, extra: object = {}) => driver.rawRequest("POST", squads, { leagueClubId: club[k], name, approve: true, ...extra });
      const added = async (k: string, name: string, extra: object = {}) => {
        const res = await add(k, name, extra);
        expect(res.status, JSON.stringify(res.body)).toBe(201);
        return (res.body as { id: string }).id;
      };

      // ── Team lists (§ 12 (1), (3)) ──
      // Club A: 15 regulars of the first team, one regular of the second team who is also the first team's reserve.
      const a: string[] = [];
      for (let i = 1; i <= 15; i++) a.push(await added("A", `A-Spieler ${i}`, { teamNumber: 1, ratingNational: 2200 - i * 10 }));
      const reserve = await added("A", "A-Reserve", { teamNumber: 2, reserveTeamNumber: 1, ratingNational: 1900 });
      const aTwo = await added("A", "A-Zweite", { teamNumber: 2, ratingNational: 1800 });
      // An entry on no team's list.
      const aFree = await added("A", "A-Ohne Mannschaft", { ratingNational: 1700 });
      // The 17th place of the first team's list.
      const long = await add("A", "A-Spieler 17", { teamNumber: 1 });
      expect(long.status).toBe(409);
      expect((long.body as BlockBody).code).toBe("SQUAD_LIST_TOO_LONG");
      const regulars: Record<string, string[]> = { A: a.slice(0, 2) };
      for (const k of ["B", "C", "D"]) {
        regulars[k] = [];
        for (let i = 1; i <= 2; i++) {
          regulars[k].push(await added(k, `${k}-Spieler ${i}`, { teamNumber: 1, ratingNational: 2000 - i * 10, ...(k === "B" && i === 1 ? { fideId: "4711001" } : {}) }));
        }
      }
      // One person a regular of a second team (another club's): refused.
      const twice = await add("A", "B-Spieler 1", { teamNumber: 2, fideId: "4711001" });
      expect(twice.status).toBe(409);
      expect((twice.body as BlockBody).code).toBe("SQUAD_TOO_MANY_TEAMS");
      // A reserve in a lower team: refused.
      const lower = await add("B", "B-Spieler 3", { teamNumber: 1, reserveTeamNumber: 2 });
      expect(lower.status).toBe(409);
      expect((lower.body as BlockBody).code).toBe("SQUAD_RESERVE_NOT_HIGHER");

      // ── Participation by the team's captain (§ 12 (1) Satz 2: the list has its regulars) ──
      const email = `cap-c-${uniqueId()}@example.org`.toLowerCase();
      expect((await driver.rawRequest("POST", `/api/league/teams/${team.C1}/officials`, { email, role: "CAPTAIN" })).status).toBe(201);
      const token = `e2e-token-c-${uniqueId()}`;
      await setLeagueInviteTokenDirect(email, token);
      const ctx = await playwright.request.newContext({ baseURL: BASE_URL, extraHTTPHeaders: { Accept: "application/json" } });
      contexts.push(ctx);
      const captain = new ApiDriver(ctx, BASE_URL);
      const accept = await captain.rawRequest("POST", "/api/league/invites/accept", { token, account: { name: "Captain C", email, password: "Test123!captain" } });
      expect(accept.status, JSON.stringify(accept.body)).toBe(200);
      await captain.login(email, "Test123!captain");
      const confirmed = await captain.rawRequest("PUT", `/api/league/teams/${team.C1}/participation`, { confirmed: true });
      expect(confirmed.status, JSON.stringify(confirmed.body)).toBe(200);
      expect((confirmed.body as { participationConfirmedAt: string | null }).participationConfirmedAt).not.toBeNull();

      // ── The schedules (no participation required to generate) ──
      for (const t of [ll.id, kl.id]) {
        const generated = await driver.rawRequest("POST", `/api/tournaments/${t}/rounds`);
        expect(generated.status, JSON.stringify(generated.body)).toBeLessThan(300);
      }
      const matchOf = async (t: string, roundNumber: number, teamId: string) => {
        const round = await driver.getRound(t, roundNumber);
        const m = (round.teamPairings as Match[]).find((tp) => tp.homeTeam.id === teamId || tp.awayTeam?.id === teamId)!;
        expect(m).toBeDefined();
        const home = m.homeTeam.id === teamId;
        return { base: `/api/tournaments/${t}/team-matches/${m.id}/lineups`, side: home ? "home" : "away", opponent: (home ? m.awayTeam?.id : m.homeTeam.id) ?? null };
      };
      const clubKeyOf = (teamId: string) => Object.entries(team).find(([, id]) => id === teamId)![0][0];
      /** Submit a lineup; every class-i block other than `stopAt` is accepted. Returns the last answer. */
      const lineup = async (t: string, roundNumber: number, teamId: string, ids: string[], stopAt?: string) => {
        const { base, side } = await matchOf(t, roundNumber, teamId);
        const entries = ids.map((squadEntryId, i) => ({ board: i + 1, squadEntryId }));
        const acknowledge: string[] = [];
        for (let attempt = 0; attempt < 5; attempt++) {
          const res = await driver.rawRequest("PUT", `${base}/${side}`, { entries, acknowledge });
          const body = res.body as BlockBody;
          if (res.status !== 409 || !body.block?.overridable || body.code === stopAt) return res;
          acknowledge.push(body.block.code);
        }
        throw new Error("lineup: too many blocks");
      };

      // ── A lineup plays from the team's list only (§ 12 (1)) ──
      const notOnList = await lineup(ll.id, 1, team.A1, [a[0], aFree], "LINEUP_NOT_ON_TEAM_LIST");
      expect(notOnList.status).toBe(409);
      expect((notOnList.body as BlockBody).code).toBe("LINEUP_NOT_ON_TEAM_LIST");

      // ── Festgespielt (§ 12 (3) Satz 3): the reserve seated in the first team (both lineups in: the boards) ──
      const seatInFirstTeam = async (roundNumber: number) => {
        expect((await lineup(ll.id, roundNumber, team.A1, [a[0], reserve])).status).toBe(200);
        const { opponent } = await matchOf(ll.id, roundNumber, team.A1);
        const built = await lineup(ll.id, roundNumber, opponent!, regulars[clubKeyOf(opponent!)]);
        expect(built.status, JSON.stringify(built.body)).toBe(200);
        expect((built.body as { boardsBuilt: boolean }).boardsBuilt).toBe(true);
      };
      for (const roundNumber of [1, 2]) await seatInFirstTeam(roundNumber);
      // Two nominations: still a regular of the second team.
      expect((await lineup(kl.id, 1, team.A2, [reserve, aTwo], "LINEUP_LOCK_IN")).status).toBe(200);
      await seatInFirstTeam(3);
      // The third nomination: festgespielt in the first team.
      const locked = await lineup(kl.id, 1, team.A2, [reserve, aTwo], "LINEUP_LOCK_IN");
      expect(locked.status).toBe(409);
      expect((locked.body as BlockBody).code).toBe("LINEUP_LOCK_IN");

      // ── A late entry (§ 12 (2)): from round 1, PENDING until the director decides; the approval is mailed ──
      const late = await driver.rawRequest("POST", squads, { leagueClubId: club.C, name: "C-Nachmeldung", teamNumber: 1 });
      expect(late.status, JSON.stringify(late.body)).toBe(201);
      const lateId = (late.body as { id: string }).id;
      const listed = (await driver.rawRequest("GET", `${squads}?clubId=${club.C}`)).body as { entries: { id: string; status: string; lateEntry: boolean }[] };
      expect(listed.entries.find((e) => e.id === lateId)).toMatchObject({ status: "PENDING", lateEntry: true });
      const approved = await driver.rawRequest("PATCH", `${squads}/${lateId}`, { status: "APPROVED" });
      expect(approved.status, JSON.stringify(approved.body)).toBe(200);
      // The division's officials (captain C) were mailed once.
      expect(await rateLimitCountDirect(`league-late-entry:${lateId}`)).toBe(1);

      // ── The window closes once the third-last round is played (§ 12 (2): until the third-last round) ──
      const forceComplete = async (acknowledge: string[] = []): Promise<void> => {
        const res = await driver.rawRequest("PATCH", `/api/tournaments/${ll.id}/rounds/1`, { action: "forceComplete", acknowledge });
        const body = res.body as BlockBody;
        if (res.status === 409 && body.block?.overridable) return forceComplete([...acknowledge, body.block.code]);
        expect(res.status, JSON.stringify(res.body)).toBe(200);
      };
      await forceComplete();
      const closed = await driver.rawRequest("POST", squads, { leagueClubId: club.D, name: "D-Zu spät", teamNumber: 1, approve: true });
      expect(closed.status).toBe(409);
      expect((closed.body as BlockBody).block).toMatchObject({ code: "SQUAD_WINDOW_CLOSED", overridable: true });
    } finally {
      for (const c of contexts) await c.dispose();
    }
  });
});
