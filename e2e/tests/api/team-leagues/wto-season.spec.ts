import type { APIRequestContext } from "@playwright/test";
import { test, expect } from "../../../fixtures/base";
import { ApiDriver } from "../../../drivers/api-driver";
import type { TournamentDriver } from "../../../drivers/tournament-driver";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { createEvent } from "../../../helpers/events";
import { promoteToAdmin, setLeagueInviteTokenDirect } from "../../../helpers/db-admin";
import { uniqueId } from "../../../helpers/unique-id";
import { resetRateLimitsByPrefix } from "../../../helpers/player-journey";

/**
 * League WTO port, phase 8 (docs/plans/league-wto-port.md; rule text
 * docs/plans/league-wto-rules.md): one season of two divisions on the SVW WTO
 * defaults, walked through the API from the squad lists to the next season.
 *
 * Landesliga (level 1): Club A I, B I, C I, D I. Kreisliga (level 2, the
 * Landesliga above it): E I, F I, G I, Club A II. Both team round robins,
 * two boards, league mode (lineups), created in the LEAGUE_SEASON event so
 * the SVW preset applies by itself (report mode DIRECT, entry side HOME,
 * WARN, strike threshold 50 %).
 *
 * Steps: the WTO defaults in place → team lists (§ 12 (1), (3)) → captains
 * and a club admin through invitations, participation confirmed by a captain
 * → the schedules → a late entry by the club admin (PENDING, the director
 * approves; § 12 (2)) → festgespielt at the third nomination (§ 12 (3) S. 3)
 * → a captain's WARN lineup with a class-i finding and the home captain's
 * DIRECT report (CONFIRMED by rule; § 13, § 15) → withdrawal at/above 50 %
 * (the rest lost by forfeit) in the Landesliga and below 50 % (struck) in the
 * Kreisliga (§ 8 (2)) → a postponement of the last round refused (§ 14 (6))
 * → the season finished → the next season with a declined promotion and the
 * withdrawn teams (preview, then create; squads carried as PENDING; § 11).
 */

const BASE_URL = process.env.BASE_URL || "http://localhost:3000";

interface BlockBody {
  code?: string;
  block?: { code: string; overridable: boolean };
}
interface Board {
  id: string;
  result: string;
  whiteIsHome?: boolean | null;
}
interface Match {
  id: string;
  homeTeam: { id: string };
  awayTeam: { id: string } | null;
  homeScore?: number | null;
  awayScore?: number | null;
  boardPairings: Board[];
}
interface Plan {
  refusals: { code: string }[];
  notices: { code: string }[];
  divisions: { sourceId: string; teams: { id: string; movement: string }[] }[];
  leaving: { id: string; movement: string }[];
}

test.describe.serial("team leagues: one season under the SVW WTO (league WTO port, phase 8)", () => {
  test("team lists → late entry → festgespielt → WARN lineup + DIRECT report → withdrawals → postponement → next season", async ({ driver, playwright, arbiterFactory }) => {
    test.setTimeout(300_000);
    const contexts: APIRequestContext[] = [];
    const freshDriver = async () => {
      const ctx = await playwright.request.newContext({ baseURL: BASE_URL, extraHTTPHeaders: { Accept: "application/json" } });
      contexts.push(ctx);
      return new ApiDriver(ctx, BASE_URL);
    };
    /** Accept an invitation to `email` with a new account and sign it in. */
    const acceptInvite = async (email: string, name: string) => {
      const token = `e2e-token-${uniqueId()}`;
      await setLeagueInviteTokenDirect(email, token);
      const d = await freshDriver();
      const accepted = await d.rawRequest("POST", "/api/league/invites/accept", { token, account: { name, email, password: "Test123!official" } });
      expect(accepted.status, JSON.stringify(accepted.body)).toBe(200);
      await d.login(email, "Test123!official");
      return d;
    };
    const mail = (who: string) => `${who}-${uniqueId()}@example.org`.toLowerCase();
    await resetRateLimitsByPrefix("league-invite-accept:");

    try {
      // ── Setup ──
      const season = await createEvent(driver, { fields: { kind: "LEAGUE_SEASON", seasonLabel: "2026/27" } });
      const squads = `/api/league/seasons/${season.id}/squads`;
      const division = (name: string, fields: Record<string, unknown>) =>
        driver.createTournament({
          ...new TournamentBuilder().rrTeam(2).withRounds(3).build(),
          name: `${name} ${uniqueId()}`,
          eventId: season.id,
          pairingsAccordingTo: "MATCH_POINTS_2_1_0",
          leagueLineups: true,
          ...fields,
        });
      const ll = await division("Landesliga", { leagueLevel: 1, promotionSlots: 0, relegationSlots: 1 });
      const kl = await division("Kreisliga", { leagueLevel: 2, promotionSlots: 1, relegationSlots: 0 });
      expect((await driver.rawRequest("PUT", `/api/tournaments/${kl.id}`, { parentDivisionId: ll.id })).status).toBe(200);

      const club: Record<string, string> = {};
      const team: Record<string, string> = {};
      const link = async (t: string, key: string, clubKey: string, number: number, extra: object = {}) => {
        const res = await driver.rawRequest("PUT", `/api/tournaments/${t}/teams/${team[key]}/club`, { leagueClubId: club[clubKey], clubTeamNumber: number, ...extra });
        expect(res.status, JSON.stringify(res.body)).toBe(200);
      };

      await test.step("the WTO defaults are in place (SVW preset of a division in a league season)", async () => {
        for (const t of [ll.id, kl.id]) {
          const row = (await driver.rawRequest("GET", `/api/tournaments/${t}`)).body as Record<string, unknown>;
          expect(row).toMatchObject({ leagueReportMode: "DIRECT", leagueReportEntrySide: "HOME", leagueStrikeWithdrawnPercent: 50 });
        }
        for (const k of ["A", "B", "C", "D", "E", "F", "G"]) {
          const res = await driver.rawRequest("POST", "/api/league/clubs", { name: `Club ${k} ${uniqueId()}` });
          expect(res.status, JSON.stringify(res.body)).toBe(201);
          club[k] = (res.body as { id: string }).id;
        }
        // Team order = Berger positions: Landesliga A I, B I, C I, D I; Kreisliga E I, F I, G I, A II.
        for (const k of ["A", "B", "C", "D"]) {
          team[`${k}1`] = (await driver.createTeam(ll.id, { name: `Club ${k} ${uniqueId()}` })).id;
          await link(ll.id, `${k}1`, k, 1);
        }
        for (const key of ["E1", "F1", "G1", "A2"]) {
          team[key] = (await driver.createTeam(kl.id, { name: `Club ${key} ${uniqueId()}` })).id;
          await link(kl.id, key, key[0], Number(key[1]));
        }
      });

      const add = (k: string, name: string, extra: object = {}) => driver.rawRequest("POST", squads, { leagueClubId: club[k], name, approve: true, ...extra });
      const added = async (k: string, name: string, extra: object = {}) => {
        const res = await add(k, name, extra);
        expect(res.status, JSON.stringify(res.body)).toBe(201);
        return (res.body as { id: string }).id;
      };
      const regulars: Record<string, string[]> = {};
      const a: string[] = [];
      let reserve = "";

      await test.step("team lists: 17th place, regular of two teams, reserve in a lower team are refused", async () => {
        // A reserve in a lower team (A I regular, A II reserve): refused.
        const lower = await add("A", "A-Abwärts", { teamNumber: 1, reserveTeamNumber: 2 });
        expect(lower.status, JSON.stringify(lower.body)).toBe(409);
        expect((lower.body as BlockBody).code).toBe("SQUAD_RESERVE_NOT_HIGHER");
        // Club A: 15 regulars of the first team and A II's regular who is A I's reserve = 16 on A I's list.
        for (let i = 1; i <= 15; i++) a.push(await added("A", `A-Spieler ${i}`, { teamNumber: 1, ratingNational: 2200 - i * 10 }));
        reserve = await added("A", "A-Reserve", { teamNumber: 2, reserveTeamNumber: 1, ratingNational: 1900 });
        regulars.A2 = [await added("A", "A-Zweite 1", { teamNumber: 2, ratingNational: 1800 }), await added("A", "A-Zweite 2", { teamNumber: 2, ratingNational: 1790 })];
        regulars.A1 = a.slice(0, 2);
        const long = await add("A", "A-Spieler 17", { teamNumber: 1 });
        expect(long.status, JSON.stringify(long.body)).toBe(409);
        expect((long.body as BlockBody).code).toBe("SQUAD_LIST_TOO_LONG");
        for (const key of ["B1", "C1", "D1", "E1", "F1", "G1"]) {
          const k = key[0];
          regulars[key] = [];
          for (let i = 1; i <= 2; i++) {
            regulars[key].push(await added(k, `${k}-Spieler ${i}`, { teamNumber: 1, ratingNational: 2000 - i * 10, ...(key === "B1" && i === 1 ? { fideId: "4711801" } : {}) }));
          }
        }
        // One person a regular of a second team (B I's player on A II's list): refused.
        const twice = await add("A", "B-Spieler 1", { teamNumber: 2, fideId: "4711801" });
        expect(twice.status, JSON.stringify(twice.body)).toBe(409);
        expect((twice.body as BlockBody).code).toBe("SQUAD_TOO_MANY_TEAMS");
      });

      const captains: Record<string, ApiDriver> = {};
      let clubAdmin: ApiDriver | null = null;

      await test.step("captains and a club admin through invitations; a captain confirms the participation", async () => {
        for (const key of ["F1", "G1"]) {
          const email = mail(`cap-${key.toLowerCase()}`);
          expect((await driver.rawRequest("POST", `/api/league/teams/${team[key]}/officials`, { email, role: "CAPTAIN" })).status).toBe(201);
          captains[key] = await acceptInvite(email, `Captain ${key}`);
        }
        const confirmed = await captains.F1.rawRequest("PUT", `/api/league/teams/${team.F1}/participation`, { confirmed: true });
        expect(confirmed.status, JSON.stringify(confirmed.body)).toBe(200);
        expect((confirmed.body as { participationConfirmedAt: string | null }).participationConfirmedAt).not.toBeNull();
        // Another team's participation is not the captain's.
        expect((await captains.F1.rawRequest("PUT", `/api/league/teams/${team.G1}/participation`, { confirmed: true })).status).toBe(403);

        // Club B's admin: appointed by the admin tier (the creator appoints none), B I delegated by the director.
        const admin = await arbiterFactory();
        await promoteToAdmin(admin.email);
        await admin.driver.login(admin.email, "Test123!");
        const email = mail("club-admin-b");
        const invited = await admin.driver.rawRequest("POST", `/api/league/clubs/${club.B}/officials`, { email, role: "CLUB_ADMIN" });
        expect(invited.status, JSON.stringify(invited.body)).toBe(201);
        clubAdmin = await acceptInvite(email, "Club Admin B");
        await link(ll.id, "B1", "B", 1, { clubAdminsDelegated: true });
      });

      await test.step("the schedules of both divisions", async () => {
        for (const t of [ll.id, kl.id]) {
          const generated = await driver.rawRequest("POST", `/api/tournaments/${t}/rounds`);
          expect(generated.status, JSON.stringify(generated.body)).toBeLessThan(300);
        }
      });

      await test.step("late entry after round 1 by the club admin stays PENDING; the director approves", async () => {
        const late = await clubAdmin!.rawRequest("POST", squads, { leagueClubId: club.B, name: "B-Nachmeldung", teamNumber: 1, approve: true });
        expect(late.status, JSON.stringify(late.body)).toBe(201);
        const lateId = (late.body as { id: string }).id;
        const entryOf = async (d: TournamentDriver) =>
          ((await d.rawRequest("GET", `${squads}?clubId=${club.B}`)).body as { entries: { id: string; status: string; lateEntry: boolean }[] }).entries.find((e) => e.id === lateId);
        expect(await entryOf(clubAdmin!)).toMatchObject({ status: "PENDING", lateEntry: true });
        // The club admin does not approve.
        expect((await clubAdmin!.rawRequest("PATCH", `${squads}/${lateId}`, { status: "APPROVED" })).status).toBeGreaterThanOrEqual(400);
        const approved = await driver.rawRequest("PATCH", `${squads}/${lateId}`, { status: "APPROVED" });
        expect(approved.status, JSON.stringify(approved.body)).toBe(200);
        expect(await entryOf(driver)).toMatchObject({ status: "APPROVED", lateEntry: true });
      });

      // ── Helpers over the schedule ──
      const matchesOf = async (t: string, roundNumber: number) => ((await driver.getRound(t, roundNumber)).teamPairings ?? []) as unknown as Match[];
      const matchOf = async (t: string, roundNumber: number, teamId: string) => {
        const m = (await matchesOf(t, roundNumber)).find((tp) => tp.homeTeam.id === teamId || tp.awayTeam?.id === teamId);
        expect(m, `round ${roundNumber}: a match of ${teamId}`).toBeDefined();
        return m!;
      };
      /** The director's lineup; every class-i block other than `stopAt` is accepted. Returns the last answer. */
      const lineup = async (t: string, m: Match, teamId: string, ids: string[], stopAt?: string) => {
        const side = m.homeTeam.id === teamId ? "home" : "away";
        const entries = ids.map((squadEntryId, i) => ({ board: i + 1, squadEntryId }));
        const acknowledge: string[] = [];
        for (let attempt = 0; attempt < 6; attempt++) {
          const res = await driver.rawRequest("PUT", `/api/tournaments/${t}/team-matches/${m.id}/lineups/${side}`, { entries, acknowledge });
          const body = res.body as BlockBody;
          if (res.status !== 409 || !body.block?.overridable || body.code === stopAt) return res;
          acknowledge.push(body.block.code);
        }
        throw new Error("lineup: too many blocks");
      };
      const lineupOk = async (t: string, m: Match, teamId: string, ids: string[]) => {
        const res = await lineup(t, m, teamId, ids);
        expect(res.status, JSON.stringify(res.body)).toBe(200);
      };
      /** Both lineups of a match from the teams' regulars (A I: `aOne`). */
      const lineups = async (t: string, m: Match, keyOf: (id: string) => string, aOne?: string[]) => {
        for (const id of [m.homeTeam.id, m.awayTeam!.id]) {
          const key = keyOf(id);
          await lineupOk(t, m, id, key === "A1" && aOne ? aOne : regulars[key]);
        }
      };
      const keyOfTeam = (id: string) => Object.entries(team).find(([, v]) => v === id)![0];
      /** The team placed earlier in `order` wins every board. */
      const playMatch = async (t: string, roundNumber: number, matchId: string, order: string[]) => {
        const m = (await matchesOf(t, roundNumber)).find((x) => x.id === matchId)!;
        expect(m.boardPairings, "boards built from both lineups").toHaveLength(2);
        const homeWins = order.indexOf(m.homeTeam.id) < order.indexOf(m.awayTeam!.id);
        const boardResults = m.boardPairings.map((b) => ({ boardPairingId: b.id, result: (b.whiteIsHome !== false) === homeWins ? "WHITE_WIN" : "BLACK_WIN" }));
        const res = await driver.rawRequest("PATCH", `/api/tournaments/${t}/rounds/${roundNumber}`, { boardResults });
        expect(res.status, JSON.stringify(res.body)).toBe(200);
      };
      const llOrder = ["A1", "B1", "C1", "D1"].map((k) => team[k]);
      const klOrder = ["E1", "F1", "A2", "G1"].map((k) => team[k]);

      await test.step("festgespielt: the reserve nominated a third time in A I is no longer eligible in A II", async () => {
        const klRound1 = await matchOf(kl.id, 1, team.A2);
        for (const roundNumber of [1, 2, 3]) {
          for (const m of await matchesOf(ll.id, roundNumber)) await lineups(ll.id, m, keyOfTeam, [a[0], reserve]);
          if (roundNumber === 2) {
            // Two nominations: still a regular of A II.
            const two = await lineup(kl.id, klRound1, team.A2, [reserve, regulars.A2[0]], "LINEUP_LOCK_IN");
            expect(two.status, JSON.stringify(two.body)).toBe(200);
          }
        }
        const locked = await lineup(kl.id, klRound1, team.A2, [reserve, regulars.A2[0]], "LINEUP_LOCK_IN");
        expect(locked.status, JSON.stringify(locked.body)).toBe(409);
        expect((locked.body as BlockBody).block).toMatchObject({ code: "LINEUP_LOCK_IN", overridable: true });
        // A II plays from its regulars.
        await lineupOk(kl.id, klRound1, team.A2, regulars.A2);
        await lineupOk(kl.id, klRound1, team.E1, regulars.E1);
        await playMatch(kl.id, 1, klRound1.id, klOrder);
      });

      await test.step("WARN lineup by a captain (class i accepted with a finding) and the home captain's DIRECT report", async () => {
        const m = await matchOf(kl.id, 1, team.F1);
        expect([m.homeTeam.id, m.awayTeam?.id].sort(), "F I and G I meet in round 1").toEqual([team.F1, team.G1].sort());
        const homeKey = keyOfTeam(m.homeTeam.id);
        const awayKey = keyOfTeam(m.awayTeam!.id);
        const route = (key: string) => `/api/league/teams/${team[key]}/matches/${m.id}`;
        // The home captain fields the list in reverse order: a class-i violation, accepted under WARN.
        const warn = await captains[homeKey].rawRequest("PUT", `${route(homeKey)}/lineup`, {
          entries: [...regulars[homeKey]].reverse().map((squadEntryId, i) => ({ board: i + 1, squadEntryId })),
        });
        expect(warn.status, JSON.stringify(warn.body)).toBe(200);
        expect(warn.body).toMatchObject({ openBlocks: [], findings: expect.arrayContaining([expect.objectContaining({ rule: "boardOrder" })]) });
        const away = await captains[awayKey].rawRequest("PUT", `${route(awayKey)}/lineup`, {
          entries: regulars[awayKey].map((squadEntryId, i) => ({ board: i + 1, squadEntryId })),
        });
        expect(away.status, JSON.stringify(away.body)).toBe(200);
        // Boards built from both lineups.
        const view = (await captains[homeKey].rawRequest("GET", route(homeKey))).body as { boards: Board[]; report: { allowed: string[] } };
        expect(view.boards).toHaveLength(2);
        expect(view.report.allowed).toContain("enter");
        // The away captain may not enter (entry side HOME).
        expect((await captains[awayKey].rawRequest("GET", route(awayKey))).body).toMatchObject({ report: { allowed: [] } });
        // DIRECT: the home captain's complete entry is CONFIRMED by rule.
        const entered = await captains[homeKey].rawRequest("POST", `${route(homeKey)}/report`, {
          action: "enter",
          results: view.boards.map((b) => ({ boardPairingId: b.id, result: "DRAW" })),
        });
        expect(entered.status, JSON.stringify(entered.body)).toBe(200);
        expect((entered.body as { status: string }).status).toBe("CONFIRMED");
        const other = (await captains[awayKey].rawRequest("GET", route(awayKey))).body as { report: Record<string, unknown> };
        expect(other.report).toMatchObject({ status: "CONFIRMED", confirmedByRule: true, allowed: ["dispute"] });
        // The director sees the finding and the mode.
        const card = (await driver.rawRequest("GET", `/api/tournaments/${kl.id}/team-matches/${m.id}/report`)).body as {
          mode: string;
          findings: Record<"home" | "away", { rule: string }[]>;
        };
        expect(card.mode).toBe("DIRECT");
        expect(card.findings.home).toContainEqual(expect.objectContaining({ rule: "boardOrder" }));
        // Both matches of Kreisliga round 1 are decided: the round is complete.
        expect((await driver.getRound(kl.id, 1)).status).toBe("COMPLETED");
      });

      await test.step("withdrawal at/above 50 %: D I after round 2, the rest lost by forfeit (Landesliga)", async () => {
        for (const roundNumber of [1, 2]) {
          for (const m of await matchesOf(ll.id, roundNumber)) await playMatch(ll.id, roundNumber, m.id, llOrder);
          expect((await driver.getRound(ll.id, roundNumber)).status).toBe("COMPLETED");
        }
        const patch = (body: object) => driver.rawRequest("PATCH", `/api/tournaments/${ll.id}/teams/${team.D1}`, body);
        const asked = await patch({ active: false, withdrawnAfterRound: 2 });
        expect(asked.status, JSON.stringify(asked.body)).toBe(409);
        expect((asked.body as BlockBody).code).toBe("TEAM_WITHDRAWAL_FORFEIT_REST");
        const done = await patch({ active: false, withdrawnAfterRound: 2, acknowledge: ["TEAM_WITHDRAWAL_FORFEIT_REST"] });
        expect(done.status, JSON.stringify(done.body)).toBe(200);
        // D I's round-3 match is written lost by forfeit at every board.
        const written = await matchOf(ll.id, 3, team.D1);
        const dHome = written.homeTeam.id === team.D1;
        expect(written.boardPairings.map((b) => b.result).every((r) => r.endsWith("_FORFEIT"))).toBe(true);
        expect(dHome ? [written.homeScore, written.awayScore] : [written.awayScore, written.homeScore]).toEqual([0, 2]);
        // The other match of round 3 played: the Landesliga is through.
        const rest = (await matchesOf(ll.id, 3)).find((x) => x.id !== written.id)!;
        await playMatch(ll.id, 3, rest.id, llOrder);
        expect((await driver.getRound(ll.id, 3)).status).toBe("COMPLETED");
      });

      await test.step("withdrawal below 50 %: G I after round 1 is struck (Kreisliga)", async () => {
        const patch = (body: object) => driver.rawRequest("PATCH", `/api/tournaments/${kl.id}/teams/${team.G1}`, body);
        const asked = await patch({ active: false, withdrawnAfterRound: 1 });
        expect(asked.status, JSON.stringify(asked.body)).toBe(409);
        expect((asked.body as BlockBody).code).toBe("TEAM_WITHDRAWAL_STRUCK");
        const done = await patch({ active: false, withdrawnAfterRound: 1, acknowledge: ["TEAM_WITHDRAWAL_STRUCK"] });
        expect(done.status, JSON.stringify(done.body)).toBe(200);
        // A struck match takes no lineup.
        const struck = await matchOf(kl.id, 2, team.G1);
        const opponent = struck.homeTeam.id === team.G1 ? struck.awayTeam!.id : struck.homeTeam.id;
        const refused = await lineup(kl.id, struck, opponent, regulars[keyOfTeam(opponent)]);
        expect(refused.status, JSON.stringify(refused.body)).toBe(409);
        expect((refused.body as BlockBody).code).toBe("MATCH_STRUCK");
      });

      await test.step("postponement of a last-round match is refused (POSTPONEMENT_LAST_ROUND)", async () => {
        const m = (await matchesOf(kl.id, 3)).find((x) => x.awayTeam && x.homeTeam.id !== team.G1 && x.awayTeam.id !== team.G1)!;
        const url = `/api/tournaments/${kl.id}/team-matches/${m.id}`;
        // The match's first date is no postponement.
        const dated = await driver.rawRequest("PATCH", url, { scheduledAt: "2027-03-14T13:00:00.000Z" });
        expect(dated.status, JSON.stringify(dated.body)).toBe(200);
        const seen: string[] = [];
        let res = await driver.rawRequest("PATCH", url, { scheduledAt: "2027-03-21T13:00:00.000Z", postpone: true });
        for (let attempt = 0; attempt < 5 && res.status === 409; attempt++) {
          const code = (res.body as BlockBody).code!;
          seen.push(code);
          if (code === "POSTPONEMENT_LAST_ROUND") break;
          res = await driver.rawRequest("PATCH", url, { scheduledAt: "2027-03-21T13:00:00.000Z", postpone: true, acknowledge: seen });
        }
        expect(res.status, JSON.stringify(res.body)).toBe(409);
        expect(res.body as BlockBody).toMatchObject({ code: "POSTPONEMENT_LAST_ROUND", block: { overridable: true } });
      });

      await test.step("the Kreisliga finished; both divisions completed", async () => {
        for (const roundNumber of [2, 3]) {
          for (const m of await matchesOf(kl.id, roundNumber)) {
            if (!m.awayTeam || m.homeTeam.id === team.G1 || m.awayTeam.id === team.G1) continue;
            await lineups(kl.id, m, keyOfTeam);
            await playMatch(kl.id, roundNumber, m.id, klOrder);
          }
          expect((await driver.getRound(kl.id, roundNumber)).status).toBe("COMPLETED");
        }
        for (const t of [ll.id, kl.id]) {
          if ((await driver.getTournament(t)).status !== "COMPLETED") {
            const res = await driver.rawRequest("PUT", `/api/tournaments/${t}`, { action: "setStatus", status: "COMPLETED" });
            expect(res.status, JSON.stringify(res.body)).toBe(200);
          }
        }
      });

      await test.step("next season: preview with a declined promotion and the withdrawn teams, then create; squads carried as PENDING", async () => {
        const rollover = (body: Record<string, unknown>) =>
          driver.rawRequest("POST", `/api/league/seasons/${season.id}/rollover`, { name: `Liga 2027/28 ${uniqueId()}`, declinedPromotions: [team.E1], ...body });
        const preview = await rollover({ preview: true });
        expect(preview.status, JSON.stringify(preview.body)).toBe(200);
        const plan = (preview.body as { plan: Plan }).plan;
        expect(plan.refusals).toEqual([]);
        const movement = (teamId: string) => [...plan.divisions.flatMap((d) => d.teams), ...plan.leaving].find((t) => t.id === teamId)?.movement;
        // § 11 (4): E I (Kreisliga winner) waives — F I goes up in its place.
        expect(movement(team.E1)).toBe("STAYS");
        expect(movement(team.F1)).toBe("PROMOTED");
        // § 11 (3): C I (last active) takes the relegation place, the withdrawn D I goes down in addition.
        expect(movement(team.C1)).toBe("RELEGATED");
        expect(movement(team.D1)).toBe("RELEGATED");
        expect(plan.notices.map((n) => n.code)).toContain("WITHDRAWN_RELEGATED");
        // The withdrawn G I of the bottom division leaves the season.
        expect(plan.divisions.find((d) => d.sourceId === kl.id)!.teams.map((t) => t.id)).not.toContain(team.G1);
        expect(movement(team.A1)).toBe("STAYS");

        const created = await rollover({ seasonLabel: "2027/28" });
        expect(created.status, JSON.stringify(created.body)).toBe(201);
        const applied = created.body as { eventId: string; divisions: Record<string, string>; squadEntriesCarried: number };
        expect(applied.squadEntriesCarried).toBeGreaterThan(0);
        const nextLl = applied.divisions[ll.id];
        const nextKl = applied.divisions[kl.id];
        const names = async (t: string) => (await driver.getTeams(t)).map((x) => x.name);
        const nameOf = async (t: string, id: string) => (await driver.getTeams(t)).find((x) => x.id === id)!.name;
        expect(await names(nextLl)).toEqual(expect.arrayContaining([await nameOf(ll.id, team.A1), await nameOf(ll.id, team.B1), await nameOf(kl.id, team.F1)]));
        expect(await names(nextKl)).toEqual(expect.arrayContaining([await nameOf(ll.id, team.C1), await nameOf(ll.id, team.D1), await nameOf(kl.id, team.E1)]));
        expect(await names(nextKl)).not.toContain(await nameOf(kl.id, team.G1));
        // Club A's list carried, every entry PENDING (no approval in the new season).
        const carried = (await driver.rawRequest("GET", `/api/league/seasons/${applied.eventId}/squads?clubId=${club.A}`)).body as { entries: { status: string; name: string }[] };
        expect(carried.entries.length).toBeGreaterThan(0);
        expect(new Set(carried.entries.map((e) => e.status))).toEqual(new Set(["PENDING"]));
        expect(carried.entries.map((e) => e.name)).toContain("A-Reserve");
      });
    } finally {
      for (const c of contexts) await c.dispose();
    }
  });
});
