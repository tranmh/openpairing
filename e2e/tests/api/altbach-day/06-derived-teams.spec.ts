import { test, expect } from "../../../fixtures/base";
import type { TournamentDriver } from "../../../drivers/tournament-driver";
import { expectBlock, expectBlocked, forceComplete, postRound, type BlockedBody } from "../../../helpers/blocks";
import { setTeamOptionDirect } from "../../../helpers/db-admin";
import { tracked } from "../../../helpers/altbach";
import { uniqueId } from "../../../helpers/unique-id";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";
import { generateTeams } from "../../../data/team-builder";
import { closeStage } from "../../../helpers/stage-helpers";
import { fillRandom, playToTheEnd, testCopyWithRounds } from "../../../helpers/test-copy";
import {
  addPlannedTeam,
  copyContext,
  teamStandingsSurfaces,
  auditEntries,
  BOARDS,
  byeTeams,
  createDerivedTeamTournament,
  excelTeamStandings,
  expectedTeamTable,
  expectRoundInvariants,
  expectTeamStandings,
  importPersons,
  lateClub24Player,
  lateTeam,
  matchAvoiding,
  matchLabel,
  metPairs,
  noticeMap,
  pairKey,
  patchBoardResults,
  patchTeamPairings,
  pidOf,
  playRound,
  putMembers,
  putMembersRaw,
  ratingBoardResults,
  resultFor,
  rosters,
  setPlayerActive,
  setTeamActive,
  sideMap,
  sortTeams,
  startingTeams,
  teamClosingSweep,
  teamReadiness,
  teamRound,
  tid,
  type Match,
  type TeamCtx,
  type TeamRound,
} from "./06-helpers";

/**
 * Altbach 14.06.2026 ran no team event. This scenario derives one from the
 * real rosters of the day: the clubs / schools of the six tournaments
 * (`club` of every fixture, one row per person), four boards, an uneven field
 * — Club 06 with two reserves, Club 40 with one, Club 13 and 23 with exactly
 * four, Club 24 short one board, the SSGT school Club 63 short two, Club 50 a
 * single U10 girl; seven teams, so a team bye every round. Board results come
 * from the ratings (Elo expectation, seeded), and where the two children
 * really met at Altbach the recorded result is used (`ratingBoardResults`).
 *
 * One test per team system (SWISS_TEAM, RR_TEAM, KNOCKOUT_TEAM), each a full
 * life cycle with the arbiter's chaos chained in; then the conversions between
 * the team systems, a test copy played to its end, and the pinned findings.
 * Every test runs on its own arbiter (`tracked`: no answer ≥ 500 anywhere) and
 * ends with the team variant of the closing sweep.
 *
 * Known open items met on the way (referenced, not re-reported):
 * - FINDING-03 (unrated field, bare 400 NO_RATING_FOR_DISPLAY) also hits a
 *   team field: Club 63's two school children are unrated, so a team round
 *   needs `unratedHandling: "SORT_TO_END"` — used here from the start.
 * - `matchPointsForBye` (docs/plans/arbiter-flexibility.md, Phase 4 open
 *   points): the lifecycles keep the default 0 (the expected table uses 0);
 *   since altbach-day FINDING-16 the standings and the Swiss team engine both
 *   count such a bye as a lost match, and the field is settable (S06-1).
 * - A standard team round robin builds every round's boards at schedule time:
 *   a member withdrawn later stays seated (arbiter-flexibility.md, "Generation
 *   side effects"). Confirmed in the RR_TEAM test.
 * - open-issues-after-refactoring.md F8 (the expert form offered double
 *   elimination for KNOCKOUT_TEAM): fixed with S06-2.
 */

test.describe.configure({ mode: "parallel", retries: 0 });

/** `test.step` with a progress line (the shared dev server can be slow: shows where a long test is). */
function step<T>(title: string, body: () => Promise<T>): Promise<T> {
  return test.step(title, async () => {
    console.log(`[${new Date().toISOString().slice(11, 19)}] ${test.info().title.slice(0, 24)} › ${title.slice(0, 70)}`);
    return body();
  });
}

/** The scoring of every derived team tournament: 2/1/0 match points, the default bye. */
const SCORING = { pairingsAccordingTo: "MATCH_POINTS_2_1_0", matchPointsForBye: 0, pointsForBye: 1 };
const FIELDS = { pairingsAccordingTo: "MATCH_POINTS_2_1_0", unratedHandling: "SORT_TO_END" };

/** Round numbers 1..n. */
const upTo = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

/** The match of a round a team plays in (or its bye). */
function matchOf(round: TeamRound, teamId: string): Match | undefined {
  return round.teamPairings.find((m) => m.homeTeamId === teamId || m.awayTeamId === teamId);
}

/** Boards with an opponent (both seated). */
const realBoards = (m: Match) => m.boardPairings.filter((b) => b.blackPlayerId !== null);

/** The forfeit boards of a match (a side that could not staff the board). */
const forfeitBoards = (m: Match) => (m.awayTeamId ? m.boardPairings.filter((b) => b.blackPlayerId === null) : []);

/** How many of BOARDS a team can staff now (active members). */
async function staffed(driver: TournamentDriver, ctx: TeamCtx, handle: string): Promise<number> {
  const [team] = (await rosters(driver, ctx)).filter((t) => t.id === tid(ctx, handle));
  const active = new Set(
    ((await driver.rawRequest("GET", `/api/tournaments/${ctx.tid}/players`)).body as { id: string; active: boolean }[])
      .filter((p) => p.active)
      .map((p) => p.id),
  );
  return Math.min(BOARDS, team.members.filter((m) => active.has(m.playerId)).length);
}

/**
 * A match between `home` and `away` has the forfeit boards their rosters
 * imply: boards beyond the shorter side's staff, the present player white with
 * WHITE_WIN_FORFEIT, no row where neither side has a player.
 */
async function expectForfeitShape(driver: TournamentDriver, ctx: TeamCtx, m: Match): Promise<void> {
  if (!m.awayTeamId) return;
  const h = await staffed(driver, ctx, ctx.handleOf.get(m.homeTeamId)!);
  const a = await staffed(driver, ctx, ctx.handleOf.get(m.awayTeamId)!);
  const rows = m.boardPairings.map((b) => b.boardNumber).sort((x, y) => x - y);
  expect(rows, `${matchLabel(ctx, m)}: one row per board at least one side can staff`).toEqual(upTo(Math.max(h, a)));
  expect(
    forfeitBoards(m).map((b) => b.boardNumber).sort((x, y) => x - y),
    `${matchLabel(ctx, m)}: the boards only one side can staff are forfeits`,
  ).toEqual(upTo(Math.max(h, a)).filter((n) => n > Math.min(h, a)));
}

/**
 * `POST …/rounds` of a team round robin (the whole schedule in one
 * transaction). Once S06-5 (altbach-day FINDING-19): under load the
 * transaction expired (P2028) and this helper retried; fixed (batched rows
 * under an explicit limit, src/lib/tx-policy.ts), so it posts once.
 */
function generateSchedule(driver: TournamentDriver, ctx: TeamCtx) {
  return postRound(driver, ctx.tid);
}

/** Arbiter standings, public, kiosk and Excel agree with the table computed from the rounds. */
async function expectTables(
  driver: TournamentDriver,
  request: import("@playwright/test").APIRequestContext,
  ctx: TeamCtx,
  rounds: number[],
  withdrawn: string[] = [],
  /** Withdrawn team handle → the last round it came to (the scenario knows it): later rows credit it nothing (A14). */
  withdrawnAfter: Record<string, number> = {},
): Promise<void> {
  const table = await expectedTeamTable(driver, ctx, rounds, {
    ...SCORING,
    uncreditedAfter: new Map(Object.entries(withdrawnAfter).map(([h, n]) => [tid(ctx, h), n])),
  });
  await expectTeamStandings(driver, ctx, table, withdrawn);
  const excel = await excelTeamStandings(driver, request, ctx);
  const teams = await rosters(driver, ctx);
  for (const t of teams) {
    const s = table.get(t.id) ?? { matchPoints: 0, boardPoints: 0 };
    expect.soft(excel.get(t.name), `Excel standings: ${ctx.handleOf.get(t.id)}`).toEqual({ mp: s.matchPoints, bp: s.boardPoints });
  }
}

// ─── SWISS_TEAM ─────────────────────────────────────────────────────────────

test.describe("Altbach derived team event", () => {
  test("SWISS_TEAM: six rounds — short teams, an emptied team, a withdrawn team seated again, a late team, a round by hand, a stuck round", async ({
    driver: raw,
    request,
  }) => {
    test.setTimeout(1_200_000);
    const t = tracked(raw);
    const driver = t.driver;
    const ctx = await createDerivedTeamTournament(driver, "SWISS_TEAM", { rounds: 6, fields: FIELDS });
    const T = `/api/tournaments/${ctx.tid}`;
    const C = (h: string) => tid(ctx, h);

    await step("registration: seven clubs, three of them short — the readiness panel says so before round 1", async () => {
      const r = await teamReadiness(driver, ctx);
      // The teams registered in the order the captains came, not by strength.
      expect(r.blocks.map((b) => b.code)).toEqual(["PARTICIPANTS_NOT_SORTED"]);
      expect((r.blocks[0] as BlockedBody & { violations: unknown }).violations).toMatchObject({ teamOrder: true });
      expect(noticeMap(ctx, r)).toEqual({ TEAM_SHORT_OF_BOARDS: { C24: 1, C63: 2, C50: 3 } });
      expectBlock(await postRound(driver, ctx.tid), "PARTICIPANTS_NOT_SORTED", true, { ack: true });
      expect((await driver.rawRequest("GET", `${T}/rounds/1`)).status).toBe(404);

      await sortTeams(driver, ctx);
      const sorted = await teamReadiness(driver, ctx);
      expect(sorted.ready).toBe(true);
      expect(sorted.blocks).toEqual([]);
      expect(noticeMap(ctx, sorted)).toEqual({ TEAM_SHORT_OF_BOARDS: { C24: 1, C63: 2, C50: 3 } });
      const order = (await rosters(driver, ctx)).sort((a, b) => a.startingRank - b.startingRank).map((x) => ctx.handleOf.get(x.id));
      expect(order[0]).toBe("C06");
    });

    let r1: TeamRound;
    await step("round 1: preview → Club 06 hands in a new board order → PREVIEW_STALE → preview again (board order accepted) → commit", async () => {
      const first = await postRound(driver, ctx.tid, { preview: true });
      expect(first.status).toBe(200);
      const p1 = first.body as { ready: boolean; previewHash: string; previewToken: string; rounds: { teamPairings: unknown[] }[] };
      expect(p1.ready).toBe(true);
      expect(p1.rounds[0].teamPairings).toHaveLength(4); // three matches + the bye

      // The captain of Club 06 swaps boards 3 and 4 (DSB: the captain's board order binds).
      const c06 = startingTeams()[0].members;
      await putMembers(driver, ctx, "C06", [c06[0], c06[1], c06[3], c06[2], c06[4], c06[5]]);
      const stale = await postRound(driver, ctx.tid, { body: { previewHash: p1.previewHash, previewToken: p1.previewToken } });
      expectBlocked(stale, "PREVIEW_STALE", false);
      expect((await driver.rawRequest("GET", `${T}/rounds/1`)).status).toBe(404);

      // Preview again: the new board order is not the rating order — the arbiter accepts it.
      const again = await postRound(driver, ctx.tid, { preview: true });
      const p2 = again.body as { ready: boolean; previewHash: string | null; blocks: { code: string; acknowledged: boolean }[] };
      expect(p2.ready).toBe(false);
      expect(p2.previewHash).toBeNull();
      expect(p2.blocks.map((b) => [b.code, b.acknowledged])).toEqual([["PARTICIPANTS_NOT_SORTED", false]]);
      const p3res = await postRound(driver, ctx.tid, { preview: true, ack: ["PARTICIPANTS_NOT_SORTED"] });
      const p3 = p3res.body as {
        ready: boolean;
        previewHash: string;
        previewToken: string;
        rounds: { teamPairings: { homeTeam: { id: string }; awayTeam: { id: string } | null; boardPairings: { boardNumber: number; whitePlayerId: string; blackPlayerId: string | null }[] }[] }[];
      };
      expect(p3.ready).toBe(true);
      const committed = await postRound(driver, ctx.tid, {
        ack: ["PARTICIPANTS_NOT_SORTED"],
        body: { previewHash: p3.previewHash, previewToken: p3.previewToken },
      });
      expect(committed.status, JSON.stringify(committed.body)).toBe(201);
      ctx.accepted.push("PARTICIPANTS_NOT_SORTED");
      r1 = await expectRoundInvariants(driver, ctx, 1);
      // The round is the previewed one: same matches, same boards, same results (the forfeits).
      type Shaped = { homeTeam: { id: string }; awayTeam: { id: string } | null; boardPairings: Record<string, unknown>[] };
      const id = (b: Record<string, unknown>, side: "white" | "black") =>
        (b[`${side}PlayerId`] as string | null | undefined) ?? (b[`${side}Player`] as { id: string } | null)?.id ?? null;
      const shape = (ms: Shaped[]) =>
        ms.map((m) => ({
          h: m.homeTeam.id,
          a: m.awayTeam?.id ?? null,
          b: m.boardPairings.map((b) => [b.boardNumber, id(b, "white"), id(b, "black"), b.result]),
        }));
      expect(shape(r1.teamPairings as unknown as Shaped[])).toEqual(shape(p3.rounds[0].teamPairings as unknown as Shaped[]));
      // Club 06 plays in the captain's order: A035 on board 3, A040 on board 4.
      const m06 = matchOf(r1, C("C06"))!;
      const seat = (n: number) => m06.boardPairings.find((b) => b.boardNumber === n)!;
      const sides = await sideMap(driver, ctx);
      const own = (n: number) => [seat(n).whitePlayerId, seat(n).blackPlayerId].find((p) => p && sides.get(p) === C("C06"));
      expect(ctx.personOf.get(own(3)!)).toBe(c06[3]);
      expect(ctx.personOf.get(own(4)!)).toBe(c06[2]);
      for (const m of r1.teamPairings) await expectForfeitShape(driver, ctx, m);
    });

    await step("round 1 under way: a lineup change on a board with a result (LINEUP_AFTER_RESULT) and on an open board", async () => {
      const games = r1.teamPairings.filter((m) => m.awayTeamId).sort((a, b) => realBoards(a).length - realBoards(b).length);
      expect(games.length).toBe(3);
      const [entered, , open] = games;
      // The match with the fewest real boards is finished first (its forfeits are already in).
      await playRound(driver, ctx, 1, 101, (m) => m.id === entered.id);
      const round = await teamRound(driver, ctx, 1);
      expect(round.status).toBe("IN_PROGRESS");

      // "Our reserve actually played board 1": the board already has a result.
      const enteredNow = round.teamPairings.find((m) => m.id === entered.id)!;
      const b1 = realBoards(enteredNow)[0];
      const sides = await sideMap(driver, ctx);
      const homeOnB1 = sides.get(b1.whitePlayerId) === enteredNow.homeTeamId ? "white" : "black";
      const reserve = (await rosters(driver, ctx))
        .find((x) => x.id === enteredNow.homeTeamId)!
        .members.map((m) => m.playerId)
        .find((p) => !enteredNow.boardPairings.some((b) => b.whitePlayerId === p || b.blackPlayerId === p));
      if (reserve) {
        const lineup = await driver.rawRequest("PATCH", `${T}/rounds/1`, {
          boardPlayerUpdates: [
            {
              boardPairingId: b1.id,
              whitePlayerId: homeOnB1 === "white" ? reserve : b1.whitePlayerId,
              blackPlayerId: homeOnB1 === "black" ? reserve : b1.blackPlayerId!,
            },
          ],
        });
        const block = expectBlock(lineup, "LINEUP_AFTER_RESULT", false, { payload: true });
        expect(block.workarounds.map((w) => w.id)).toContain("enterResults");
        expect((await teamRound(driver, ctx, 1)).teamPairings.find((m) => m.id === entered.id)!.boardPairings).toEqual(
          enteredNow.boardPairings,
        );
      } else {
        test.info().annotations.push({ type: "note", description: "R1: the finished match's home team has no reserve" });
      }

      // An open match: the home players of boards 1 and 2 swap boards (the captain mixed them up).
      const openNow = round.teamPairings.find((m) => m.id === open.id)!;
      const [x, y] = realBoards(openNow);
      const homeOf = (b: typeof x) => (sides.get(b.whitePlayerId) === openNow.homeTeamId ? b.whitePlayerId : b.blackPlayerId!);
      const swap = (b: typeof x, from: string, to: string) => ({
        boardPairingId: b.id,
        whitePlayerId: b.whitePlayerId === from ? to : b.whitePlayerId,
        blackPlayerId: b.blackPlayerId === from ? to : b.blackPlayerId!,
      });
      const hx = homeOf(x);
      const hy = homeOf(y);
      const ok = await driver.rawRequest("PATCH", `${T}/rounds/1`, { boardPlayerUpdates: [swap(x, hx, hy), swap(y, hy, hx)] });
      expect(ok.status, JSON.stringify(ok.body)).toBe(200);
      const after = (await teamRound(driver, ctx, 1)).teamPairings.find((m) => m.id === open.id)!;
      const seated = (b: typeof x) => [b.whitePlayerId, b.blackPlayerId];
      expect(seated(after.boardPairings.find((b) => b.id === x.id)!)).toContain(hy);
      expect(seated(after.boardPairings.find((b) => b.id === y.id)!)).toContain(hx);
      await expectRoundInvariants(driver, ctx, 1);
    });

    await step("round 1, team pairing editor while under way: a finished match is locked, a match with only its forfeit boards is not", async () => {
      const round = await teamRound(driver, ctx, 1);
      const finished = round.teamPairings.find((m) => m.awayTeamId && realBoards(m).every((b) => b.result !== "NOT_PLAYED"))!;
      const del = await patchTeamPairings(driver, ctx, 1, { deletions: [finished.id] });
      const block = expectBlock(del, "PAIRING_HAS_RESULT", false, { payload: true });
      expect(block.workarounds.map((w) => w.id)).toEqual(["enterResults"]);
      expect((await teamRound(driver, ctx, 1)).teamPairings).toHaveLength(round.teamPairings.length);

      // A short team's match whose only entered "results" are the generated forfeits is rebuilt.
      const shortMatch = round.teamPairings.find(
        (m) => m.awayTeamId && m.id !== finished.id && forfeitBoards(m).length > 0 && realBoards(m).every((b) => b.result === "NOT_PLAYED"),
      );
      if (shortMatch) {
        const rebuilt = await patchTeamPairings(driver, ctx, 1, {
          updates: [{ teamPairingId: shortMatch.id, homeTeamId: shortMatch.homeTeamId, awayTeamId: shortMatch.awayTeamId }],
        });
        expect(rebuilt.status, JSON.stringify(rebuilt.body)).toBe(200);
        const warnings = (rebuilt.body as { warnings: { teamId: string; missingBoards: number }[] }).warnings;
        expect(warnings.length).toBeGreaterThan(0);
        const now = await teamRound(driver, ctx, 1);
        expect(now.status).toBe("IN_PROGRESS");
        const again = now.teamPairings.find((m) => m.homeTeamId === shortMatch.homeTeamId && m.awayTeamId === shortMatch.awayTeamId)!;
        expect(again.isManual).toBe(true);
        expect(forfeitBoards(again).map((b) => b.result)).toEqual(forfeitBoards(shortMatch).map((b) => b.result));
        expect([again.homeScore, again.awayScore]).toEqual([shortMatch.homeScore, shortMatch.awayScore]);
      } else {
        test.info().annotations.push({ type: "note", description: "R1: no open match of a short team" });
      }
      // The match order after the edit is still 1..n.
      const order = (await teamRound(driver, ctx, 1)).teamPairings.map((m) => m.matchNumber);
      expect(order).toEqual(upTo(order.length));
      await expectRoundInvariants(driver, ctx, 1);
    });

    await step("round 1 completed: the editor refuses a completed round (ROUND_NOT_PAIRED); standings on every surface", async () => {
      await playRound(driver, ctx, 1, 102);
      const round = await teamRound(driver, ctx, 1);
      expect(round.status).toBe("COMPLETED");
      const anyMatch = round.teamPairings.find((m) => m.awayTeamId)!;
      const refused = await patchTeamPairings(driver, ctx, 1, { deletions: [anyMatch.id] });
      expectBlock(refused, "ROUND_NOT_PAIRED", false, { payload: true });
      await expectRoundInvariants(driver, ctx, 1);
      await expectTables(driver, request, ctx, [1]);
    });

    await step("round 2: Club 50's only player withdraws (TEAM_NO_ACTIVE_PLAYERS); Club 06's reserves come in", async () => {
      await setPlayerActive(driver, ctx, startingTeams()[6].members[0], false);
      const c06 = startingTeams()[0].members;
      // Board 4 goes to the reserve A054; A035 becomes a reserve.
      await putMembers(driver, ctx, "C06", [c06[0], c06[1], c06[2], c06[4], c06[3], c06[5]]);
      const r = await teamReadiness(driver, ctx);
      expect(r.ready).toBe(true);
      expect(noticeMap(ctx, r)).toEqual({ TEAM_SHORT_OF_BOARDS: { C24: 1, C63: 2 }, TEAM_NO_ACTIVE_PLAYERS: { C50: 0 } });
      const res = await postRound(driver, ctx.tid);
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      const r2 = await expectRoundInvariants(driver, ctx, 2, {
        pairedTeams: ["C06", "C40", "C13", "C23", "C24", "C63"].map(C),
        absentTeams: [C("C50")],
      });
      expect(r2.teamPairings.filter((m) => !m.awayTeamId)).toHaveLength(0);
      const m06 = matchOf(r2, C("C06"))!;
      const b4 = m06.boardPairings.find((b) => b.boardNumber === 4)!;
      expect([b4.whitePlayerId, b4.blackPlayerId]).toContain(pidOf(ctx, c06[4]));
      for (const m of r2.teamPairings) await expectForfeitShape(driver, ctx, m);
    });

    await step("round 2: the editor pairs the two short teams against each other — board 4 neither can staff has no row", async () => {
      const r2 = await teamRound(driver, ctx, 2);
      const m24 = matchOf(r2, C("C24"))!;
      const m63 = matchOf(r2, C("C63"))!;
      if (m24.id !== m63.id) {
        const opp = (m: Match, h: string) => (m.homeTeamId === C(h) ? m.awayTeamId! : m.homeTeamId);
        const res = await patchTeamPairings(driver, ctx, 2, {
          updates: [
            { teamPairingId: m24.id, homeTeamId: C("C24"), awayTeamId: C("C63") },
            { teamPairingId: m63.id, homeTeamId: opp(m24, "C24"), awayTeamId: opp(m63, "C63") },
          ],
        });
        expect(res.status, JSON.stringify(res.body)).toBe(200);
        const warned = (res.body as { warnings: { teamId: string; missingBoards: number }[] }).warnings;
        expect(Object.fromEntries(warned.map((w) => [ctx.handleOf.get(w.teamId), w.missingBoards]))).toEqual({ C24: 1, C63: 2 });
      }
      const now = await expectRoundInvariants(driver, ctx, 2, {
        pairedTeams: ["C06", "C40", "C13", "C23", "C24", "C63"].map(C),
        absentTeams: [C("C50")],
      });
      const both = matchOf(now, C("C24"))!;
      expect(matchOf(now, C("C63"))!.id).toBe(both.id);
      // Boards 1-2 played, board 3 only Club 24 can staff (forfeit win), board 4 nobody: no row, 0–0.
      expect(both.boardPairings.map((b) => b.boardNumber).sort()).toEqual([1, 2, 3]);
      const b3 = both.boardPairings.find((b) => b.boardNumber === 3)!;
      expect(b3).toMatchObject({ blackPlayerId: null, result: "WHITE_WIN_FORFEIT" });
      expect(ctx.handleOf.get((await sideMap(driver, ctx)).get(b3.whitePlayerId)!)).toBe("C24");
      expect(both.homeTeamId === C("C24") ? both.homeScore : both.awayScore).toBe(1);

      await playRound(driver, ctx, 2, 201);
      expect((await teamRound(driver, ctx, 2)).status).toBe("COMPLETED");
      await expectRoundInvariants(driver, ctx, 2, { pairedTeams: ["C06", "C40", "C13", "C23", "C24", "C63"].map(C) });
      // Club 50 is not paired but stays in the standings — without a withdrawn mark (the team itself is active).
      await expectTables(driver, request, ctx, [1, 2]);
    });

    await step("after round 2: Club 23 withdraws; Club 18 arrives late (half-point bye refused, a bye for round 1, nothing for round 2)", async () => {
      await setTeamActive(driver, ctx, "C23", false);
      const audit = await auditEntries(driver, ctx);
      expect(audit.some((e) => e.type === "TEAM_UPDATED" && e.payload?.meta?.withdrawn === true)).toBe(true);

      const late = lateTeam();
      const teamsBefore = (await rosters(driver, ctx)).length;
      const half = await driver.rawRequest("POST", `${T}/teams`, {
        name: late.name,
        shortName: late.shortName,
        missedRounds: [{ roundNumber: 1, result: "HALF_POINT_BYE" }],
      });
      expect(half.status, JSON.stringify(half.body)).toBe(400);
      expect(half.body).toMatchObject({ code: "MISSED_ROUNDS_INVALID" });
      expect((await rosters(driver, ctx)).length).toBe(teamsBefore);

      const created = await addPlannedTeam(driver, ctx, late, {
        missedRounds: [
          { roundNumber: 1, result: "BYE" },
          { roundNumber: 2, result: "ZERO_POINT_BYE" },
        ],
      });
      expect((created.body as { missedRounds: { roundNumber: number; after: string }[] }).missedRounds).toEqual([
        // A zero-point missed round is no row at all (late-entry/apply.ts): only round 1 is a change.
        expect.objectContaining({ roundNumber: 1, after: "BYE" }),
      ]);
      const bye1 = matchOf(await teamRound(driver, ctx, 1), C("C18"))!;
      expect(bye1).toMatchObject({ awayTeamId: null, homeScore: BOARDS });
      expect(bye1.boardPairings).toEqual([]); // the team had no members yet
      expect(matchOf(await teamRound(driver, ctx, 2), C("C18"))).toBeUndefined();

      // A club that registered by mistake: only a missed-round bye — deleted with it.
      const mistake = await driver.rawRequest("POST", `${T}/teams`, {
        name: "SG Altbach-39",
        shortName: "C39",
        missedRounds: [{ roundNumber: 1, result: "BYE" }],
      });
      expect(mistake.status, JSON.stringify(mistake.body)).toBe(201);
      const c39 = (mistake.body as { id: string }).id;
      expect(matchOf(await teamRound(driver, ctx, 1), c39)).toBeDefined();
      const gone = await driver.rawRequest("DELETE", `${T}/teams/${c39}`);
      expect(gone.status, JSON.stringify(gone.body)).toBe(200);
      expect(matchOf(await teamRound(driver, ctx, 1), c39)).toBeUndefined();

      const r = await teamReadiness(driver, ctx);
      expect(r.ready).toBe(true);
      expect(noticeMap(ctx, r)).toEqual({ TEAM_SHORT_OF_BOARDS: { C24: 1, C63: 2 }, TEAM_NO_ACTIVE_PLAYERS: { C50: 0 } });
      await expectTables(driver, request, ctx, [1, 2], ["C23"]);
    });

    await step("round 3: neither the withdrawn Club 23 nor the empty Club 50 is paired; the late Club 18 is", async () => {
      const res = await postRound(driver, ctx.tid);
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      const paired = ["C06", "C40", "C13", "C24", "C63", "C18"].map(C);
      await expectRoundInvariants(driver, ctx, 3, { pairedTeams: paired, absentTeams: [C("C23"), C("C50")] });
      await playRound(driver, ctx, 3, 301);
      expect((await teamRound(driver, ctx, 3)).status).toBe("COMPLETED");
      await expectRoundInvariants(driver, ctx, 3, { pairedTeams: paired });
      await expectTables(driver, request, ctx, [1, 2, 3], ["C23"]);
    });

    await step("after round 3: Club 24's fourth player arrives; Club 06's unused reserve moves to Club 63", async () => {
      const p101 = lateClub24Player();
      await importPersons(driver, ctx, [p101]);
      await putMembers(driver, ctx, "C24", [...startingTeams()[4].members, p101]);
      const c06 = startingTeams()[0].members;
      const mover = c06[5];
      const playedRounds = [1, 2, 3];
      for (const n of playedRounds) {
        for (const m of (await teamRound(driver, ctx, n)).teamPairings) {
          for (const b of m.boardPairings) expect([b.whitePlayerId, b.blackPlayerId]).not.toContain(pidOf(ctx, mover));
        }
      }
      // Into Club 63 first: the player is still on Club 06's roster (a plain 409).
      const c63 = startingTeams()[5].members;
      const twice = await putMembersRaw(driver, ctx, "C63", [...c63, mover]);
      expect(twice.status, JSON.stringify(twice.body)).toBe(409);
      await putMembers(driver, ctx, "C06", [c06[0], c06[1], c06[2], c06[4], c06[3]]);
      await putMembers(driver, ctx, "C63", [...c63, mover]);
      const r = await teamReadiness(driver, ctx);
      expect(noticeMap(ctx, r)).toEqual({ TEAM_SHORT_OF_BOARDS: { C63: 1 }, TEAM_NO_ACTIVE_PLAYERS: { C50: 0 } });
    });

    await step("deleting by mistake: a team with matches and a member with board games are refused, withdrawing is offered", async () => {
      const delTeam = await driver.rawRequest("DELETE", `${T}/teams/${C("C23")}`);
      const block = expectBlock(delTeam, "DELETE_TEAM_WITH_GAMES", false, { payload: true });
      expect(block.workarounds.map((w) => w.id)).toEqual(["withdrawTeam"]);
      const member = startingTeams()[2].members[3];
      const delPlayer = await driver.rawRequest("DELETE", `${T}/players/${pidOf(ctx, member)}`);
      const pBlock = expectBlock(delPlayer, "DELETE_PLAYER_WITH_GAMES", false, { payload: true });
      expect(pBlock.workarounds.map((w) => w.id)).toEqual(["withdrawPlayer"]);
      expect((await rosters(driver, ctx)).some((x) => x.id === C("C23"))).toBe(true);
      expect((await rosters(driver, ctx)).find((x) => x.id === C("C13"))!.members.map((m) => m.playerId)).toContain(pidOf(ctx, member));
    });

    await step("round 4 by hand: seating the withdrawn Club 23 (TEAM_WITHDRAWN, accepting reinstates it), a bye by hand", async () => {
      const manual = await postRound(driver, ctx.tid, { manual: true });
      expect(manual.status, JSON.stringify(manual.body)).toBe(201);
      expect((manual.body as TeamRound).teamPairings).toEqual([]);
      const field = ["C06", "C40", "C13", "C24", "C63", "C18", "C23"].map(C);
      const hadBye = await byeTeams(driver, ctx, [1, 2, 3]);
      const byeTeam = field.filter((x) => !hadBye.has(x)).pop()!;
      const met = await metPairs(driver, ctx, [1, 2, 3]);
      const pairs = matchAvoiding(field.filter((x) => x !== byeTeam), met);
      expect(pairs, "a round 4 without a rematch exists").not.toBeNull();
      const body = {
        additions: [
          ...pairs!.map(([h, a], i) => ({ homeTeamId: h, awayTeamId: a, position: i + 1 })),
          { homeTeamId: byeTeam, awayTeamId: null, position: pairs!.length + 1 },
        ],
      };
      const ask = await patchTeamPairings(driver, ctx, 4, body);
      const block = expectBlock(ask, "TEAM_WITHDRAWN", true, { ack: true, payload: true });
      expect(block.reason).toContain("SG Altbach-23");
      expect((await teamRound(driver, ctx, 4)).teamPairings).toEqual([]);

      const res = await patchTeamPairings(driver, ctx, 4, body, "?ack=TEAM_WITHDRAWN");
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      ctx.accepted.push("TEAM_WITHDRAWN");
      expect((await rosters(driver, ctx)).find((x) => x.id === C("C23"))!.active).toBe(true);
      // The editor warns about the short team it seated (Club 63, one board), unless it has the bye.
      const warned = (res.body as { warnings: { teamId: string; missingBoards: number }[] }).warnings;
      expect(Object.fromEntries(warned.map((w) => [ctx.handleOf.get(w.teamId), w.missingBoards]))).toEqual(
        byeTeam === C("C63") ? {} : { C63: 1 },
      );
      const r4 = await expectRoundInvariants(driver, ctx, 4, { pairedTeams: field, absentTeams: [C("C50")] });
      expect(r4.teamPairings.every((m) => m.isManual)).toBe(true);
      expect(r4.teamPairings.map((m) => m.matchNumber)).toEqual(upTo(4));
      for (const m of r4.teamPairings) await expectForfeitShape(driver, ctx, m);
      await playRound(driver, ctx, 4, 401);
      expect((await teamRound(driver, ctx, 4)).status).toBe("COMPLETED");
      await expectRoundInvariants(driver, ctx, 4, { pairedTeams: field });
      await expectTables(driver, request, ctx, upTo(4));
    });

    await step("round 5 automatic after the round by hand — no rematch; a stuck match is force-completed", async () => {
      const res = await postRound(driver, ctx.tid);
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      const field = ["C06", "C40", "C13", "C24", "C63", "C18", "C23"].map(C);
      const r5 = await expectRoundInvariants(driver, ctx, 5, { pairedTeams: field, absentTeams: [C("C50")] });
      const met = await metPairs(driver, ctx, upTo(4));
      for (const m of r5.teamPairings) {
        if (m.awayTeamId) expect(met.has(pairKey(m.homeTeamId, m.awayTeamId)), `R5 rematch ${matchLabel(ctx, m)}`).toBe(false);
      }
      // Every match but one is played; one match's results never arrive.
      const games = r5.teamPairings.filter((m) => m.awayTeamId);
      const stuck = games[games.length - 1];
      await playRound(driver, ctx, 5, 501, (m) => m.id !== stuck.id);
      expect((await teamRound(driver, ctx, 5)).status).toBe("IN_PROGRESS");
      expectBlock(await postRound(driver, ctx.tid), "PREVIOUS_ROUND_INCOMPLETE", false);
      const ask = await forceComplete(driver, ctx.tid, 5);
      expectBlock(ask, "FORCE_COMPLETE_ROUND", true, { ack: true });
      const forced = await forceComplete(driver, ctx.tid, 5, { ack: ["FORCE_COMPLETE_ROUND"] });
      expect(forced.status, JSON.stringify(forced.body)).toBe(200);
      ctx.accepted.push("FORCE_COMPLETE_ROUND");
      const after = await expectRoundInvariants(driver, ctx, 5, { pairedTeams: field });
      expect(after.status).toBe("COMPLETED");
      const forcedMatch = after.teamPairings.find((m) => m.id === stuck.id)!;
      // The open games are double forfeits (0–0); a generated forfeit board keeps its point.
      for (const b of forcedMatch.boardPairings) {
        expect(b.result).toBe(b.blackPlayerId === null ? "WHITE_WIN_FORFEIT" : "DOUBLE_FORFEIT");
      }
      await expectTables(driver, request, ctx, upTo(5));
    });

    await step("round 6 (the last): the match order is stable across reloads and on the public pages; the tournament completes", async () => {
      const res = await postRound(driver, ctx.tid);
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      const a = await teamRound(driver, ctx, 6);
      const b = await teamRound(driver, ctx, 6);
      expect(a.teamPairings.map((m) => m.id)).toEqual(b.teamPairings.map((m) => m.id));
      expect(a.teamPairings.map((m) => m.matchNumber)).toEqual(upTo(a.teamPairings.length));
      const pub = await driver.rawRequest("GET", `/api/public/tournaments/${ctx.publicSlug}/pairings.json`);
      expect(pub.status).toBe(200);
      const pubIds = (pub.body as { data: { teamPairings: { id: string }[] } }).data.teamPairings.map((m) => m.id);
      expect(pubIds).toEqual(a.teamPairings.map((m) => m.id));
      const kiosk = await driver.rawRequest("GET", `/api/public/tournaments/${ctx.publicSlug}/snapshot/pairings`);
      expect((kiosk.body as { teamPairings: { id: string }[] }).teamPairings.map((m) => m.id)).toEqual(a.teamPairings.map((m) => m.id));

      await playRound(driver, ctx, 6, 601);
      await expectRoundInvariants(driver, ctx, 6, { pairedTeams: ["C06", "C40", "C13", "C24", "C63", "C18", "C23"].map(C) });
      const tour = (await driver.rawRequest("GET", T)).body as { status: string };
      expect(tour.status).toBe("COMPLETED");
      const more = await postRound(driver, ctx.tid);
      expect(more.status).toBe(409);
      expect((more.body as { code: string }).code).toBe("TOURNAMENT_COMPLETED");
    });

    await step("closing: every surface shows the same table; the sweep; the audit names the accepted blocks", async () => {
      for (const n of upTo(6)) await expectRoundInvariants(driver, ctx, n, { pairedTeams: [] });
      await expectTables(driver, request, ctx, upTo(6));
      await teamClosingSweep(driver, ctx, upTo(6), { expectedOverrides: ctx.accepted });
      t.expectNoServerErrors();
    });
  });

  // ─── RR_TEAM ──────────────────────────────────────────────────────────────

  test("RR_TEAM: seven rounds at once — a member withdrawn after the schedule, a withdrawn team's fixed matches, a stuck round, an extra round by hand", async ({
    driver: raw,
    request,
  }) => {
    test.setTimeout(1_200_000);
    const t = tracked(raw);
    const driver = t.driver;
    const ctx = await createDerivedTeamTournament(driver, "RR_TEAM", { rounds: 7, fields: FIELDS });
    const T = `/api/tournaments/${ctx.tid}`;
    const C = (h: string) => tid(ctx, h);
    const all = ["C06", "C40", "C13", "C23", "C24", "C63", "C50"];

    await step("the whole schedule: every team meets every other once, one bye each, short boards forfeited from the start", async () => {
      const r = await teamReadiness(driver, ctx);
      expect(noticeMap(ctx, r)).toEqual({ TEAM_SHORT_OF_BOARDS: { C24: 1, C63: 2, C50: 3 } });
      await sortTeams(driver, ctx);
      expect((await teamReadiness(driver, ctx)).ready).toBe(true);
      const res = await generateSchedule(driver, ctx);
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      expect((res.body as { roundNumber: number }[]).map((x) => x.roundNumber)).toEqual(upTo(7));
      const pairs = new Map<string, number>();
      const byes = new Map<string, number>();
      for (const n of upTo(7)) {
        const round = await expectRoundInvariants(driver, ctx, n, { pairedTeams: all.map(C) });
        expect(round.status).toBe("PAIRED");
        for (const m of round.teamPairings) {
          if (!m.awayTeamId) byes.set(m.homeTeamId, (byes.get(m.homeTeamId) ?? 0) + 1);
          else pairs.set(pairKey(m.homeTeamId, m.awayTeamId), (pairs.get(pairKey(m.homeTeamId, m.awayTeamId)) ?? 0) + 1);
          await expectForfeitShape(driver, ctx, m);
        }
      }
      expect(pairs.size).toBe(21);
      expect([...pairs.values()].every((c) => c === 1)).toBe(true);
      expect([...byes.values()].sort()).toEqual(Array(7).fill(1));
      // A second POST: the schedule exists — explained, nothing written.
      const again = await postRound(driver, ctx.tid);
      expect(again.status).toBe(409);
      expect((again.body as BlockedBody).block).toBeDefined();
      expect(await teamRound(driver, ctx, 7)).toBeDefined();
      expect((await driver.rawRequest("GET", `${T}/rounds/8`)).status).toBe(404);
    });

    await step("round 1; then Club 13's board 2 withdraws — the pre-built later rounds still seat the player (known open item)", async () => {
      await playRound(driver, ctx, 1, 1101);
      expect((await teamRound(driver, ctx, 1)).status).toBe("COMPLETED");
      const member = startingTeams()[2].members[1];
      await setPlayerActive(driver, ctx, member, false);
      const r = await teamReadiness(driver, ctx);
      expect(noticeMap(ctx, r).TEAM_SHORT_OF_BOARDS).toMatchObject({ C13: 1 });
      // docs/plans/arbiter-flexibility.md, "Generation side effects": a standard team
      // round robin builds every round's boards at schedule time.
      const r2 = await teamRound(driver, ctx, 2);
      const m13 = matchOf(r2, C("C13"))!;
      const seated = m13.boardPairings.flatMap((b) => [b.whitePlayerId, b.blackPlayerId]);
      expect(seated, "known: the withdrawn member still sits in round 2").toContain(pidOf(ctx, member));
      // The way out: the team pairing editor rebuilds the match from the active roster.
      if (m13.awayTeamId) {
        const res = await patchTeamPairings(driver, ctx, 2, {
          updates: [{ teamPairingId: m13.id, homeTeamId: m13.homeTeamId, awayTeamId: m13.awayTeamId }],
        });
        expect(res.status, JSON.stringify(res.body)).toBe(200);
        const rebuilt = matchOf(await teamRound(driver, ctx, 2), C("C13"))!;
        expect(rebuilt.boardPairings.flatMap((b) => [b.whitePlayerId, b.blackPlayerId])).not.toContain(pidOf(ctx, member));
        await expectForfeitShape(driver, ctx, rebuilt);
      }
      await expectRoundInvariants(driver, ctx, 2, { pairedTeams: all.map(C) });
      await playRound(driver, ctx, 2, 1102);
      expect((await teamRound(driver, ctx, 2)).status).toBe("COMPLETED");
      // The player is back for round 3 (the later rounds still seat them anyway).
      await setPlayerActive(driver, ctx, member, true);
      await expectTables(driver, request, ctx, [1, 2]);
    });

    await step("after round 2 Club 24 withdraws: its fixed matches stay in rounds 3 and 4 and are lost by forfeit", async () => {
      await setTeamActive(driver, ctx, "C24", false);
      for (const n of [3, 4]) {
        const round = await teamRound(driver, ctx, n);
        const m = matchOf(round, C("C24"));
        expect(m, `round ${n}: the schedule keeps the withdrawn team's fixture`).toBeDefined();
        if (m!.awayTeamId) await forfeitWithdrawn(n, m!);
        await playRound(driver, ctx, n, 1100 + n);
        expect((await teamRound(driver, ctx, n)).status).toBe("COMPLETED");
        await expectRoundInvariants(driver, ctx, n, { pairedTeams: all.map(C) });
      }
      // Club 24 came to every match of rounds 1-2 and to none after: its last match there is its
      // last appearance. A bye after it (round 2, 3 or 4) and its forfeited matches credit it
      // nothing (open issues A14).
      let lastCame = 0;
      for (const n of [1, 2]) if (matchOf(await teamRound(driver, ctx, n), C("C24"))?.awayTeamId) lastCame = n;
      await expectTables(driver, request, ctx, upTo(4), ["C24"], { C24: lastCame });
      // The club finds players again: reinstated for the rest of the schedule.
      await setTeamActive(driver, ctx, "C24", true);
    });

    /** Club 24 does not come: every board with players is the opponent's forfeit win. */
    async function forfeitWithdrawn(n: number, m: Match) {
      const opponent = m.homeTeamId === C("C24") ? m.awayTeamId : m.homeTeamId;
      const sides = await sideMap(driver, ctx);
      const forfeits = realBoards(m).map((b) => ({ boardPairingId: b.id, result: resultFor(b, opponent, sides, "forfeit") }));
      // A board the opponent could not staff was generated as Club 24's forfeit win; nobody of
      // Club 24 came either: the arbiter corrects it to a double forfeit (0–0) so the match
      // score is right. The standings do not depend on it: a generated forfeit win facing an
      // empty seat is no appearance (A14, review finding 1).
      const nobody = forfeitBoards(m)
        .filter((b) => sides.get(b.whitePlayerId) === C("C24"))
        .map((b) => ({ boardPairingId: b.id, result: "DOUBLE_FORFEIT" }));
      expect((await patchBoardResults(driver, ctx, n, [...forfeits, ...nobody])).status).toBe(200);
      const after = matchOf(await teamRound(driver, ctx, n), C("C24"))!;
      const c24Score = after.homeTeamId === C("C24") ? after.homeScore : after.awayScore;
      expect(c24Score, `round ${n}: the withdrawn team scores nothing`).toBe(0);
      // Every board with players goes to the opponent; its own generated forfeit wins stay.
      const oppBefore = m.homeTeamId === opponent ? m.homeScore : m.awayScore;
      expect(after.homeTeamId === opponent ? after.homeScore : after.awayScore).toBe(oppBefore + realBoards(m).length);
    }

    await step("round 5: Club 06's reserve comes in — the pre-built board keeps the old player until a lineup edit seats the reserve", async () => {
      const c06 = startingTeams()[0].members;
      await putMembers(driver, ctx, "C06", [c06[0], c06[1], c06[2], c06[4], c06[3], c06[5]]);
      const r5 = await teamRound(driver, ctx, 5);
      const m06 = matchOf(r5, C("C06"))!;
      if (m06.awayTeamId) {
        const sides = await sideMap(driver, ctx);
        const b4 = m06.boardPairings.find((b) => b.boardNumber === 4)!;
        const ownIsWhite = sides.get(b4.whitePlayerId) === C("C06");
        expect(ownIsWhite ? b4.whitePlayerId : b4.blackPlayerId).toBe(pidOf(ctx, c06[3]));
        // A generated forfeit board (the opponent short) has no black player: the lineup edit
        // needs both players, so the match is rebuilt in the team pairing editor instead
        // (arbiter-flexibility.md: "A late reserve is seated … by rebuilding the match").
        const res = b4.blackPlayerId === null
          ? await patchTeamPairings(driver, ctx, 5, {
              updates: [{ teamPairingId: m06.id, homeTeamId: m06.homeTeamId, awayTeamId: m06.awayTeamId }],
            })
          : await driver.rawRequest("PATCH", `${T}/rounds/5`, {
              boardPlayerUpdates: [
                {
                  boardPairingId: b4.id,
                  whitePlayerId: ownIsWhite ? pidOf(ctx, c06[4]) : b4.whitePlayerId,
                  blackPlayerId: ownIsWhite ? b4.blackPlayerId! : pidOf(ctx, c06[4]),
                },
              ],
            });
        expect(res.status, JSON.stringify(res.body)).toBe(200);
        const now = matchOf(await teamRound(driver, ctx, 5), C("C06"))!.boardPairings.find((b) => b.boardNumber === 4)!;
        expect([now.whitePlayerId, now.blackPlayerId]).toContain(pidOf(ctx, c06[4]));
      }
      await playRound(driver, ctx, 5, 1105);
      await expectRoundInvariants(driver, ctx, 5, { pairedTeams: all.map(C) });
    });

    await step("round 6 gets stuck: force-completed; round 7 completes the schedule", async () => {
      const r6 = await teamRound(driver, ctx, 6);
      const games = r6.teamPairings.filter((m) => m.awayTeamId);
      const stuck = games[0];
      await playRound(driver, ctx, 6, 1106, (m) => m.id !== stuck.id);
      expectBlock(await forceComplete(driver, ctx.tid, 6), "FORCE_COMPLETE_ROUND", true, { ack: true });
      const forced = await forceComplete(driver, ctx.tid, 6, { acknowledge: ["FORCE_COMPLETE_ROUND"] });
      expect(forced.status, JSON.stringify(forced.body)).toBe(200);
      ctx.accepted.push("FORCE_COMPLETE_ROUND");
      const after = await expectRoundInvariants(driver, ctx, 6, { pairedTeams: all.map(C) });
      for (const b of after.teamPairings.find((m) => m.id === stuck.id)!.boardPairings) {
        expect(b.result).toBe(b.blackPlayerId === null ? "WHITE_WIN_FORFEIT" : "DOUBLE_FORFEIT");
      }
      await playRound(driver, ctx, 7, 1107);
      await expectRoundInvariants(driver, ctx, 7, { pairedTeams: all.map(C) });
      expect(((await driver.rawRequest("GET", T)).body as { status: string }).status).toBe("COMPLETED");
      await expectTables(driver, request, ctx, upTo(7));
    });

    await step("a decider by hand after the schedule (round 8: the two leaders), counted in the standings", async () => {
      expectBlock(await postRound(driver, ctx.tid), "SCHEDULE_ALREADY_GENERATED", false);
      const created = await postRound(driver, ctx.tid, { manual: true, ack: ["TOURNAMENT_COMPLETED", "SCHEDULE_ALREADY_GENERATED"] });
      expect(created.status, JSON.stringify(created.body)).toBe(201);
      ctx.accepted.push("TOURNAMENT_COMPLETED", "SCHEDULE_ALREADY_GENERATED");
      const standings = (await driver.rawRequest("GET", `${T}/standings`)).body as { rows: { teamId: string }[] };
      const [first, second] = standings.rows;
      const res = await patchTeamPairings(driver, ctx, 8, { additions: [{ homeTeamId: first.teamId, awayTeamId: second.teamId }] });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      await expectRoundInvariants(driver, ctx, 8, { pairedTeams: [first.teamId, second.teamId] });
      await playRound(driver, ctx, 8, 1108);
      expect((await teamRound(driver, ctx, 8)).status).toBe("COMPLETED");
      await expectTables(driver, request, ctx, upTo(8));
    });

    await step("closing: the sweep, the audit names the accepted blocks", async () => {
      await teamClosingSweep(driver, ctx, upTo(8), { expectedOverrides: ctx.accepted });
      t.expectNoServerErrors();
    });
  });

  // ─── KNOCKOUT_TEAM ────────────────────────────────────────────────────────

  test("KNOCKOUT_TEAM: an emptied team keeps its slot and loses every board, a tied match, a withdrawn winner left out, a late team, the final by hand", async ({
    driver: raw,
  }) => {
    test.setTimeout(1_200_000);
    const t = tracked(raw);
    const driver = t.driver;
    const ctx = await createDerivedTeamTournament(driver, "KNOCKOUT_TEAM", { fields: FIELDS });
    const T = `/api/tournaments/${ctx.tid}`;
    const C = (h: string) => tid(ctx, h);
    const all = ["C06", "C40", "C13", "C23", "C24", "C63", "C50"];

    await step("before round 1 Club 50's only player withdraws: in a bracket the team stays, short of every board", async () => {
      await setPlayerActive(driver, ctx, startingTeams()[6].members[0], false);
      await sortTeams(driver, ctx);
      const r = await teamReadiness(driver, ctx);
      expect(r.ready).toBe(true);
      expect(noticeMap(ctx, r)).toEqual({ TEAM_SHORT_OF_BOARDS: { C24: 1, C63: 2, C50: 4 } });
    });

    let r1: TeamRound;
    await step("round 1: seven teams — the top seed's bye, Club 50 lost 0:4 at generation, the short teams' forfeits", async () => {
      const res = await postRound(driver, ctx.tid);
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      r1 = await expectRoundInvariants(driver, ctx, 1, { pairedTeams: all.map(C) });
      const bye = r1.teamPairings.filter((m) => !m.awayTeamId);
      expect(bye).toHaveLength(1);
      expect(bye[0].homeTeamId).toBe(C("C06"));
      expect(bye[0].boardPairings).toEqual([]);
      const m50 = matchOf(r1, C("C50"))!;
      expect(m50.boardPairings).toHaveLength(BOARDS);
      expect(m50.boardPairings.every((b) => b.blackPlayerId === null && b.result === "WHITE_WIN_FORFEIT")).toBe(true);
      expect(m50.homeTeamId === C("C50") ? [m50.homeScore, m50.awayScore] : [m50.awayScore, m50.homeScore]).toEqual([0, BOARDS]);
      for (const m of r1.teamPairings) await expectForfeitShape(driver, ctx, m);
    });

    let tiedSlot = 0;
    await step("round 1 results: Club 24 (short one board) holds its opponent level → KO_MATCH_TIED → the arbiter names the winner", async () => {
      const sides = await sideMap(driver, ctx);
      const m24 = matchOf(r1, C("C24"))!;
      const opp = m24.homeTeamId === C("C24") ? m24.awayTeamId! : m24.homeTeamId;
      const real = realBoards(m24);
      // A level score: each side ends on half the boards; the forfeit points already count.
      const own = (x: Match, team: string) => (x.homeTeamId === team ? x.homeScore : x.awayScore);
      const need = m24.boardPairings.length / 2 - own(m24, C("C24"));
      const wins = Math.floor(need);
      const level = real.map((b, i) => ({
        boardPairingId: b.id,
        result: i < wins ? resultFor(b, C("C24"), sides) : i === wins && need > wins ? "DRAW" : resultFor(b, opp, sides),
      }));
      expect((await patchBoardResults(driver, ctx, 1, level)).status).toBe(200);
      await playRound(driver, ctx, 1, 2101, (m) => m.id !== m24.id);
      const done = await teamRound(driver, ctx, 1);
      expect(done.status).toBe("COMPLETED");
      const tied = matchOf(done, C("C24"))!;
      expect(tied.homeScore).toBe(tied.awayScore);
      tiedSlot = tied.koBracketSlot!;

      // Further level matches (rating results can be level too) are resolved for the home team.
      const res = await postRound(driver, ctx.tid);
      const block = expectBlock(res, "KO_MATCH_TIED", false, { payload: true });
      expect(block.workarounds.map((w) => w.id)).toEqual(["resolveTiedMatch", "pairManually"]);
      const tiedSlots = (res.body as { tiedMatches: { slotNumber: number }[] }).tiedMatches.map((x) => x.slotNumber);
      expect(tiedSlots).toContain(tiedSlot);
      const wrong = await driver.rawRequest("POST", `${T}/rounds/1/resolve-tied-match`, { slotNumber: tiedSlot, winnerId: C("C06") });
      expect(wrong.status, "a team not in the match cannot be named").toBe(400);
      for (const slot of tiedSlots) {
        const m = done.teamPairings.find((x) => x.koBracketSlot === slot)!;
        const winner = slot === tiedSlot ? C("C24") : m.homeTeamId;
        const ok = await driver.rawRequest("POST", `${T}/rounds/1/resolve-tied-match`, { slotNumber: slot, winnerId: winner });
        expect(ok.status, JSON.stringify(ok.body)).toBe(200);
      }
    });

    await step("a late club before round 2: added, not paired (LATE_ENTRY_NOT_PAIRED); missed-round byes do not apply", async () => {
      const late = lateTeam();
      const withByes = await driver.rawRequest("POST", `${T}/teams`, {
        name: late.name,
        shortName: late.shortName,
        missedRounds: [{ roundNumber: 1, result: "BYE" }],
      });
      expect(withByes.status, JSON.stringify(withByes.body)).toBe(400);
      const created = await addPlannedTeam(driver, ctx, late);
      const notice = (created.body as { notice: { code: string; overridable: boolean; workarounds: { id: string }[] } | null }).notice;
      expect(notice?.code).toBe("LATE_ENTRY_NOT_PAIRED");
      expect(notice?.overridable).toBe(false);
      expect(notice?.workarounds.map((w) => w.id)).toContain("createRoundByHand");
    });

    let r2: TeamRound;
    let xId = "";
    await step("round 2: a round 1 winner withdraws — it is not paired, its round-2 opponent advances by a bye", async () => {
      const done = await teamRound(driver, ctx, 1);
      // The team that beat the empty Club 50 4:0 withdraws after round 1.
      const m50 = matchOf(done, C("C50"))!;
      xId = m50.homeTeamId === C("C50") ? m50.awayTeamId! : m50.homeTeamId;
      const xHandle = ctx.handleOf.get(xId)!;
      await setTeamActive(driver, ctx, xHandle, false);
      const res = await postRound(driver, ctx.tid);
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      r2 = await teamRound(driver, ctx, 2);
      const winners = [C("C06"), xId, C("C24")];
      for (const m of done.teamPairings) {
        if (!m.awayTeamId || m.koBracketSlot === tiedSlot || m.id === m50.id) continue;
        winners.push(m.homeScore > m.awayScore ? m.homeTeamId : m.awayScore > m.homeScore ? m.awayTeamId : m.homeTeamId);
      }
      const losers = [...all.map(C), C("C18")].filter((x) => !winners.includes(x));
      // altbach-day FINDING-07: a withdrawn team is left out of the next
      // bracket round (knockout-team.ts); the team of its slot advances by a bye.
      const paired = winners.filter((x) => x !== xId);
      await expectRoundInvariants(driver, ctx, 2, { pairedTeams: paired, absentTeams: [...losers, xId] });
      expect(r2.teamPairings).toHaveLength(2);
      expect(matchOf(r2, xId), "the withdrawn team is not paired").toBeUndefined();
      const byes = r2.teamPairings.filter((m) => !m.awayTeamId);
      expect(byes).toHaveLength(1);
      expect(byes[0].boardPairings).toEqual([]);
      const opp = byes[0].homeTeamId;
      expect(paired).toContain(opp);
      await playRound(driver, ctx, 2, 2102);
      // A level second semi-final goes to its home team.
      const after = await teamRound(driver, ctx, 2);
      for (const m of after.teamPairings) {
        if (m.awayTeamId && m.homeScore === m.awayScore) {
          const ok = await driver.rawRequest("POST", `${T}/rounds/2/resolve-tied-match`, { slotNumber: m.koBracketSlot, winnerId: m.homeTeamId });
          expect(ok.status).toBe(200);
        }
      }
      expect(after.status).toBe("COMPLETED");
      await expectRoundInvariants(driver, ctx, 2, { pairedTeams: paired });
    });

    await step("the final by hand, then the automatic step crowns the winner; deleting teams afterwards", async () => {
      const done = await teamRound(driver, ctx, 2);
      const resolutions = (done as unknown as { koManualResolutions: { slotNumber: number; winnerId: string }[] | null }).koManualResolutions ?? [];
      const winnerOf = (m: Match) =>
        !m.awayTeamId
          ? m.homeTeamId
          : (resolutions.find((x) => x.slotNumber === m.koBracketSlot)?.winnerId ??
            (m.homeScore > m.awayScore ? m.homeTeamId : m.awayTeamId));
      const finalists = done.teamPairings.map(winnerOf);
      expect(finalists).not.toContain(xId);
      const manual = await postRound(driver, ctx.tid, { manual: true });
      expect(manual.status, JSON.stringify(manual.body)).toBe(201);
      expect(manual.body).toMatchObject({ roundNumber: 3, koBracketType: "WINNER" });
      // Seating the withdrawn team in the final would need TEAM_WITHDRAWN: the arbiter seats the real finalists.
      const seatWithdrawn = await patchTeamPairings(driver, ctx, 3, { additions: [{ homeTeamId: finalists[0], awayTeamId: xId }] });
      expectBlock(seatWithdrawn, "TEAM_WITHDRAWN", true, { ack: true });
      const filled = await patchTeamPairings(driver, ctx, 3, { additions: [{ homeTeamId: finalists[0], awayTeamId: finalists[1], position: 1 }] });
      expect(filled.status, JSON.stringify(filled.body)).toBe(200);
      const fin = await expectRoundInvariants(driver, ctx, 3, { pairedTeams: finalists });
      expect(fin.teamPairings.map((m) => m.koBracketSlot)).toEqual([1]);
      // The final must have a winner: the home team wins board 1, the rest by rating, a level score goes to the home team.
      const sides = await sideMap(driver, ctx);
      const final = fin.teamPairings[0];
      const [b1, ...rest] = realBoards(final);
      const results = [
        { boardPairingId: b1.id, result: resultFor(b1, final.homeTeamId, sides) },
        ...ratingBoardResults(ctx, [{ ...final, boardPairings: rest }], 2103),
      ];
      expect((await patchBoardResults(driver, ctx, 3, results)).status).toBe(200);
      const decided = await teamRound(driver, ctx, 3);
      const fm = decided.teamPairings[0];
      if (fm.homeScore === fm.awayScore) {
        expect((await driver.rawRequest("POST", `${T}/rounds/3/resolve-tied-match`, { slotNumber: fm.koBracketSlot, winnerId: fm.homeTeamId })).status).toBe(200);
      }
      const champion = fm.homeScore >= fm.awayScore ? fm.homeTeamId : fm.awayTeamId!;
      const crown = await postRound(driver, ctx.tid);
      expect(crown.status, JSON.stringify(crown.body)).toBe(200);
      expect(((await driver.rawRequest("GET", T)).body as { status: string }).status).toBe("COMPLETED");
      const standings = (await driver.rawRequest("GET", `${T}/standings`)).body as { entries: { rank: number; playerId: string }[] };
      expect(standings.entries[0]).toMatchObject({ rank: 1, playerId: champion });
      // The public standings.json / kiosk of a single-stage team bracket are a
      // score table (known: open-issues-after-refactoring.md A2 — "printed as a
      // Swiss-style score table"); recorded, not asserted.
      const pub = (await driver.rawRequest("GET", `/api/public/tournaments/${ctx.publicSlug}/standings.json`)).body as {
        data: { variant: string; rows?: { teamId: string; rank: number }[] };
      };
      test.info().annotations.push({
        type: "ko-public-standings",
        description: JSON.stringify({ variant: pub.data.variant, first: pub.data.rows?.[0], champion }),
      });
      // The late club never played: deleted. The withdrawn team played: refused, withdrawing offered.
      expect((await driver.rawRequest("DELETE", `${T}/teams/${C("C18")}`)).status).toBe(200);
      expectBlock(await driver.rawRequest("DELETE", `${T}/teams/${xId}`), "DELETE_TEAM_WITH_GAMES", false);
    });

    await step("closing: the sweep", async () => {
      await teamClosingSweep(driver, ctx, upTo(3));
      t.expectNoServerErrors();
    });
  });
});

// ─── Conversions, test copy ─────────────────────────────────────────────────

test.describe("Altbach derived team event — conversions and rehearsal", () => {
  test("conversions mid-event: SWISS_TEAM → RR_TEAM → SWISS_TEAM → an appended KNOCKOUT_TEAM stage (cut 4)", async ({
    driver: raw,
    request,
  }) => {
    test.setTimeout(1_200_000);
    const t = tracked(raw);
    const driver = t.driver;
    const ctx = await createDerivedTeamTournament(driver, "SWISS_TEAM", { rounds: 3, fields: FIELDS });
    const T = `/api/tournaments/${ctx.tid}`;
    const all = startingTeams().map((p) => tid(ctx, p.handle));
    const convert = (targetType: string, extra: Record<string, unknown>) =>
      driver.rawRequest("PUT", T, { action: "convertType", targetType, ...extra });
    /** Each team at most once in the round; no pair repeats one of `before`. */
    const expectNoDoubleNoRematch = async (n: number, before: number[]) => {
      const round = await expectRoundInvariants(driver, ctx, n, { pairedTeams: [] });
      const seen = round.teamPairings.flatMap((m) => [m.homeTeamId, ...(m.awayTeamId ? [m.awayTeamId] : [])]);
      expect(new Set(seen).size, `R${n}: no team twice`).toBe(seen.length);
      const met = await metPairs(driver, ctx, before);
      for (const m of round.teamPairings) {
        if (m.awayTeamId) expect(met.has(pairKey(m.homeTeamId, m.awayTeamId)), `R${n} rematch ${matchLabel(ctx, m)}`).toBe(false);
      }
      return round;
    };

    await step("two Swiss team rounds with the short teams", async () => {
      await sortTeams(driver, ctx);
      for (const n of [1, 2]) {
        expect((await postRound(driver, ctx.tid)).status).toBe(201);
        await expectRoundInvariants(driver, ctx, n, { pairedTeams: all });
        await playRound(driver, ctx, n, 3100 + n);
      }
    });

    await step("→ RR_TEAM after two rounds: CONVERT_AFTER_ROUNDS, then round 3 pre-filled with teams that have not met", async () => {
      const ask = await convert("RR_TEAM", { totalRounds: 5 });
      expectBlock(ask, "CONVERT_AFTER_ROUNDS", true, { ack: true });
      expect((ask.body as { conversion: { keptRounds: number[] } }).conversion.keptRounds).toEqual([1, 2]);
      const res = await convert("RR_TEAM", { totalRounds: 5, acknowledge: ["CONVERT_AFTER_ROUNDS"] });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      ctx.accepted.push("CONVERT_AFTER_ROUNDS");
      expect(((await driver.rawRequest("GET", T)).body as { type: string }).type).toBe("RR_TEAM");
      const r3 = await postRound(driver, ctx.tid);
      expect(r3.status, JSON.stringify(r3.body)).toBe(201);
      const round = await expectNoDoubleNoRematch(3, [1, 2]);
      expect(round.teamPairings.filter((m) => m.awayTeamId).length).toBeGreaterThan(0);
      for (const m of round.teamPairings) await expectForfeitShape(driver, ctx, m);
      // Under way, a conversion is refused.
      await playRound(driver, ctx, 3, 3103, (m) => m.id === round.teamPairings.find((x) => x.awayTeamId)!.id);
      const busy = await convert("SWISS_TEAM", { totalRounds: 5, acknowledge: ["CONVERT_AFTER_ROUNDS"] });
      expectBlock(busy, "CONVERT_ROUND_IN_PROGRESS", false);
      await playRound(driver, ctx, 3, 3113);
      expect((await teamRound(driver, ctx, 3)).status).toBe("COMPLETED");
    });

    await step("→ SWISS_TEAM in place: round 4 by the engine over the mixed history, no rematch", async () => {
      const res = await convert("SWISS_TEAM", { totalRounds: 5, acknowledge: ["CONVERT_AFTER_ROUNDS"] });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      const r4 = await postRound(driver, ctx.tid);
      expect(r4.status, JSON.stringify(r4.body)).toBe(201);
      await expectNoDoubleNoRematch(4, [1, 2, 3]);
      await expectRoundInvariants(driver, ctx, 4, { pairedTeams: all });
      await playRound(driver, ctx, 4, 3104);
      await expectTables(driver, request, ctx, upTo(4));
    });

    await step("→ KNOCKOUT_TEAM with a cut of 4: an appended stage, the semi-finals from the standings, the final, the champion", async () => {
      const table = ((await driver.rawRequest("GET", `${T}/standings`)).body as { rows: { teamId: string; rank: number }[] }).rows;
      const res = await convert("KNOCKOUT_TEAM", { cutSize: 4, acknowledge: ["CONVERT_AFTER_ROUNDS"] });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      const conversion = (res.body as { conversion: { mode: string; transitionPending?: boolean } }).conversion;
      expect(conversion.mode).toBe("append-stage");
      const stages = (await driver.rawRequest("GET", `${T}/stages`)).body as { stages: { id: string; pairingSystem: string; status: string }[] };
      expect(stages.stages.map((s) => s.pairingSystem)).toEqual(["SWISS_TEAM", "KNOCKOUT_TEAM"]);
      if (conversion.transitionPending) await closeStage(request, ctx.tid, stages.stages[0].id);
      const r5 = await postRound(driver, ctx.tid);
      expect(r5.status, JSON.stringify(r5.body)).toBe(201);
      const semis = await teamRound(driver, ctx, 5);
      const seated = semis.teamPairings.flatMap((m) => [m.homeTeamId, m.awayTeamId]);
      expect(semis.teamPairings).toHaveLength(2);
      expect(new Set(seated).size).toBe(4);
      if (!conversion.transitionPending && table[3].rank !== table[4].rank) {
        expect([...seated].sort()).toEqual(table.slice(0, 4).map((r) => r.teamId).sort());
      }
      for (let n = 5; n <= 6; n++) {
        await playRound(driver, ctx, n, 3100 + n);
        const done = await teamRound(driver, ctx, n);
        for (const m of done.teamPairings) {
          if (m.awayTeamId && m.homeScore === m.awayScore) {
            const ok = await driver.rawRequest("POST", `${T}/rounds/${n}/resolve-tied-match`, {
              slotNumber: m.koBracketSlot,
              winnerId: m.homeTeamId,
            });
            expect(ok.status).toBe(200);
          }
        }
        const next = await postRound(driver, ctx.tid);
        expect([200, 201], JSON.stringify(next.body)).toContain(next.status);
      }
      expect(((await driver.rawRequest("GET", T)).body as { status: string }).status).toBe("COMPLETED");
      const final = await driver.rawRequest("GET", `${T}/standings?view=final`);
      expect(final.status).toBe(200);
      // A conversion after the knockout stage is refused, explained.
      const late = await convert("RR_TEAM", { totalRounds: 9, acknowledge: ["CONVERT_AFTER_ROUNDS"] });
      expect(late.status).toBe(409);
      expect((late.body as BlockedBody).block).toBeDefined();
    });

    await step("closing: the sweep, the audit names every accepted conversion", async () => {
      await teamClosingSweep(driver, ctx, upTo(6), { expectedOverrides: ctx.accepted });
      t.expectNoServerErrors();
    });
  });

  test("rehearsal: a test copy of the Swiss team event with its short teams, played to its end; the original is untouched", async ({
    driver: raw,
    request,
  }) => {
    test.setTimeout(1_200_000);
    const t = tracked(raw);
    const driver = t.driver;
    const ctx = await createDerivedTeamTournament(driver, "SWISS_TEAM", { rounds: 5, fields: FIELDS });
    await sortTeams(driver, ctx);
    for (const n of [1, 2]) {
      expect((await postRound(driver, ctx.tid)).status).toBe(201);
      await playRound(driver, ctx, n, 4100 + n);
    }
    await setPlayerActive(driver, ctx, startingTeams()[6].members[0], false);
    const before = await teamStandingsSurfaces(driver, ctx);

    let copy: TeamCtx;
    await step("test copy with rounds: same teams, rosters, rounds and table", async () => {
      const copyId = await testCopyWithRounds(driver, ctx.tid);
      copy = await copyContext(driver, ctx, copyId);
      expect([...copy.teamId.keys()].sort()).toEqual([...ctx.teamId.keys()].sort());
      for (const n of [1, 2]) {
        const shape = (c: TeamCtx, r: TeamRound) =>
          r.teamPairings.map((m) => [matchLabel(c, m), m.homeScore, m.awayScore, m.boardPairings.map((x) => x.result)]);
        expect(shape(copy, await teamRound(driver, copy, n))).toEqual(shape(ctx, await teamRound(driver, ctx, n)));
      }
      expectBlock(await fillRandom(driver, ctx.tid, 2), "FILL_RANDOM_NOT_TEST_COPY", false);
    });

    await step("play the copy to its end with random results: the forfeit boards are kept, the empty team is never paired", async () => {
      const end = await playToTheEnd(driver, copy.tid);
      expect(end.status).toBe(409);
      expect((end.body as { code: string }).code).toBe("TOURNAMENT_COMPLETED");
      const paired = ["C06", "C40", "C13", "C23", "C24", "C63"].map((h) => tid(copy, h));
      for (const n of upTo(5)) {
        await expectRoundInvariants(driver, copy, n, n <= 2 ? { pairedTeams: [] } : { pairedTeams: paired, absentTeams: [tid(copy, "C50")] });
      }
      // A test copy is never public (TEST_COPY_NOT_PUBLIC): the arbiter standings only.
      await expectTeamStandings(driver, copy, await expectedTeamTable(driver, copy, upTo(5), SCORING), [], { arbiterOnly: true });
    });

    await step("the original is untouched", async () => {
      expect((await driver.rawRequest("GET", `/api/tournaments/${ctx.tid}/rounds/3`)).status).toBe(404);
      expect(await teamStandingsSurfaces(driver, ctx)).toEqual(before);
      await expectTables(driver, request, ctx, [1, 2]);
      t.expectNoServerErrors();
    });
  });
});

// ─── Pinned findings ────────────────────────────────────────────────────────

test.describe("Altbach derived team event — findings", () => {
  // S06-1 (fixed, altbach-day FINDING-16): `matchPointsForBye` had no field
  // in the create / settings schemas, so a team bye stayed at 0 match points
  // while the Swiss team engine counted it as a win. Now create, the settings
  // PUT and both forms set it, limited to the values the scoring system has (a
  // lost, drawn or won match; 0..boards under 1-½-0), and the standings and
  // the engine count the same outcome (src/lib/team/bye-points.ts).
  test("S06-1 (fixed): matchPointsForBye is set at create and in the settings, limited to the scoring system's outcomes, and a team bye scores it", async ({
    driver,
  }) => {
    test.setTimeout(300_000);
    const ctx = await createDerivedTeamTournament(driver, "SWISS_TEAM", { rounds: 3, fields: { ...FIELDS, matchPointsForBye: 2 } });
    const T = `/api/tournaments/${ctx.tid}`;
    const created = (await driver.rawRequest("GET", T)).body as Record<string, unknown>;
    expect(created.matchPointsForBye, "create with matchPointsForBye: 2").toBe(2);
    const keep = [
      "name", "type", "visibility", "timeControlType", "rounds", "sortingDisplay", "colorForHome",
      "pairingsAccordingTo", "ratedFide", "ratedNational", "pointsForBye", "pointsForRequestedBye", "boardCount",
      "unratedHandling",
    ];
    const body: Record<string, unknown> = {};
    for (const k of keep) if (created[k] !== null && created[k] !== undefined) body[k] = created[k];
    // A drawn match under 2-1-0: accepted.
    const put = await driver.rawRequest("PUT", T, { ...body, matchPointsForBye: 1 });
    expect(put.status, JSON.stringify(put.body)).toBe(200);
    expect(((await driver.rawRequest("GET", T)).body as { matchPointsForBye: number }).matchPointsForBye).toBe(1);
    // 3 is no outcome under 2-1-0: refused, with the field named.
    const bad = await driver.rawRequest("PUT", T, { ...body, matchPointsForBye: 3 });
    expect(bad.status, JSON.stringify(bad.body)).toBe(400);
    expect(JSON.stringify((bad.body as { details?: unknown }).details)).toContain("matchPointsForBye");
    // Back to a won match; round 1 of the seven teams has a bye worth it.
    expect((await driver.rawRequest("PUT", T, { ...body, matchPointsForBye: 2 })).status).toBe(200);
    await sortTeams(driver, ctx);
    expect((await postRound(driver, ctx.tid)).status).toBe(201);
    const bye = (await teamRound(driver, ctx, 1)).teamPairings.find((m) => m.awayTeamId === null)!;
    expect(bye, "seven teams: a bye in round 1").toBeDefined();
    await playRound(driver, ctx, 1, 161);
    const arbiter = (await teamStandingsSurfaces(driver, ctx, { arbiterOnly: true })).arbiter;
    const row = arbiter.find((r) => r.teamId === bye.homeTeamId)!;
    test.info().annotations.push({ type: "S06-1", description: JSON.stringify({ bye: ctx.handleOf.get(bye.homeTeamId), mp: row.matchPoints }) });
    expect(row.matchPoints, "the bye team's match points").toBe(2);
  });

  // S06-2 (fixed, altbach-day FINDING-17): KNOCKOUT_TEAM + DOUBLE_ELIMINATION
  // was accepted at create (and offered by the form, open-issues F8), readiness
  // said ready, and generation answered a bare 400. Now the create and the
  // settings refuse it, the form offers single elimination only, and a
  // tournament stored with it before meets the explained block
  // KO_TEAM_DOUBLE_ELIMINATION in readiness and at generation (by hand too);
  // the way out is the settings, which then store single elimination.
  test("S06-2 (fixed): KNOCKOUT_TEAM double elimination — refused at create and in the settings; stored before, an explained block readiness shows too", async ({
    driver,
  }) => {
    test.setTimeout(300_000);
    const refused = await driver.rawRequest("POST", "/api/tournaments", {
      ...new TournamentBuilder().withName(`KO team double ${uniqueId()}`).knockoutTeam(BOARDS).withRounds(3).build(),
      ...FIELDS,
      koBracketFormat: "DOUBLE_ELIMINATION",
    });
    expect(refused.status, JSON.stringify(refused.body)).toBe(400);
    expect(JSON.stringify((refused.body as { details?: unknown }).details)).toContain("koBracketFormat");

    const ctx = await createDerivedTeamTournament(driver, "KNOCKOUT_TEAM", { fields: FIELDS });
    const T = `/api/tournaments/${ctx.tid}`;
    const created = (await driver.rawRequest("GET", T)).body as Record<string, unknown>;
    expect(created.koBracketFormat).toBe("SINGLE_ELIMINATION");
    const keep = [
      "name", "type", "visibility", "timeControlType", "rounds", "sortingDisplay", "colorForHome",
      "pairingsAccordingTo", "ratedFide", "ratedNational", "pointsForBye", "pointsForRequestedBye", "boardCount",
      "unratedHandling", "koSeedingMethod", "koGamesPerMatch",
    ];
    const body: Record<string, unknown> = {};
    for (const k of keep) if (created[k] !== null && created[k] !== undefined) body[k] = created[k];
    const put = await driver.rawRequest("PUT", T, { ...body, koBracketFormat: "DOUBLE_ELIMINATION" });
    expect(put.status, JSON.stringify(put.body)).toBe(400);

    // Stored before the refusal: explained everywhere, nothing written.
    await setTeamOptionDirect(ctx.tid, { koBracketFormat: "DOUBLE_ELIMINATION" });
    await sortTeams(driver, ctx);
    const ready = await teamReadiness(driver, ctx);
    expect(ready.ready).toBe(false);
    expect(ready.blocks.map((b) => b.code)).toEqual(["KO_TEAM_DOUBLE_ELIMINATION"]);
    const res = expectBlocked(await postRound(driver, ctx.tid), "KO_TEAM_DOUBLE_ELIMINATION", false);
    expect(res.block.workarounds.map((w) => w.id)).toEqual(["openSettings"]);
    expectBlocked(await postRound(driver, ctx.tid, { manual: true }), "KO_TEAM_DOUBLE_ELIMINATION", false);
    test.info().annotations.push({ type: "S06-2", description: JSON.stringify({ ready: ready.ready, blocks: ready.blocks.map((b) => b.code), reason: res.block.reason }) });

    // The way out: the settings store single elimination, round 1 is paired.
    const fixed = await driver.rawRequest("PUT", T, { ...body, koBracketFormat: "SINGLE_ELIMINATION" });
    expect(fixed.status, JSON.stringify(fixed.body)).toBe(200);
    expect((await teamReadiness(driver, ctx)).blocks.map((b) => b.code)).not.toContain("KO_TEAM_DOUBLE_ELIMINATION");
    expect((await postRound(driver, ctx.tid)).status).toBe(201);
  });

  // S06-3 (fixed, altbach-day FINDING-15): the match score of a team match was
  // recomputed from the CURRENT rosters on every board-result entry, so a
  // roster edit after a board was played (a player moved to another team, or
  // taken off the roster) gave that board's point to the other team on the
  // next entry in the match. Now every board records the side its white
  // player sat for when it was seated (`BoardPairing.whiteIsHome`), and the
  // score, the lineup check, the pairing view, fill-random and the board
  // performance read that side. Real case: the arbiter fixes a roster mix-up
  // between two clubs during round 1, then enters the next board.
  test("S06-3 (fixed): a roster change after a played board keeps that board's point with the team it was played for", async ({
    driver,
  }) => {
    test.setTimeout(300_000);
    const four = startingTeams().filter((p) => ["C06", "C40", "C13", "C23"].includes(p.handle));
    const ctx = await createDerivedTeamTournament(driver, "SWISS_TEAM", { rounds: 3, fields: FIELDS, teams: four });
    await sortTeams(driver, ctx);
    expect((await postRound(driver, ctx.tid)).status).toBe(201);
    const r1 = await teamRound(driver, ctx, 1);
    const m = r1.teamPairings[0];
    const sidesAtPairing = await sideMap(driver, ctx);
    const [b1, b2] = realBoards(m);
    // Board 1: the home player wins.
    const win = await patchBoardResults(driver, ctx, 1, [{ boardPairingId: b1.id, result: resultFor(b1, m.homeTeamId, sidesAtPairing) }]);
    expect(win.status).toBe(200);
    // The arbiter takes the home player of board 1 off the home roster.
    const homeHandle = ctx.handleOf.get(m.homeTeamId)!;
    const homePlayer = sidesAtPairing.get(b1.whitePlayerId) === m.homeTeamId ? b1.whitePlayerId : b1.blackPlayerId!;
    const roster = four.find((p) => p.handle === homeHandle)!.members.filter((k) => k !== ctx.personOf.get(homePlayer));
    expect((await putMembersRaw(driver, ctx, homeHandle, roster)).status).toBe(200);
    // Board 2 is a draw.
    expect((await patchBoardResults(driver, ctx, 1, [{ boardPairingId: b2.id, result: "DRAW" }])).status).toBe(200);
    const now = (await teamRound(driver, ctx, 1)).teamPairings.find((x) => x.id === m.id)!;
    test.info().annotations.push({ type: "S06-3", description: JSON.stringify({ home: now.homeScore, away: now.awayScore }) });
    // Board points as the boards were played: home 1 + ½, away ½.
    expect({ home: now.homeScore, away: now.awayScore }).toEqual({ home: 1.5, away: 0.5 });
  });

  // S06-4 (fixed, altbach-day FINDING-18): the form offered every round-robin
  // mode for RR_TEAM, the create stored it, and the team generator — which
  // knows only standard and manual — silently paired a standard schedule for
  // "simultaneous" / "scheveningen". Now the create and the settings refuse
  // those modes for RR_TEAM, the forms offer standard and manual only, and a
  // tournament stored with one before meets the explained block
  // RR_TEAM_MODE_UNSUPPORTED (readiness and generation; ways out: the
  // settings, a round by hand).
  test("S06-4 (fixed): RR_TEAM refuses the simultaneous / Scheveningen modes; stored before, an explained block instead of a standard schedule", async ({ driver }) => {
    test.setTimeout(300_000);
    for (const rrMode of ["simultaneous", "scheveningen"]) {
      const refused = await driver.rawRequest("POST", "/api/tournaments", {
        ...new TournamentBuilder().withName(`RR team ${rrMode} ${uniqueId()}`).rrTeam(BOARDS).withRounds(7).build(),
        ...FIELDS,
        rrMode,
      });
      expect(refused.status, `${rrMode}: ${JSON.stringify(refused.body)}`).toBe(400);
      expect(JSON.stringify((refused.body as { details?: unknown }).details)).toContain("rrMode");
    }

    const ctx = await createDerivedTeamTournament(driver, "RR_TEAM", { fields: FIELDS });
    await sortTeams(driver, ctx);
    await setTeamOptionDirect(ctx.tid, { rrMode: "simultaneous" });
    const ready = await teamReadiness(driver, ctx);
    expect(ready.ready).toBe(false);
    expect(ready.blocks.map((b) => b.code)).toEqual(["RR_TEAM_MODE_UNSUPPORTED"]);
    const res = expectBlocked(await generateSchedule(driver, ctx), "RR_TEAM_MODE_UNSUPPORTED", false);
    expect(res.block.workarounds.map((w) => w.id)).toEqual(["openSettings", "pairManually"]);
    const after = await teamReadiness(driver, ctx);
    test.info().annotations.push({ type: "S06-4", description: JSON.stringify({ blocks: ready.blocks.map((b) => b.code), next: after.nextRoundNumber }) });
    expect(after.nextRoundNumber, "no schedule paired in another mode").toBe(1);
  });

  // S06-5 (fixed, altbach-day FINDING-19): generating a team round robin's
  // schedule wrote every row with its own `create` in one interactive
  // transaction with Prisma's default 5 s timeout; on the shared dev server
  // under load it expired (500 P2028, dev log of 2026-11-30). Load-dependent,
  // so it was a `test.fixme`. Now the rows are written in batches
  // (`writePlannedRows`: one `createMany` each for matches and boards) under
  // an explicit limit (src/lib/tx-policy.ts). Deterministic form: a schedule
  // far larger than Altbach's — 20 teams × 8 boards, 19 rounds, 190 matches,
  // 1 520 boards (160 players, inside the in-tournament bound) — is written
  // in one request, with no 5xx.
  test("S06-5 (fixed): a large team round-robin schedule (20 teams × 8 boards, 1 520 boards) is written in one request", async ({ driver: raw }) => {
    test.setTimeout(300_000);
    const t = tracked(raw);
    const driver = t.driver;
    const teams = 20;
    const boards = 8;
    const created = await driver.createTournament(new TournamentBuilder().rrTeam(boards).withRounds(teams - 1).withName(`Big RR team ${uniqueId()}`).build());
    await driver.addPlayersBulk(created.id, generatePlayers(teams * boards));
    const players = (await driver.getPlayers(created.id)).sort((a, b) => a.startingRank - b.startingRank);
    for (const team of generateTeams(teams, boards, players)) {
      const row = await driver.createTeam(created.id, { name: team.name, shortName: team.shortName });
      await driver.assignMembers(created.id, row.id, team.memberAssignments);
    }
    const t0 = Date.now();
    const res = await postRound(driver, created.id, { ack: ["PARTICIPANTS_NOT_SORTED"] });
    test.info().annotations.push({ type: "S06-5", description: `${res.status} in ${Date.now() - t0} ms` });
    expect(res.status, JSON.stringify(res.body).slice(0, 300)).toBe(201);
    expect((res.body as { roundNumber: number }[]).map((r) => r.roundNumber)).toEqual(upTo(teams - 1));
    for (const n of [1, teams - 1]) {
      const round = (await driver.rawRequest("GET", `/api/tournaments/${created.id}/rounds/${n}`)).body as {
        teamPairings: { matchNumber: number; boardPairings: unknown[] }[];
      };
      expect(round.teamPairings.map((m) => m.matchNumber)).toEqual(upTo(teams / 2));
      expect(round.teamPairings.every((m) => m.boardPairings.length === boards)).toBe(true);
    }
    expect(t.serverErrors(), "requests answered ≥ 500").toEqual([]);
  });

  // F-A1 (follow-up of FINDING-11): `POST …/teams` read the highest team
  // starting rank before its transaction, so two teams entered at the same
  // moment took the same number. Both team routes (add, team registration
  // approval) now read it under the Tournament row (nextTeamStartingRank,
  // src/lib/starting-rank.ts).
  test("F-A1: two teams entered at the same moment get two starting ranks", async ({ driver: raw }) => {
    test.setTimeout(180_000);
    const t = tracked(raw);
    const driver = t.driver;
    const created = await driver.createTournament(new TournamentBuilder().swissTeam(4).withRounds(5).withName(`Team ranks ${uniqueId()}`).build());
    for (let i = 1; i <= 5; i++) {
      const answers = await Promise.all(
        ["a", "b"].map((x) => driver.rawRequest("POST", `/api/tournaments/${created.id}/teams`, { name: `Race ${i}${x}` })),
      );
      for (const a of answers) expect(a.status, JSON.stringify(a.body)).toBe(201);
      const ranks = answers.map((a) => (a.body as { startingRank: number }).startingRank);
      expect(ranks[0], `try ${i}: two starting ranks`).not.toBe(ranks[1]);
    }
    const teams = (await driver.rawRequest("GET", `/api/tournaments/${created.id}/teams`)).body as { startingRank: number }[];
    expect(teams.map((x) => x.startingRank).sort((a, b) => a - b), "team ranks 1..n, each once").toEqual(upTo(teams.length));
    expect(t.serverErrors(), "requests answered ≥ 500").toEqual([]);
  });

  // F-A3 (team twin of FINDING-13): a team reinstated while a Swiss team round
  // is paired is not in that round; the PATCH answer now carries the notice
  // REINSTATED_OPEN_ROUND (pair by hand, or a team bye once completed), as for
  // a player. A team round robin / knockout keeps a withdrawn team's matches.
  test("F-A3: reinstating a team while a Swiss team round is paired answers REINSTATED_OPEN_ROUND", async ({ driver: raw }) => {
    test.setTimeout(180_000);
    const t = tracked(raw);
    const driver = t.driver;
    const created = await driver.createTournament(new TournamentBuilder().swissTeam(2).withRounds(3).withName(`Team back ${uniqueId()}`).build());
    await driver.addPlayersBulk(created.id, generatePlayers(10));
    const players = (await driver.getPlayers(created.id)).sort((a, b) => a.startingRank - b.startingRank);
    const ids: string[] = [];
    for (const team of generateTeams(5, 2, players)) {
      const row = await driver.createTeam(created.id, { name: team.name, shortName: team.shortName });
      await driver.assignMembers(created.id, row.id, team.memberAssignments);
      ids.push(row.id);
    }
    const out = ids[4];
    expect((await driver.rawRequest("PATCH", `/api/tournaments/${created.id}/teams/${out}`, { active: false })).status).toBe(200);
    expect((await postRound(driver, created.id, { ack: ["PARTICIPANTS_NOT_SORTED"] })).status).toBe(201);
    const back = await driver.rawRequest("PATCH", `/api/tournaments/${created.id}/teams/${out}`, { active: true });
    expect(back.status, JSON.stringify(back.body)).toBe(200);
    const notice = (back.body as { notice?: { code?: string; overridable?: boolean; workarounds?: { id: string }[] } | null }).notice;
    expect(notice).toMatchObject({ code: "REINSTATED_OPEN_ROUND", overridable: false });
    expect(notice?.workarounds?.map((w) => w.id)).toEqual(["openPairings"]);
    expect(t.serverErrors(), "requests answered ≥ 500").toEqual([]);
  });

  // F-A2: a team (and a roster player) added to a finished team tournament
  // would change its final standings: 409 ENTRY_TOURNAMENT_COMPLETED, way out
  // "Reopen" on the overview (a knockout: a copy).
  for (const type of ["SWISS_TEAM", "RR_TEAM", "KNOCKOUT_TEAM"] as const) {
    test(`F-A2: ${type} — a team or a player added to a completed tournament is refused (ENTRY_TOURNAMENT_COMPLETED)`, async ({ driver: raw }) => {
      const t = tracked(raw);
      const driver = t.driver;
      const builder = new TournamentBuilder();
      const body = (type === "SWISS_TEAM" ? builder.swissTeam(4) : type === "RR_TEAM" ? builder.rrTeam(4) : builder.knockoutTeam(4))
        .withRounds(3)
        .withName(`Closed ${type} ${uniqueId()}`)
        .build();
      const created = await driver.createTournament(body);
      // A tournament is finished by hand only once a round is played (decision
      // 2026-12-13, 0acd04d5 / de327210, open-issues-after-refactoring.md A11
      // row 5): three teams of four (a team round robin needs three), round 1
      // paired, one board result entered.
      await driver.addPlayersBulk(created.id, generatePlayers(12));
      const roster = (await driver.getPlayers(created.id)).sort((a, b) => a.startingRank - b.startingRank);
      for (const setup of generateTeams(3, 4, roster)) {
        const team = await driver.createTeam(created.id, { name: setup.name, shortName: setup.shortName });
        await driver.assignMembers(created.id, team.id, setup.memberAssignments);
      }
      const r1 = await postRound(driver, created.id, { force: true });
      expect(r1.status, JSON.stringify(r1.body)).toBe(201);
      const board = (await driver.getRound(created.id, 1)).teamPairings?.find((tp) => tp.awayTeam)?.boardPairings[0];
      expect(board, "a board of round 1").toBeTruthy();
      await driver.submitBoardResults(created.id, 1, [{ boardPairingId: board!.id, result: "DRAW" }]);
      const finished = await driver.rawRequest("PUT", `/api/tournaments/${created.id}`, { action: "setStatus", status: "COMPLETED" });
      expect(finished.status, JSON.stringify(finished.body)).toBe(200);
      const team = await driver.rawRequest("POST", `/api/tournaments/${created.id}/teams`, { name: "Late Knights" });
      // A knockout has no "Reopen" (its bracket decides): a copy instead.
      expect(expectBlocked(team, "ENTRY_TOURNAMENT_COMPLETED", false).block.workarounds.map((w) => w.id)).toEqual([
        type === "KNOCKOUT_TEAM" ? "copyTournament" : "reopenTournamentToAdd",
      ]);
      const player = await driver.rawRequest("POST", `/api/tournaments/${created.id}/players`, { name: "Late Roster", ratingNational: 1500 });
      expectBlocked(player, "ENTRY_TOURNAMENT_COMPLETED", false);
      const teams = (await driver.rawRequest("GET", `/api/tournaments/${created.id}/teams`)).body as { name: string }[];
      expect(teams.map((tm) => tm.name).sort()).toEqual(["Team A", "Team B", "Team C"]);
      expect((await driver.getPlayers(created.id)).some((pl) => pl.name === "Late Roster")).toBe(false);
      expect(t.serverErrors(), "requests answered ≥ 500").toEqual([]);
    });
  }
  // F-A7: KNOCKOUT_TEAM (single elimination only) — a finalist team withdrawn
  // before the final: the bracket is decided by walkover; the other finalist is
  // the champion, the withdrawn one second (it stayed "still in" at rank 1
  // before; src/lib/knockout/bracket-ranking.ts). A round of byes only is
  // created COMPLETED (round-generation/plan.ts, unit-tested for team matches).
  test("F-A7: KNOCKOUT_TEAM — a finalist team withdrawn before the final: decided, the other team champion, the withdrawn one second", async ({ driver: raw }) => {
    const t = tracked(raw);
    const driver = t.driver;
    const ctx = await createDerivedTeamTournament(driver, "KNOCKOUT_TEAM", { rounds: 2, fields: FIELDS, teams: startingTeams().slice(0, 4) });
    await sortTeams(driver, ctx);
    const res = await postRound(driver, ctx.tid);
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const r1 = await teamRound(driver, ctx, 1);
    expect(r1.teamPairings.filter((m) => m.awayTeamId)).toHaveLength(2);
    // The home team wins every board.
    const sides = await sideMap(driver, ctx);
    const results = r1.teamPairings.flatMap((m) =>
      m.boardPairings.filter((b) => b.result === "NOT_PLAYED").map((b) => ({ boardPairingId: b.id, result: resultFor(b, m.homeTeamId, sides) })),
    );
    expect((await patchBoardResults(driver, ctx, 1, results)).status).toBe(200);
    expect((await teamRound(driver, ctx, 1)).status).toBe("COMPLETED");
    const [champion, quitter] = r1.teamPairings.map((m) => m.homeTeamId);
    const [beatenByChampion, beatenByQuitter] = r1.teamPairings.map((m) => m.awayTeamId!);

    const quitterHandle = ctx.handleOf.get(quitter)!;
    await setTeamActive(driver, ctx, quitterHandle, false);
    const decided = await postRound(driver, ctx.tid);
    expect(decided.status, JSON.stringify(decided.body)).toBe(200);
    const tour = (await driver.rawRequest("GET", `/api/tournaments/${ctx.tid}`)).body as { status: string };
    expect(tour.status).toBe("COMPLETED");
    const standings = (await driver.rawRequest("GET", `/api/tournaments/${ctx.tid}/standings`)).body as { entries: { playerId: string; rank: number }[] };
    const rank = Object.fromEntries(standings.entries.map((e) => [e.playerId, e.rank]));
    expect([rank[champion], rank[quitter], rank[beatenByChampion], rank[beatenByQuitter]]).toEqual([1, 2, 3, 3]);
    expect(t.serverErrors(), "requests answered ≥ 500").toEqual([]);
  });
  // F-A8 (open-issues A3/A4): the public standings.json and the kiosk table of
  // a team knockout keep the score table's rows and take the bracket's ranks,
  // the arbiter standings' (src/lib/standings/bracket-ranks.ts). A semi-final
  // drawn 2:2 and decided by the arbiter for a team that then loses the final:
  // by match points the other semi-final loser (0) is fourth behind the drawn
  // one (1); the bracket has both third.
  test("F-A8: KNOCKOUT_TEAM — standings.json and the kiosk rank by the bracket, as the arbiter standings", async ({ driver: raw }) => {
    const t = tracked(raw);
    const driver = t.driver;
    const ctx = await createDerivedTeamTournament(driver, "KNOCKOUT_TEAM", { rounds: 2, fields: { ...FIELDS, koTiebreakPolicy: "MANUAL" }, teams: startingTeams().slice(0, 4) });
    await sortTeams(driver, ctx);
    expect((await postRound(driver, ctx.tid)).status).toBe(201);
    const sides = await sideMap(driver, ctx);
    const semis = (await teamRound(driver, ctx, 1)).teamPairings.filter((m) => m.awayTeamId);
    expect(semis).toHaveLength(2);
    const [drawn, clear] = semis;
    const results = [
      ...drawn.boardPairings.map((b, i) => ({ boardPairingId: b.id, result: resultFor(b, i < 2 ? drawn.homeTeamId : drawn.awayTeamId, sides) })),
      ...clear.boardPairings.map((b) => ({ boardPairingId: b.id, result: resultFor(b, clear.homeTeamId, sides) })),
    ];
    expect((await patchBoardResults(driver, ctx, 1, results)).status).toBe(200);
    const pick = await driver.rawRequest("POST", `/api/tournaments/${ctx.tid}/rounds/1/resolve-tied-match`, { slotNumber: drawn.koBracketSlot, winnerId: drawn.homeTeamId });
    expect(pick.status, JSON.stringify(pick.body)).toBe(200);
    expect((await postRound(driver, ctx.tid)).status).toBe(201);
    const final = (await teamRound(driver, ctx, 2)).teamPairings.find((m) => m.awayTeamId)!;
    const champion = final.homeTeamId === drawn.homeTeamId ? final.awayTeamId! : final.homeTeamId;
    const finalResults = final.boardPairings.map((b) => ({ boardPairingId: b.id, result: resultFor(b, champion, sides) }));
    expect((await patchBoardResults(driver, ctx, 2, finalResults)).status).toBe(200);
    expect((await postRound(driver, ctx.tid)).status).toBe(200);

    const arbiter = (await driver.rawRequest("GET", `/api/tournaments/${ctx.tid}/standings`)).body as { entries: { playerId: string; rank: number }[] };
    const expected = Object.fromEntries(arbiter.entries.map((e) => [e.playerId, e.rank]));
    expect([expected[champion], expected[drawn.homeTeamId], expected[drawn.awayTeamId!], expected[clear.awayTeamId!]]).toEqual([1, 2, 3, 3]);
    const pub = await driver.rawRequest("GET", `/api/public/tournaments/${ctx.publicSlug}/standings.json`);
    const rows = (pub.body as { data: { rows: { teamId: string; rank: number }[] } }).data.rows;
    expect(Object.fromEntries(rows.map((r) => [r.teamId, r.rank]))).toEqual(expected);
    expect(rows.map((r) => r.rank)).toEqual([...rows.map((r) => r.rank)].sort((a, b) => a - b));
    const kiosk = await driver.rawRequest("GET", `/api/public/tournaments/${ctx.publicSlug}/snapshot/standings`);
    expect((kiosk.body as { rows: { teamId: string; rank: number }[] }).rows.map((r) => [r.teamId, r.rank])).toEqual(rows.map((r) => [r.teamId, r.rank]));
    expect(t.serverErrors(), "requests answered ≥ 500").toEqual([]);
  });
});
