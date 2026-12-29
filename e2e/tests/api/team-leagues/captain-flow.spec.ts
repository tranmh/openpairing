import type { APIRequestContext } from "@playwright/test";
import { test, expect } from "../../../fixtures/base";
import { ApiDriver } from "../../../drivers/api-driver";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { createEvent } from "../../../helpers/events";
import { insertPasswordResetTokenDirect, setLeagueInviteTokenDirect } from "../../../helpers/db-admin";
import { uniqueId } from "../../../helpers/unique-id";
import { resetRateLimitsByPrefix } from "../../../helpers/player-journey";

/**
 * Team leagues, Phase 5 (docs/plans/team-leagues.md): captain accounts and
 * the result workflow with three accounts — the division's director (an
 * arbiter), captain A (a new account created by accepting the invitation)
 * and captain B (an existing player account that accepts signed in):
 * the director invites both captains, each submits the team's lineup, A
 * enters the board results (ENTERED, released per the division's flag), A
 * cannot confirm the own entry, B cannot act on team A's routes, B confirms
 * (CONFIRMED), the director approves (APPROVED) and the table counts it;
 * then the director sets an official score that turns the match around.
 *
 * Phase 5 review fixes on the same flow: an invitation accepted by a signed-in
 * account of another address is refused with the invited address masked (M7);
 * a captain does not enter over the director's results (M2); once both lineups
 * are in no captain changes one (M4); one captain's entry does not complete
 * the round, the answer does (M1); the public standings do not count it while
 * the release flag is off (M1).
 *
 * League WTO port, phase 4 (SVW WTO § 13 / § 15 (3)): the defaults — violation
 * mode WARN and report mode DIRECT — with a team that fields one player of
 * four: the lineup is accepted with a finding, the entry counts at once, the
 * match is scored lost by forfeit through the official score, the other side
 * may only dispute.
 */

const BASE_URL = process.env.BASE_URL || "http://localhost:3000";

interface MatchView {
  report: { status: string; allowed: string[]; reportedSide: string | null };
  boards: { id: string; boardNumber: number; whiteIsHome: boolean | null; result: string }[];
  lineup: { lockedForCaptain: boolean; opponent: { submitted: boolean; entries: { board: number; name: string }[] | null } | null } | null;
}

test.describe("team leagues: captain accounts and the match report", () => {
  test("invite → lineups → captain entry → confirmation → approval → official score", async ({ driver, playwright }) => {
    const contexts: APIRequestContext[] = [];
    const freshDriver = async () => {
      const ctx = await playwright.request.newContext({ baseURL: BASE_URL, extraHTTPHeaders: { Accept: "application/json" } });
      contexts.push(ctx);
      return new ApiDriver(ctx, BASE_URL);
    };
    // Every e2e request comes from the loopback address: the acceptance's
    // per-IP limit (10 per 15 minutes) would fill over repeated runs.
    await resetRateLimitsByPrefix("league-invite-accept:");
    try {
      // The division: two teams of two clubs, two boards, league mode,
      // captains' results hidden from the public until approved.
      const season = await createEvent(driver, { fields: { kind: "LEAGUE_SEASON", seasonLabel: "2026/27" } });
      const t = await driver.createTournament({
        ...new TournamentBuilder().rrTeam(2).withRounds(3).build(),
        name: `Bezirksliga ${uniqueId()}`,
        eventId: season.id,
        pairingsAccordingTo: "MATCH_POINTS_2_1_0",
        leagueLineups: true,
        leagueReleaseResults: false,
        leagueEntryWindowHours: 48,
        // League WTO port, phase 4: this flow is the report mode CONFIRM (the default is DIRECT, below).
        leagueReportMode: "CONFIRM",
      });
      const teams: string[] = [];
      const fillers: string[] = [];
      const squad: Record<string, string[]> = {};
      // Starting ranks 1–4: Berger round 1 pairs 1–4 and 2–3, so the two club
      // teams (ranks 1 and 4) meet in round 1; ranks 2 and 3 are filler teams
      // without captains (the director enters their lineups and results).
      for (const name of ["SK Nord", "Filler 2", "Filler 3", "SF Süd"]) {
        const team = await driver.createTeam(t.id, { name: `${name} ${uniqueId()}` });
        (name.startsWith("Filler") ? fillers : teams).push(team.id);
        const club = await driver.rawRequest("POST", "/api/league/clubs", { name: `${name} ${uniqueId()}` });
        expect(club.status, JSON.stringify(club.body)).toBe(201);
        const clubId = (club.body as { id: string }).id;
        expect((await driver.rawRequest("PUT", `/api/tournaments/${t.id}/teams/${team.id}/club`, { leagueClubId: clubId, clubTeamNumber: 1 })).status).toBe(200);
        squad[team.id] = [];
        for (let i = 1; i <= 2; i++) {
          const res = await driver.rawRequest("POST", `/api/league/seasons/${season.id}/squads`, { leagueClubId: clubId, name: `${name.split(" ")[1]}-Spieler ${i}`, teamNumber: 1, approve: true });
          expect(res.status, JSON.stringify(res.body)).toBe(201);
          squad[team.id].push((res.body as { id: string }).id);
        }
      }
      const [teamA, teamB] = teams;

      // Captain A: invited by the director, no account yet → created on acceptance.
      const emailA = `cap-a-${uniqueId()}@example.org`.toLowerCase();
      const invA = await driver.rawRequest("POST", `/api/league/teams/${teamA}/officials`, { email: emailA, role: "CAPTAIN" });
      expect(invA.status, JSON.stringify(invA.body)).toBe(201);
      const tokenA = `e2e-token-a-${uniqueId()}`;
      await setLeagueInviteTokenDirect(emailA, tokenA);
      const capA = await freshDriver();
      const acceptA = await capA.rawRequest("POST", "/api/league/invites/accept", { token: tokenA, account: { name: "Captain A", email: emailA, password: "Test123!captain" } });
      expect(acceptA.status, JSON.stringify(acceptA.body)).toBe(200);
      expect((acceptA.body as { created: boolean }).created).toBe(true);
      await capA.login(emailA, "Test123!captain");
      // Single use.
      const again = await (await freshDriver()).rawRequest("POST", "/api/league/invites/accept", { token: tokenA, account: { name: "X", email: emailA, password: "Test123!other" } });
      expect(again.status).toBe(410);

      // Captain B: an existing player account, signed in when accepting.
      const emailB = `cap-b-${uniqueId()}@example.org`.toLowerCase();
      const capB = await freshDriver();
      await capB.registerUser("Captain B", emailB, "Test123!captain");
      await capB.login(emailB, "Test123!captain");
      // M7: an invitation to another address is not accepted by B's account;
      // the refusal names the invited address masked and the account in use.
      const emailOther = `cap-other-${uniqueId()}@example.org`.toLowerCase();
      expect((await driver.rawRequest("POST", `/api/league/teams/${teamB}/officials`, { email: emailOther, role: "CAPTAIN" })).status).toBe(201);
      const tokenOther = `e2e-token-o-${uniqueId()}`;
      await setLeagueInviteTokenDirect(emailOther, tokenOther);
      const wrong = await capB.rawRequest("POST", "/api/league/invites/accept", { token: tokenOther });
      expect(wrong.status, JSON.stringify(wrong.body)).toBe(403);
      const wrongBody = wrong.body as { code: string; invited: string; account: string };
      expect(wrongBody.code).toBe("inviteOtherAccount");
      expect(wrongBody.account).toBe(emailB);
      expect(wrongBody.invited).not.toBe(emailOther);
      expect(JSON.stringify(wrong.body)).not.toContain(emailOther);
      // The inviter re-issues the invitation to B's own address.
      expect((await driver.rawRequest("POST", `/api/league/teams/${teamB}/officials`, { email: emailB, role: "CAPTAIN" })).status).toBe(201);
      const tokenB = `e2e-token-b-${uniqueId()}`;
      await setLeagueInviteTokenDirect(emailB, tokenB);
      // Final review M2: an account registered under the address proves it
      // first — a password reset through the mailed link — and signs in again.
      const unconfirmed = await capB.rawRequest("POST", "/api/league/invites/accept", { token: tokenB });
      expect(unconfirmed.status, JSON.stringify(unconfirmed.body)).toBe(409);
      expect((unconfirmed.body as { code: string }).code).toBe("inviteConfirmAddress");
      const resetB = `e2e-reset-b-${uniqueId()}`;
      await insertPasswordResetTokenDirect(emailB, resetB);
      expect((await capB.rawRequest("POST", "/api/auth/reset-password", { token: resetB, password: "Test123!captain2" })).status).toBe(200);
      await capB.login(emailB, "Test123!captain2");
      expect((await capB.rawRequest("POST", "/api/league/invites/accept", { token: tokenB })).status).toBe(200);

      // My teams.
      const mine = await capB.rawRequest("GET", "/api/league/me");
      expect(mine.status).toBe(200);
      expect((mine.body as { teams: { id: string }[] }).teams.map((x) => x.id)).toEqual([teamB]);

      // The schedule (no boards until both lineups are in), the captains' lineups.
      const generated = await driver.rawRequest("POST", `/api/tournaments/${t.id}/rounds`);
      expect(generated.status, JSON.stringify(generated.body)).toBeLessThan(300);
      const match = (await driver.getRound(t.id, 1)).teamPairings!.find((tp) => [tp.homeTeam.id, tp.awayTeam?.id].sort().join() === [teamA, teamB].sort().join())!;
      expect(match, "the two club teams meet in round 1").toBeDefined();
      const homeTeam = match.homeTeam.id;
      const capOf = (team: string) => (team === teamA ? capA : capB);
      const route = (team: string) => `/api/league/teams/${team}/matches/${match.id}`;
      for (const team of [teamA, teamB]) {
        const res = await capOf(team).rawRequest("PUT", `${route(team)}/lineup`, { entries: squad[team].map((id, i) => ({ board: i + 1, squadEntryId: id })) });
        expect(res.status, JSON.stringify(res.body)).toBe(200);
      }
      // M4: both lineups are in — no captain changes the own any more.
      const relock = await capA.rawRequest("PUT", `${route(teamA)}/lineup`, { entries: squad[teamA].map((id, i) => ({ board: i + 1, squadEntryId: id })) });
      expect(relock.status, JSON.stringify(relock.body)).toBe(409);
      expect((relock.body as { code: string }).code).toBe("lineupLockedForCaptain");
      // Captain B cannot act on team A's match routes.
      expect((await capB.rawRequest("GET", route(teamA))).status).toBe(403);
      expect((await capB.rawRequest("PUT", `${route(teamA)}/lineup`, { entries: [] })).status).toBe(403);

      const viewA = (await capA.rawRequest("GET", route(teamA))).body as MatchView;
      expect(viewA.report.allowed).toEqual(["enter"]);
      expect(viewA.lineup?.lockedForCaptain).toBe(true);
      const results = viewA.boards.map((b) => ({ boardPairingId: b.id, result: b.whiteIsHome === false ? "BLACK_WIN" : "WHITE_WIN" }));

      // M2: results the director entered are not the captains' to overwrite.
      const byDirector = await driver.rawRequest("PATCH", `/api/tournaments/${t.id}/rounds/1`, {
        boardResults: viewA.boards.map((b) => ({ boardPairingId: b.id, result: "DRAW" })),
      });
      expect(byDirector.status, JSON.stringify(byDirector.body)).toBe(200);
      const over = await capA.rawRequest("POST", `${route(teamA)}/report`, { action: "enter", results });
      expect(over.status, JSON.stringify(over.body)).toBe(409);
      expect((over.body as { code: string }).code).toBe("REPORT_LOCKED");
      expect((await driver.getRound(t.id, 1)).teamPairings!.find((tp) => tp.id === match.id)!.boardPairings.map((b) => b.result)).toEqual(["DRAW", "DRAW"]);
      // The director clears them again: the report is open for the captains.
      const cleared = await driver.rawRequest("PATCH", `/api/tournaments/${t.id}/rounds/1`, {
        boardResults: viewA.boards.map((b) => ({ boardPairingId: b.id, result: "NOT_PLAYED" })),
      });
      expect(cleared.status, JSON.stringify(cleared.body)).toBe(200);
      expect(((await capA.rawRequest("GET", route(teamA))).body as MatchView).report).toMatchObject({ status: "OPEN", allowed: ["enter"] });

      // The other match of round 1 (two filler teams): lineups and results by the director.
      const fillerMatch = (await driver.getRound(t.id, 1)).teamPairings!.find((tp) => tp.id !== match.id && tp.awayTeam)!;
      for (const [side, team] of [["home", fillerMatch.homeTeam.id], ["away", fillerMatch.awayTeam!.id]] as const) {
        const res = await driver.rawRequest("PUT", `/api/tournaments/${t.id}/team-matches/${fillerMatch.id}/lineups/${side}`, {
          entries: squad[team].map((id, i) => ({ board: i + 1, squadEntryId: id })),
        });
        expect(res.status, JSON.stringify(res.body)).toBe(200);
      }
      const fillerBoards = (await driver.getRound(t.id, 1)).teamPairings!.find((tp) => tp.id === fillerMatch.id)!.boardPairings;
      expect(fillerBoards).toHaveLength(2);
      const drawAll = await driver.rawRequest("PATCH", `/api/tournaments/${t.id}/rounds/1`, {
        boardResults: fillerBoards.map((b) => ({ boardPairingId: b.id, result: "DRAW" })),
      });
      expect(drawAll.status, JSON.stringify(drawAll.body)).toBe(200);

      // Captain A enters: the home team wins both boards.
      expect(viewA.lineup?.opponent?.entries?.map((e) => e.name)).toHaveLength(2);
      expect(JSON.stringify(viewA)).not.toMatch(/@example\.org|birthYear|birthDate/);
      const entered = await capA.rawRequest("POST", `${route(teamA)}/report`, { action: "enter", results });
      expect(entered.status, JSON.stringify(entered.body)).toBe(200);
      expect((entered.body as { status: string; late: boolean })).toMatchObject({ status: "ENTERED", late: false });
      // M1: one captain's entry does not complete the round.
      expect((await driver.getRound(t.id, 1)).status).not.toBe("COMPLETED");
      // M1: the public table does not count it (release flag off): every team at 0 or the drawn filler match.
      const publicTable = await driver.rawRequest("GET", `/api/public/tournaments/${t.id}/standings.json`);
      expect(publicTable.status, JSON.stringify(publicTable.body)).toBe(200);
      const publicSnapshot = (publicTable.body as { data: { rows: { teamId: string; matchPoints: number; gamePoints: number }[]; notes?: { key: string; params?: Record<string, unknown> }[] } }).data;
      for (const team of teams) expect(publicSnapshot.rows.find((r) => r.teamId === team)).toMatchObject({ matchPoints: 0, gamePoints: 0 });
      expect(publicSnapshot.notes).toContainEqual(expect.objectContaining({ key: "heldBack" }));

      // The public does not see an unapproved captain result (release flag off).
      const pub = await driver.rawRequest("GET", `/api/public/tournaments/${t.id}/fixtures.json`);
      expect(pub.status, JSON.stringify(pub.body)).toBe(200);
      const fx = (pub.body as { fixtures: { teamPairingId: string; homeScore: number | null; awaitingApproval: boolean }[] }).fixtures.find((f) => f.teamPairingId === match.id)!;
      expect(fx).toMatchObject({ homeScore: null, awaitingApproval: true });

      // Nobody confirms the own entry.
      const own = await capA.rawRequest("POST", `${route(teamA)}/report`, { action: "confirm" });
      expect(own.status).toBe(409);
      expect((own.body as { code: string }).code).toBe("REPORT_OWN_ENTRY");

      // Captain B confirms.
      const viewB = (await capB.rawRequest("GET", route(teamB))).body as MatchView;
      expect(viewB.report).toMatchObject({ status: "ENTERED", allowed: ["confirm", "dispute"] });
      const confirmed = await capB.rawRequest("POST", `${route(teamB)}/report`, { action: "confirm" });
      expect(confirmed.status, JSON.stringify(confirmed.body)).toBe(200);
      expect((confirmed.body as { status: string }).status).toBe("CONFIRMED");
      // M1: the answer completes the round.
      expect((await driver.getRound(t.id, 1)).status).toBe("COMPLETED");

      // The director approves; the trail names every step; the table counts it.
      const approved = await driver.rawRequest("POST", `/api/tournaments/${t.id}/team-matches/${match.id}/report`, { action: "approve" });
      expect(approved.status, JSON.stringify(approved.body)).toBe(200);
      const report = await driver.rawRequest("GET", `/api/tournaments/${t.id}/team-matches/${match.id}/report`);
      expect((report.body as { trail: { step: string }[] }).trail.map((e) => e.step)).toEqual([
        // The director's entry (approved) and its clearing (corrected) of the M2 step, then the captains' report.
        "approved",
        "corrected",
        "entered",
        "confirmed",
        "approved",
      ]);
      const winner = homeTeam;
      const loser = homeTeam === teamA ? teamB : teamA;
      let table = await driver.getStandings(t.id);
      expect(table.find((r) => r.teamId === winner)!.rank).toBe(1);

      // A captain cannot set an official score; the director turns the match around with one.
      const boards = viewA.boards;
      const flip = boards.map((b) => ({ boardPairingId: b.id, officialResult: results.find((r) => r.boardPairingId === b.id)!.result === "WHITE_WIN" ? "BLACK_WIN" : "WHITE_WIN" }));
      expect((await capA.rawRequest("POST", `/api/tournaments/${t.id}/team-matches/${match.id}/report`, { action: "official", boards: flip })).status).toBe(403);
      const official = await driver.rawRequest("POST", `/api/tournaments/${t.id}/team-matches/${match.id}/report`, { action: "official", boards: flip });
      expect(official.status, JSON.stringify(official.body)).toBe(200);
      table = await driver.getStandings(t.id);
      expect(table.find((r) => r.teamId === loser)!.rank).toBe(1);
      // The result played stays on the boards (the DWZ export's source).
      const r1 = await driver.getRound(t.id, 1);
      const played = r1.teamPairings!.find((tp) => tp.id === match.id)!.boardPairings.map((b) => b.result).sort();
      expect(played).toEqual(results.map((r) => r.result).sort());
    } finally {
      for (const ctx of contexts) await ctx.dispose();
    }
  });

  test("WTO match day: WARN lineup with a finding, DIRECT entry, § 15 (3) fewer than half the boards", async ({ driver, playwright }) => {
    const contexts: APIRequestContext[] = [];
    await resetRateLimitsByPrefix("league-invite-accept:");
    try {
      const season = await createEvent(driver, { fields: { kind: "LEAGUE_SEASON", seasonLabel: "2026/27" } });
      // Four boards, three teams (a round robin needs three; round 1: one match and a bye);
      // the WTO defaults: WARN, DIRECT, minimum players = half the boards.
      const t = await driver.createTournament({
        ...new TournamentBuilder().rrTeam(4).withRounds(3).build(),
        name: `Kreisklasse ${uniqueId()}`,
        eventId: season.id,
        pairingsAccordingTo: "MATCH_POINTS_2_1_0",
        leagueLineups: true,
      });
      const teams: string[] = [];
      const squad: Record<string, string[]> = {};
      const captains: Record<string, ApiDriver> = {};
      for (const name of ["SK West", "SF Ost", "TSV Mitte"]) {
        const team = await driver.createTeam(t.id, { name: `${name} ${uniqueId()}` });
        teams.push(team.id);
        const club = await driver.rawRequest("POST", "/api/league/clubs", { name: `${name} ${uniqueId()}` });
        expect(club.status, JSON.stringify(club.body)).toBe(201);
        const clubId = (club.body as { id: string }).id;
        expect((await driver.rawRequest("PUT", `/api/tournaments/${t.id}/teams/${team.id}/club`, { leagueClubId: clubId, clubTeamNumber: 1 })).status).toBe(200);
        squad[team.id] = [];
        for (let i = 1; i <= 4; i++) {
          const res = await driver.rawRequest("POST", `/api/league/seasons/${season.id}/squads`, { leagueClubId: clubId, name: `${name.split(" ")[1]}-Spielerin ${i}`, teamNumber: 1, approve: true });
          expect(res.status, JSON.stringify(res.body)).toBe(201);
          squad[team.id].push((res.body as { id: string }).id);
        }
        // The captain: invited, the account created on acceptance.
        const email = `cap-${uniqueId()}@example.org`.toLowerCase();
        expect((await driver.rawRequest("POST", `/api/league/teams/${team.id}/officials`, { email, role: "CAPTAIN" })).status).toBe(201);
        const token = `e2e-token-${uniqueId()}`;
        await setLeagueInviteTokenDirect(email, token);
        const ctx = await playwright.request.newContext({ baseURL: BASE_URL, extraHTTPHeaders: { Accept: "application/json" } });
        contexts.push(ctx);
        const cap = new ApiDriver(ctx, BASE_URL);
        const accepted = await cap.rawRequest("POST", "/api/league/invites/accept", { token, account: { name: `Captain ${name}`, email, password: "Test123!captain" } });
        expect(accepted.status, JSON.stringify(accepted.body)).toBe(200);
        await cap.login(email, "Test123!captain");
        captains[team.id] = cap;
      }
      const generated = await driver.rawRequest("POST", `/api/tournaments/${t.id}/rounds`);
      expect(generated.status, JSON.stringify(generated.body)).toBeLessThan(300);
      const match = (await driver.getRound(t.id, 1)).teamPairings!.find((tp) => tp.awayTeam)!;
      const short = match.homeTeam.id;
      const full = match.awayTeam!.id;
      const route = (team: string) => `/api/league/teams/${team}/matches/${match.id}`;

      // WARN: one player of four is accepted with a finding (no open block).
      const shortLineup = await captains[short].rawRequest("PUT", `${route(short)}/lineup`, { entries: [{ board: 1, squadEntryId: squad[short][0] }] });
      expect(shortLineup.status, JSON.stringify(shortLineup.body)).toBe(200);
      expect(shortLineup.body).toMatchObject({ openBlocks: [], findings: expect.arrayContaining([{ rule: "minPlayers", board: null }]) });
      const fullLineup = await captains[full].rawRequest("PUT", `${route(full)}/lineup`, { entries: squad[full].map((id, i) => ({ board: i + 1, squadEntryId: id })) });
      expect(fullLineup.status, JSON.stringify(fullLineup.body)).toBe(200);

      // DIRECT: the entry counts at once; the round is complete.
      const view = (await captains[short].rawRequest("GET", route(short))).body as MatchView;
      expect(view.boards).toHaveLength(4);
      const results = view.boards.filter((b) => b.result === "NOT_PLAYED").map((b) => ({ boardPairingId: b.id, result: "DRAW" }));
      const entered = await captains[short].rawRequest("POST", `${route(short)}/report`, { action: "enter", results });
      expect(entered.status, JSON.stringify(entered.body)).toBe(200);
      expect((entered.body as { status: string }).status).toBe("CONFIRMED");
      // The round's only match counts as reported: the round is complete (the third team has the bye).
      expect((await driver.getRound(t.id, 1)).status).toBe("COMPLETED");
      const other = (await captains[full].rawRequest("GET", route(full))).body as MatchView & { report: { confirmedByRule: boolean } };
      expect(other.report).toMatchObject({ status: "CONFIRMED", allowed: ["dispute"], confirmedByRule: true });

      // § 15 (3): the short team lost every board by forfeit (official score); the drawn game stays played.
      const card = await driver.rawRequest("GET", `/api/tournaments/${t.id}/team-matches/${match.id}/report`);
      const body = card.body as { mode: string; boards: { result: string; officialResult: string | null }[]; findings: { home: { rule: string; stage: string; sanction?: string }[] } };
      expect(body.mode).toBe("DIRECT");
      expect(body.boards.every((b) => b.officialResult !== null && b.officialResult.endsWith("_FORFEIT"))).toBe(true);
      expect(body.boards.some((b) => b.result === "DRAW")).toBe(true);
      expect(body.findings.home).toContainEqual(expect.objectContaining({ rule: "minPlayers", stage: "report", sanction: "applied" }));
      const table = await driver.getStandings(t.id);
      expect(table.find((r) => r.teamId === full)!.rank).toBe(1);
    } finally {
      for (const ctx of contexts) await ctx.dispose();
    }
  });
});
