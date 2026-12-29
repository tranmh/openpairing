import { test, expect } from "../../../fixtures/base";
import { blockCodes, expectBlock, forceComplete, postRound, readiness } from "../../../helpers/blocks";
import {
  closingSweep,
  createAltbachTournament,
  createRound,
  getRound,
  keyOf,
  loadAltbach,
  loadExpectations,
  pid,
  scoresByKey,
  tracked,
  type AltbachContext,
} from "../../../helpers/altbach";
import type { TournamentDriver } from "../../../drivers/tournament-driver";
import type { AltbachTournament } from "../../../fixtures/altbach-2026/types";
import {
  asSwissSweep,
  auditEntries,
  call,
  convertType,
  expectNoServerErrors,
  expectStatus,
  gamePairs,
  generateSchedule,
  groupScores,
  groupStandings,
  metPairs,
  pairedIds,
  playByPair,
  points,
  recordedScoresAfter,
  roundProbes,
  roundsOf,
  tournamentOf,
} from "./03-helpers";

/**
 * The WAM of the Altbach day (92 players, 23 groups A..W of 4, 3 rounds) run
 * by an arbiter whose day does not go to plan. Results follow the pair
 * (`playByPair`): every app game gets the result its pair recorded in
 * SwissChess wherever it was played — with the same colours, since the app's
 * Berger tables are SwissChess' (FINDING-01, fixed) —, a seeded result when
 * the pair never met in reality.
 *
 * 1. Groups before the start: no groups (GROUPS_INCOMPLETE), the automatic
 *    draw, the real groups typed back in with one forgotten, the schedule.
 * 2. The day itself: schedule, a second generate, resort, a late entrant
 *    (LATE_ENTRY_NOT_PAIRED, missed rounds refused), a no-show withdrawn after
 *    round 1 (forfeit, then force-complete), an extra round by hand
 *    (SCHEDULE_ALREADY_GENERATED) that seats the late entrant and a cross-group
 *    play-off game (WAM_CROSS_GROUP_GAME), deleting the hand-made round, then
 *    the whole schedule (DELETE_SCHEDULE_WITH_RESULTS) and a new one with
 *    uneven groups, played to the end; closing sweep.
 * 3. A clean replay (scores = SwissChess), the conversion refusals, WAM →
 *    Swiss in place and two Swiss rounds across the former groups; closing
 *    sweep over the mixed history.
 * 4. Small WAMs (groups A + B, 8 players) for the rest: CONVERT_TO_WAM from a
 *    Swiss, CONVERT_WAM_GROUPS_UNEVEN after a late entrant (legitimate), and
 *    the pinned findings.
 *
 * S03-6 (fixed, altbach-day FINDING-19; was load-dependent, not pinned): the
 * 92-player schedule was written in one interactive transaction of 138
 * single-row inserts; on a loaded server it outlived Prisma's 5 s default
 * (P2028, a bare 500). Now batched under an explicit limit
 * (src/lib/tx-policy.ts): `generateSchedule` posts once, and any 500 fails.
 *
 * The legacy WAM knockout phase (`wamKo*`; its stand-alone modules were
 * removed, A9: a WAM's knockout is an appended knockout stage) has no route: a
 * create body's `wamKoEnabled: true` is dropped, no round with a `wamPhase`
 * other than GROUP is ever generated (the backup carries `wamPhase` since
 * S03-5 was fixed), so CONVERT_WAM_KNOCKOUT_STARTED cannot be reached
 * through the API. Known: docs/plans/arbiter-flexibility.md, Phase 3 ("No WAM
 * knockout round is ever generated today").
 */

test.describe.configure({ retries: 0 });

/** The WAM tournament of the fixture (players without their group when `groups` is false; a subset with `keys`). */
async function wam(
  driver: TournamentDriver,
  opts: { groups?: boolean; keys?: string[]; fields?: Record<string, unknown> } = {},
): Promise<AltbachContext> {
  const fixture = loadAltbach("wam");
  if (opts.groups === false) for (const p of fixture.players) delete p.group;
  return createAltbachTournament(driver, fixture, { keys: opts.keys, fields: opts.fields });
}

/** The fixture keys of groups A and B (8 players). */
const GROUPS_AB = loadAltbach("wam")
  .players.filter((p) => p.group === "A" || p.group === "B")
  .map((p) => p.key);

/** The rows of round `n` that involve player `id`. */
async function rowsOf(driver: TournamentDriver, ctx: AltbachContext, n: number, id: string) {
  return ((await getRound(driver, ctx, n)).pairings ?? []).filter((p) => p.whitePlayerId === id || p.blackPlayerId === id);
}

/**
 * The recorded scores after `rounds`, with the recorded game of `key` in round
 * `n` replaced by `[own, opponent]` points (a forfeit, a double forfeit).
 */
function replaceGame(
  fixture: AltbachTournament,
  scores: Record<string, number>,
  n: number,
  key: string,
  own: number,
  opponent: number,
): Record<string, number> {
  const g = fixture.rounds[n - 1].games.find((x) => x.white === key || x.black === key)!;
  const [w, b] = points(g.result);
  const out = { ...scores };
  const opp = g.white === key ? g.black : g.white;
  out[g.white] -= w;
  out[g.black] -= b;
  out[key] += own;
  out[opp] += opponent;
  return out;
}

test.describe("Altbach WAM — groups before the start", () => {
  test("groups from the fixture vs the automatic draw; GROUPS_INCOMPLETE while a player has no group", async ({ driver: raw }) => {
    test.setTimeout(300_000);
    const t = tracked(raw);
    const driver = t.driver;
    const ctx = await wam(driver, { groups: false });
    const tid = ctx.tournamentId;

    await test.step("no groups yet: generation is refused, explained", async () => {
      const ready = await readiness(driver, tid);
      const res = await postRound(driver, tid, { ack: ["PARTICIPANTS_NOT_SORTED"] });
      const block = expectBlock(res, "GROUPS_INCOMPLETE", false, { payload: true });
      expect(block.workarounds.map((w) => w.id)).toEqual(["openPlayers", "pairManually"]);
      // Readiness cannot see it (a generator-side block, docs/plans/arbiter-flexibility.md "Shared mechanism").
      test.info().annotations.push({ type: "readiness-no-groups", description: JSON.stringify(blockCodes(ready)) });
      expect(await roundsOf(driver, tid)).toEqual([]);
    });

    await test.step("the automatic draw: 23 groups of 4", async () => {
      const res = await expectStatus(driver, 200, "POST", `/api/tournaments/${tid}/wam-groups`, { method: "SERPENTINE" });
      const groups = (res.body as { groups: { groupName: string; playerIds: string[] }[] }).groups;
      expect(groups).toHaveLength(23);
      for (const g of groups) expect(g.playerIds, g.groupName).toHaveLength(4);
      // How far the app's serpentine draw (by DWZ) is from the arbiters' groups.
      const fixtureGroup = new Map(loadAltbach("wam").players.map((p) => [p.key, p.group!]));
      const sameGroupPairs = groups
        .flatMap((g) => g.playerIds.flatMap((a, i) => g.playerIds.slice(i + 1).map((b) => [keyOf(ctx, a), keyOf(ctx, b)])))
        .filter(([a, b]) => fixtureGroup.get(a) === fixtureGroup.get(b)).length;
      test.info().annotations.push({ type: "serpentine-vs-fixture", description: `${sameGroupPairs} of 138 group pairs as in Altbach` });
    });

    await test.step("the arbiter types the real groups back in, one player forgotten", async () => {
      for (const p of loadAltbach("wam").players) {
        const group = p.key === "A092" ? null : p.group;
        await expectStatus(driver, 200, "PATCH", `/api/tournaments/${tid}/players/${pid(ctx, p.key)}`, { group });
      }
      const res = await postRound(driver, tid, { ack: ["PARTICIPANTS_NOT_SORTED"] });
      expectBlock(res, "GROUPS_INCOMPLETE", false);
      expect(await roundsOf(driver, tid)).toEqual([]);
      await expectStatus(driver, 200, "PATCH", `/api/tournaments/${tid}/players/${pid(ctx, "A092")}`, { group: "W" });
    });

    await test.step("schedule: three rounds of 46 games, every game inside a group", async () => {
      const res = await generateSchedule(t, tid, { ack: ["PARTICIPANTS_NOT_SORTED"] });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      expect((await roundsOf(driver, tid)).map((r) => r.roundNumber)).toEqual([1, 2, 3]);
      const groupOf = new Map(loadAltbach("wam").players.map((p) => [pid(ctx, p.key), p.group!]));
      for (let n = 1; n <= 3; n++) {
        const round = await getRound(driver, ctx, n);
        expect(round.pairings).toHaveLength(46);
        for (const p of round.pairings ?? []) expect(groupOf.get(p.whitePlayerId)).toBe(groupOf.get(p.blackPlayerId!));
      }
      const groups = await groupStandings(driver, tid);
      expect([...groups.keys()]).toEqual(loadAltbach("wam").groups);
      for (const g of groups.values()) expect(g).toMatchObject({ playerCount: 4, totalRounds: 3, completedRounds: 0 });
    });

    await test.step("the draw is closed once the schedule exists", async () => {
      const res = await driver.rawRequest("POST", `/api/tournaments/${tid}/wam-groups`, { method: "SERPENTINE" });
      expect(res.status, JSON.stringify(res.body)).toBe(400);
      const groups = await groupStandings(driver, tid);
      expect(groups.get("A")!.standings.rows.map((r) => keyOf(ctx, r.playerId)).sort()).toEqual(["A001", "A002", "A003", "A004"]);
    });

    expectNoServerErrors(t);
  });

  // S03-1 (fixed, FINDING-29): a WAM group with a single player (an arbiter
  // typo — "X" instead of "A" — or the rest of the group withdrawn before the
  // start). Generation and the preview once answered a bare 500 (the
  // round-robin schedule of one player threw); the WAM planner now refuses
  // with the explained GROUPS_INCOMPLETE (class ii, openPlayers / pairManually,
  // the detail naming the group: src/lib/pairing/round-generation/wam.ts),
  // and readiness names it next to PARTICIPANTS_NOT_SORTED.
  test("S03-1 (fixed): a WAM group of one player — readiness, preview and generation explain GROUPS_INCOMPLETE", async ({ driver }) => {
    test.setTimeout(120_000);
    const ctx = await wam(driver, { keys: GROUPS_AB });
    const tid = ctx.tournamentId;
    await expectStatus(driver, 200, "PATCH", `/api/tournaments/${tid}/players/${pid(ctx, "A001")}`, { group: "X" });
    const ready = await readiness(driver, tid);
    const preview = await postRound(driver, tid, { preview: true, ack: ["PARTICIPANTS_NOT_SORTED"] });
    const res = await postRound(driver, tid, { ack: ["PARTICIPANTS_NOT_SORTED"] });
    test.info().annotations.push({
      type: "S03-1",
      description: JSON.stringify({ readiness: blockCodes(ready), preview: preview.status, generate: res.status, body: res.body }),
    });
    expect(preview.status).toBeLessThan(500);
    expect((preview.body as { blocks: { code: string }[] }).blocks.map((b) => b.code)).toContain("GROUPS_INCOMPLETE");
    expectBlock(res, "GROUPS_INCOMPLETE", false);
    expect(blockCodes(ready)).toContain("GROUPS_INCOMPLETE");
  });
});

test.describe("Altbach WAM — the day does not go to plan", () => {
  test("late entrant, no-show, force-complete, extra round by hand with a cross-group game, schedule deleted and redrawn", async ({
    driver: raw,
  }) => {
    test.setTimeout(500_000);
    const t = tracked(raw);
    const driver = t.driver;
    const fixture = loadAltbach("wam");
    const ctx = await wam(driver);
    const tid = ctx.tournamentId;
    const p = (path: string) => `/api/tournaments/${tid}${path}`;
    let lateId = "";

    await test.step("the schedule: 3 rounds, accepted unsorted (the groups are not in rating order)", async () => {
      expectBlock(await postRound(driver, tid), "PARTICIPANTS_NOT_SORTED", true);
      const res = await generateSchedule(t, tid, { ack: ["PARTICIPANTS_NOT_SORTED"] });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      expect((await roundsOf(driver, tid)).map((r) => [r.roundNumber, r.status, r.pairingSystem, r.wamPhase])).toEqual([
        [1, "PAIRED", "WAM", "GROUP"],
        [2, "PAIRED", "WAM", "GROUP"],
        [3, "PAIRED", "WAM", "GROUP"],
      ]);
      expect((await tournamentOf(driver, tid)).rounds).toBe(3);
    });

    await test.step("generate again by mistake: explained, nothing created", async () => {
      // Round 1 is open: the engine's first answer is the open round …
      expectBlock(await postRound(driver, tid), "PREVIOUS_ROUND_INCOMPLETE", false);
      // … and readiness names the schedule block as well.
      expect(blockCodes(await readiness(driver, tid))).toEqual(["PREVIOUS_ROUND_INCOMPLETE", "SCHEDULE_ALREADY_GENERATED"]);
      expect(await roundsOf(driver, tid)).toHaveLength(3);
    });

    await test.step("re-sort the starting list after the schedule: RESORT_SCHEDULE_BOUND", async () => {
      const before = (await call(driver, "GET", p("/players"))).body as { id: string; startingRank: number }[];
      const res = await driver.rawRequest("POST", p("/players/resort"), {});
      const block = expectBlock(res, "RESORT_SCHEDULE_BOUND", false, { payload: true });
      expect((res.body as { code: string }).code).toBe("REGENERATE_BLOCKED_SCHEDULE_BOUND");
      expect(block.workarounds.map((w) => w.id)).toEqual(["openPairings", "copyTournament"]);
      const after = (await call(driver, "GET", p("/players"))).body as { id: string; startingRank: number }[];
      expect(after.map((x) => [x.id, x.startingRank]).sort()).toEqual(before.map((x) => [x.id, x.startingRank]).sort());
    });

    await test.step("a late entrant for group A: added, not paired, explained", async () => {
      const res = await expectStatus(driver, 201, "POST", p("/players"), {
        name: "Player L01",
        ratingNational: 1500,
        ratingInternational: 0,
        group: "A",
      });
      const body = res.body as { id: string; startingRank: number; notice: { code: string; workarounds: { id: string }[] } | null };
      lateId = body.id;
      expect(body.startingRank).toBe(93);
      expect(body.notice?.code).toBe("LATE_ENTRY_NOT_PAIRED");
      expect(body.notice?.workarounds.map((w) => w.id)).toEqual(["createRoundByHand", "convertToSwiss"]);
      for (let n = 1; n <= 3; n++) expect(pairedIds((await getRound(driver, ctx, n)).pairings ?? [])).not.toContain(lateId);
      // Missed rounds with byes are Swiss-only: refused with the reason, nobody added.
      const missed = await driver.rawRequest("POST", p("/players"), {
        name: "Player L02",
        ratingNational: 1400,
        ratingInternational: 0,
        group: "B",
        missedRounds: [{ roundNumber: 1, result: "ZERO_POINT_BYE" }],
      });
      expect(missed.status).toBe(400);
      expect(missed.body).toMatchObject({ code: "MISSED_ROUNDS_INVALID" });
      const players = (await call(driver, "GET", p("/players"))).body as { name: string }[];
      expect(players.map((x) => x.name)).not.toContain("Player L02");
      // Group A is a group of five in the standings now.
      const a = (await groupStandings(driver, tid)).get("A")!;
      expect(a.playerCount).toBe(5);
      expect(a.standings.rows.map((r) => r.playerId)).toContain(lateId);
    });

    await test.step("round 1 as recorded (by pair, the recorded colours)", async () => {
      const r1 = await playByPair(driver, ctx, 1);
      expect(r1).toMatchObject({ recorded: 46, flipped: 0, seeded: 0 });
      expect((await getRound(driver, ctx, 1)).status).toBe("COMPLETED");
      const scores = groupScores(ctx, await groupStandings(driver, tid));
      const expected: Record<string, number> = { ...recordedScoresAfter(fixture, [1]), [lateId]: 0 };
      expect(scores).toEqual(expected);
    });

    const noShow = "A010";
    await test.step("A010 does not come back after round 1: withdrawn, the schedule keeps their games", async () => {
      await expectStatus(driver, 200, "PATCH", p(`/players/${pid(ctx, noShow)}`), { active: false });
      for (const n of [2, 3]) expect(await rowsOf(driver, ctx, n, pid(ctx, noShow))).toHaveLength(1);
    });

    await test.step("round 2: every result but the no-show's game; the group tables wait for the whole round", async () => {
      const r2 = await playByPair(driver, ctx, 2, { skip: (w, b) => w === noShow || b === noShow });
      expect(r2.skipped).toHaveLength(1);
      expect((await getRound(driver, ctx, 2)).status).toBe("IN_PROGRESS");
      // Group standings count completed rounds only: no group shows round 2 yet.
      const groups = await groupStandings(driver, tid);
      for (const g of groups.values()) expect(g.completedRounds, g.groupName).toBe(1);
      // The no-show's opponent wins by forfeit.
      const game = r2.skipped[0];
      const result = keyOf(ctx, game.whitePlayerId) === noShow ? "BLACK_WIN_FORFEIT" : "WHITE_WIN_FORFEIT";
      await expectStatus(driver, 200, "PATCH", p("/rounds/2"), { results: [{ pairingId: game.id, result }] });
      expect((await getRound(driver, ctx, 2)).status).toBe("COMPLETED");
    });

    await test.step("round 3: the no-show's game is still open, the arbiter force-completes the round", async () => {
      const r3 = await playByPair(driver, ctx, 3, { skip: (w, b) => w === noShow || b === noShow });
      expect(r3.skipped).toHaveLength(1);
      const ask = await forceComplete(driver, tid, 3);
      expectBlock(ask, "FORCE_COMPLETE_ROUND", true, { ack: true });
      expect((await getRound(driver, ctx, 3)).status).toBe("IN_PROGRESS");
      const done = await forceComplete(driver, tid, 3, { ack: ["FORCE_COMPLETE_ROUND"] });
      expect(done.status, JSON.stringify(done.body)).toBe(200);
      const [row] = await rowsOf(driver, ctx, 3, pid(ctx, noShow));
      expect(row.result).toBe("DOUBLE_FORFEIT");
      expect((await tournamentOf(driver, tid)).status).toBe("COMPLETED");
    });

    await test.step("group tables after the schedule: recorded results, the forfeit, the double forfeit", async () => {
      let expected = recordedScoresAfter(fixture, [1, 2, 3]);
      expected = replaceGame(fixture, expected, 2, noShow, 0, 1);
      expected = replaceGame(fixture, expected, 3, noShow, 0, 0);
      const groups = await groupStandings(driver, tid);
      expect(groupScores(ctx, groups)).toEqual({ ...expected, [lateId]: 0 });
      const c = groups.get("C")!;
      expect(c.standings.rows.find((r) => keyOf(ctx, r.playerId) === noShow)).toMatchObject({ withdrawn: true });
      for (const g of groups.values()) expect(g.completedRounds, g.groupName).toBe(3);
    });

    await test.step("an extra round by hand after the schedule (SCHEDULE_ALREADY_GENERATED, the tournament reopened)", async () => {
      expectBlock(await postRound(driver, tid), "SCHEDULE_ALREADY_GENERATED", false);
      expectBlock(await postRound(driver, tid, { manual: true }), "TOURNAMENT_COMPLETED", true);
      const created = await createRound(driver, ctx, {
        manual: true,
        accept: ["TOURNAMENT_COMPLETED", "SCHEDULE_ALREADY_GENERATED"],
      });
      expect(created.body).toMatchObject({ roundNumber: 4, status: "PAIRED", wamPhase: "GROUP", pairingSystem: "WAM", pairings: [] });
      expect((await tournamentOf(driver, tid)).rounds).toBe(4);
    });

    const add = (w: string, b: string, n: number) => ({ whitePlayerId: w, blackPlayerId: b, boardNumber: n });
    let before: Record<string, number> = {};
    await test.step("seat the late entrant in group A and a play-off across groups A and B", async () => {
      before = groupScores(ctx, await groupStandings(driver, tid));
      // The withdrawn no-show cannot be seated without being reinstated.
      const withdrawn = await driver.rawRequest("PATCH", p("/rounds/4/pairings"), {
        additions: [add(pid(ctx, noShow), pid(ctx, "A011"), 1)],
      });
      expectBlock(withdrawn, "PLAYER_WITHDRAWN", true);
      const edit = { additions: [add(lateId, pid(ctx, "A002"), 1), add(pid(ctx, "A001"), pid(ctx, "A005"), 2)] };
      const cross = await driver.rawRequest("PATCH", p("/rounds/4/pairings"), edit);
      const block = expectBlock(cross, "WAM_CROSS_GROUP_GAME", true, { ack: true, payload: true });
      expect(block.reason).toContain("Player A001 – Player A005");
      expect((await getRound(driver, ctx, 4)).pairings).toEqual([]);
      await expectStatus(driver, 200, "PATCH", p("/rounds/4/pairings?ack=WAM_CROSS_GROUP_GAME"), edit);
      // Every later edit of this round asks again: the round holds a cross-group game.
      expectBlock(
        await driver.rawRequest("PATCH", p("/rounds/4/pairings"), { additions: [add(pid(ctx, "A011"), pid(ctx, "A012"), 3)] }),
        "WAM_CROSS_GROUP_GAME",
        true,
      );
      const rows = (await getRound(driver, ctx, 4)).pairings ?? [];
      expect(rows.map((r) => [keyOf(ctx, r.whitePlayerId), keyOf(ctx, r.blackPlayerId)])).toEqual([
        [lateId, "A002"],
        ["A001", "A005"],
      ]);
      const results = rows.map((r) => ({ pairingId: r.id, result: r.whitePlayerId === lateId ? "DRAW" : "WHITE_WIN" }));
      await expectStatus(driver, 200, "PATCH", p("/rounds/4"), { results });
      expect((await getRound(driver, ctx, 4)).status).toBe("COMPLETED");
    });

    await test.step("the late entrant's game counts in group A, the play-off in neither group", async () => {
      const groups = await groupStandings(driver, tid);
      const after = groupScores(ctx, groups);
      expect(after).toEqual({ ...before, [lateId]: 0.5, A002: before.A002 + 0.5 });
      expect(groups.get("A")).toMatchObject({ playerCount: 5, completedRounds: 4 });
      // A group untouched by round 4 keeps three rounds.
      expect(groups.get("C")).toMatchObject({ playerCount: 4, totalRounds: 3, completedRounds: 3 });
      // Group B played no game of its own in round 4: the play-off does not
      // lengthen it (S03-4, fixed).
      expect(groups.get("B")).toMatchObject({ totalRounds: 3, completedRounds: 3 });
    });

    await test.step("delete the hand-made round: the latest round goes alone", async () => {
      const ask = await driver.rawRequest("DELETE", p("/rounds/3"));
      const block = expectBlock(ask, "DELETE_SCHEDULE_WITH_RESULTS", true, { ack: true });
      expect(block.reason).toContain("4 Runden");
      const res = await expectStatus(driver, 200, "DELETE", p("/rounds/4"));
      expect(res.body).toMatchObject({ scope: "single" });
      expect((await roundsOf(driver, tid)).map((r) => r.roundNumber)).toEqual([1, 2, 3]);
      expect(groupScores(ctx, await groupStandings(driver, tid))).toEqual(before);
    });

    await test.step("delete the whole schedule with its results (accepted), the tournament is back before round 1", async () => {
      const ask = await driver.rawRequest("DELETE", p("/rounds/1"));
      expectBlock(ask, "DELETE_SCHEDULE_WITH_RESULTS", true);
      expect(await roundsOf(driver, tid)).toHaveLength(3);
      const res = await expectStatus(driver, 200, "DELETE", p("/rounds/1?ack=DELETE_SCHEDULE_WITH_RESULTS"));
      expect(res.body).toMatchObject({ scope: "package" });
      expect(await roundsOf(driver, tid)).toEqual([]);
      expect((await tournamentOf(driver, tid)).status).toBe("SETUP");
      for (const g of (await groupStandings(driver, tid)).values()) expect(g.completedRounds).toBe(0);
    });

    await test.step("a new schedule: group A of five (5 rounds with byes), group C of three active (the no-show left out)", async () => {
      const res = await generateSchedule(t, tid, { ack: ["PARTICIPANTS_NOT_SORTED"] });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      expect((await roundsOf(driver, tid)).map((r) => r.roundNumber)).toEqual([1, 2, 3, 4, 5]);
      expect((await tournamentOf(driver, tid)).rounds).toBe(5);
      const groupOf = new Map([...ctx.playerIdByKey].map(([k, id]) => [id, fixture.players.find((x) => x.key === k)!.group!]));
      groupOf.set(lateId, "A");
      const byes = new Map<string, number>();
      for (let n = 1; n <= 5; n++) {
        const rows = (await getRound(driver, ctx, n)).pairings ?? [];
        const ids = pairedIds(rows);
        expect(ids, `R${n}: the no-show is not paired`).not.toContain(pid(ctx, noShow));
        expect(new Set(ids).size, `R${n}: nobody twice`).toBe(ids.length);
        for (const r of rows) {
          if (r.blackPlayerId) expect(groupOf.get(r.whitePlayerId)).toBe(groupOf.get(r.blackPlayerId));
          else byes.set(groupOf.get(r.whitePlayerId)!, (byes.get(groupOf.get(r.whitePlayerId)!) ?? 0) + 1);
        }
        if (n > 3) expect(new Set(rows.map((r) => groupOf.get(r.whitePlayerId)))).toEqual(new Set(["A"]));
      }
      // One bye per round in each odd group: A (5 rounds), C (3 rounds).
      expect(Object.fromEntries(byes)).toEqual({ A: 5, C: 3 });
      const lateGames = (await Promise.all([1, 2, 3, 4, 5].map((n) => rowsOf(driver, ctx, n, lateId)))).flat();
      expect(lateGames.filter((r) => r.blackPlayerId)).toHaveLength(4);
    });

    await test.step("the new schedule played to its end", async () => {
      for (let n = 1; n <= 5; n++) await playByPair(driver, ctx, n);
      const groups = await groupStandings(driver, tid);
      expect(groups.get("A")).toMatchObject({ playerCount: 5, totalRounds: 5, completedRounds: 5 });
      // Group A: 10 games and 5 byes worth a point each (pointsForBye 1).
      expect(groups.get("A")!.standings.rows.reduce((s, r) => s + r.score, 0)).toBe(15);
      expect(groups.get("C")!.standings.rows.reduce((s, r) => s + r.score, 0)).toBe(6);
      expect((await tournamentOf(driver, tid)).status).toBe("COMPLETED");
    });

    await test.step("closing sweep", async () => {
      await closingSweep(driver, ctx, {
        extra: roundProbes(tid, 4, 5),
        expectedOverrides: ["PARTICIPANTS_NOT_SORTED", "FORCE_COMPLETE_ROUND", "TOURNAMENT_COMPLETED", "SCHEDULE_ALREADY_GENERATED", "WAM_CROSS_GROUP_GAME", "DELETE_SCHEDULE_WITH_RESULTS"],
      });
    });
    expectNoServerErrors(t);
  });
});

test.describe("Altbach WAM — clean replay, then converted to Swiss", () => {
  test("scores equal SwissChess; the KO asked per group; WAM → Swiss in place; two Swiss rounds across the groups", async ({ driver: raw }) => {
    test.setTimeout(500_000);
    const t = tracked(raw);
    const driver = t.driver;
    const ctx = await wam(driver, { fields: { wamKoEnabled: true, wamKoQualifyCount: 8 } });
    const tid = ctx.tournamentId;
    const exp = loadExpectations().wam;

    await test.step("the WAM knockout settings are not part of the API (known: no WAM knockout phase)", async () => {
      expect(await tournamentOf(driver, tid)).toMatchObject({ wamKoEnabled: false, wamKoQualifyCount: null });
    });

    await test.step("the group phase as recorded: every score equals SwissChess", async () => {
      const res = await generateSchedule(t, tid, { ack: ["PARTICIPANTS_NOT_SORTED"] });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      for (let n = 1; n <= 3; n++) expect(await playByPair(driver, ctx, n)).toMatchObject({ recorded: 46, flipped: 0, seeded: 0 });
      const groups = await groupStandings(driver, tid);
      expect(groupScores(ctx, groups)).toEqual(exp.scores);
      for (const g of groups.values()) {
        expect(g.standings.rows.reduce((s, r) => s + r.score, 0), g.groupName).toBe(6);
        expect(g).toMatchObject({ playerCount: 4, totalRounds: 3, completedRounds: 3 });
      }
      expect((await tournamentOf(driver, tid)).status).toBe("COMPLETED");
    });

    await test.step("the arbiter considers a knockout of the group winners (A9): asked per group, a cut across the groups explained, nothing changes", async () => {
      // 23 groups of four: cut 23 = each group's winner — an appended
      // knockout stage, asked first like any conversion after rounds.
      const ask = await convertType(driver, tid, { targetType: "KNOCKOUT", cutSize: 23 });
      expectBlock(ask, "CONVERT_AFTER_ROUNDS", true, { ack: true });
      expect((ask.body as { conversion: unknown }).conversion).toMatchObject({
        mode: "append-stage",
        keptRounds: [1, 2, 3],
        stage: { pairingSystem: "KNOCKOUT", cutSize: 23, perGroup: 1 },
      });
      // Cut 8 is not the same number from each of the 23 groups: 400, explained.
      const uneven = await convertType(driver, tid, { targetType: "KNOCKOUT", cutSize: 8, acknowledge: ["CONVERT_AFTER_ROUNDS"] });
      expect(uneven.status, JSON.stringify(uneven.body)).toBe(400);
      expect(uneven.body).toMatchObject({ code: "CUT_SIZE_INVALID" });
      expect((await tournamentOf(driver, tid)).type).toBe("WAM");
      expect((await call(driver, "GET", `/api/tournaments/${tid}/stages`)).body).toMatchObject({ stages: [{ pairingSystem: "WAM" }] });
    });

    await test.step("WAM → Swiss: asked first, what stays and the new length", async () => {
      const ask = await convertType(driver, tid, { targetType: "SWISS", totalRounds: 5 });
      expectBlock(ask, "CONVERT_AFTER_ROUNDS", true, { ack: true });
      expect((ask.body as { conversion: unknown }).conversion).toEqual({
        mode: "in-place",
        targetType: "SWISS",
        keptRounds: [1, 2, 3],
        deletedRounds: [],
        totalRounds: 5,
        stage: null,
      });
      expect((await tournamentOf(driver, tid)).type).toBe("WAM");
    });

    await test.step("accepted: the type is Swiss, the group points carry over, round 4 will be Swiss", async () => {
      const res = await convertType(driver, tid, { targetType: "SWISS", totalRounds: 5, acknowledge: ["CONVERT_AFTER_ROUNDS"] });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(res.body).toMatchObject({ type: "SWISS", rounds: 5 });
      expect(await scoresByKey(driver, ctx)).toEqual(exp.scores);
      expect(await readiness(driver, tid)).toMatchObject({ ready: true, nextRoundNumber: 4, pairingSystem: "SWISS", blocks: [] });
      const audit = (await auditEntries(driver, tid)).find((a) => a.type === "TOURNAMENT_TYPE_CONVERTED");
      expect(audit?.payload).toMatchObject({
        before: { type: "WAM", rounds: 3, pairingSystem: "WAM" },
        after: { type: "SWISS", rounds: 5, pairingSystem: "SWISS" },
        meta: { mode: "in-place", keptRounds: [1, 2, 3], acknowledged: ["CONVERT_AFTER_ROUNDS"] },
      });
    });

    await test.step("rounds 4 and 5 by the Swiss engine: across the former groups, no group game repeated", async () => {
      const groupMet = await metPairs(driver, ctx, [1, 2, 3]);
      for (const n of [4, 5]) {
        const res = await postRound(driver, tid);
        expect(res.status, JSON.stringify(res.body)).toBe(201);
        const round = await getRound(driver, ctx, n);
        expect((round as { pairingSystem?: string }).pairingSystem).toBe("SWISS");
        expect(round.pairings).toHaveLength(46);
        const ids = pairedIds(round.pairings ?? []);
        expect(new Set(ids).size).toBe(92);
        for (const pair of gamePairs(round.pairings ?? [])) expect(groupMet.has(pair), `R${n}: group game repeated ${pair}`).toBe(false);
        if (n === 4) {
          // Score groups: the eight 3-pointers meet each other on the top boards.
          const top = (round.pairings ?? []).slice(0, 4).flatMap((x) => [keyOf(ctx, x.whitePlayerId), keyOf(ctx, x.blackPlayerId)]);
          for (const k of top) expect(exp.scores[k], k).toBe(3);
        }
        await playByPair(driver, ctx, n);
      }
      expect((await roundsOf(driver, tid)).map((r) => [r.roundNumber, r.pairingSystem])).toEqual([
        [1, "WAM"],
        [2, "WAM"],
        [3, "WAM"],
        [4, "SWISS"],
        [5, "SWISS"],
      ]);
      const total = Object.values(await scoresByKey(driver, ctx)).reduce((s, x) => s + x, 0);
      expect(total).toBe(exp.totalPoints + 92);
      expect((await tournamentOf(driver, tid)).status).toBe("COMPLETED");
    });

    await test.step("no way back to WAM once Swiss rounds are played", async () => {
      expectBlock(await convertType(driver, tid, { targetType: "WAM", acknowledge: ["CONVERT_AFTER_ROUNDS"] }), "CONVERT_TO_WAM", false);
    });

    await test.step("closing sweep over the mixed WAM / Swiss history (TRF: a Swiss file of 92 players)", async () => {
      await closingSweep(driver, asSwissSweep(ctx, 5), {
        expectedOverrides: ["PARTICIPANTS_NOT_SORTED", "CONVERT_AFTER_ROUNDS"],
      });
    });
    expectNoServerErrors(t);
  });
});

test.describe("Altbach WAM — groups A and B only", () => {
  test("a Swiss of the same eight players cannot become a WAM after a round (CONVERT_TO_WAM)", async ({ driver: raw }) => {
    test.setTimeout(120_000);
    const t = tracked(raw);
    const driver = t.driver;
    const ctx = await createAltbachTournament(driver, loadAltbach("wam"), { keys: GROUPS_AB, builder: (b) => b.swiss().withRounds(5) });
    await createRound(driver, ctx);
    await playByPair(driver, ctx, 1);
    const block = expectBlock(
      await convertType(driver, ctx.tournamentId, { targetType: "WAM", acknowledge: ["CONVERT_AFTER_ROUNDS"] }),
      "CONVERT_TO_WAM",
      false,
      { payload: true },
    );
    expect(block.workarounds.map((w) => w.id)).toEqual(["copyTournament", "openPairings"]);
    expect((await tournamentOf(driver, ctx.tournamentId)).type).toBe("SWISS");
    // Before round 1 it would have been allowed: the copy is the way out.
    const copy = await expectStatus(driver, 201, "POST", `/api/tournaments/${ctx.tournamentId}/copy`, {});
    const copyId = (copy.body as { id: string }).id;
    const converted = await convertType(driver, copyId, { targetType: "WAM" });
    expect(converted.status, JSON.stringify(converted.body)).toBe(200);
    expect((await tournamentOf(driver, copyId)).type).toBe("WAM");
    t.expectNoServerErrors();
  });

  test("a late entrant before the start makes group A a group of five: WAM → Swiss asks CONVERT_WAM_GROUPS_UNEVEN", async ({
    driver: raw,
  }) => {
    test.setTimeout(120_000);
    const t = tracked(raw);
    const driver = t.driver;
    const ctx = await wam(driver, { keys: GROUPS_AB });
    const tid = ctx.tournamentId;
    await expectStatus(driver, 201, "POST", `/api/tournaments/${tid}/players`, {
      name: "Player L03",
      ratingNational: 1300,
      ratingInternational: 0,
      group: "A",
    });
    await createRound(driver, ctx);
    expect((await roundsOf(driver, tid)).map((r) => r.roundNumber)).toEqual([1, 2, 3, 4, 5]);
    for (let n = 1; n <= 3; n++) await playByPair(driver, ctx, n);
    // Rounds 4-5 hold group A's last games only: unplayed, deleted by the conversion.
    const ask = await convertType(driver, tid, { targetType: "SWISS", totalRounds: 6, acknowledge: ["CONVERT_AFTER_ROUNDS"] });
    const block = expectBlock(ask, "CONVERT_WAM_GROUPS_UNEVEN", true, { ack: true, payload: true });
    expect(block.reason).toContain("4 bis 5");
    expect((ask.body as { conversion: { deletedRounds: number[] } }).conversion.deletedRounds).toEqual([4, 5]);
    const res = await convertType(driver, tid, {
      targetType: "SWISS",
      totalRounds: 6,
      acknowledge: ["CONVERT_AFTER_ROUNDS", "CONVERT_WAM_GROUPS_UNEVEN"],
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect((await roundsOf(driver, tid)).map((r) => r.roundNumber)).toEqual([1, 2, 3]);
    const r4 = await postRound(driver, tid);
    expect(r4.status, JSON.stringify(r4.body)).toBe(201);
    const round = await getRound(driver, ctx, 4);
    const met = await metPairs(driver, ctx, [1, 2, 3]);
    for (const pair of gamePairs(round.pairings ?? [])) expect(met.has(pair)).toBe(false);
    const overrides = (await auditEntries(driver, tid)).filter((a) => a.type === "BLOCK_OVERRIDDEN").map((a) => a.payload?.meta?.block);
    expect(overrides).toEqual(expect.arrayContaining(["CONVERT_AFTER_ROUNDS", "CONVERT_WAM_GROUPS_UNEVEN"]));
    t.expectNoServerErrors();
  });

  // S03-2 (fixed, altbach-day FINDING-28): moving a player to another group
  // after the schedule paired them (PATCH …/players/{id} { group }) is refused
  // with the explained WAM_GROUP_SCHEDULE_BOUND (class ii: the pairings page —
  // delete the schedule, regroup, generate again — or a copy), and both group
  // tables stay as they were. It was once accepted without a word: the WAM
  // tables are built from the players' CURRENT group
  // (src/lib/wam/wam-calculator.ts), so the moved player's games became
  // cross-group games and counted nowhere (src/lib/wam/group-change.ts).
  test("S03-2 (fixed): changing a paired player's group is refused (WAM_GROUP_SCHEDULE_BOUND); both group tables stay", async ({ driver }) => {
    test.setTimeout(120_000);
    const ctx = await wam(driver, { keys: GROUPS_AB });
    const tid = ctx.tournamentId;
    await createRound(driver, ctx);
    for (let n = 1; n <= 3; n++) await playByPair(driver, ctx, n);
    const before = groupScores(ctx, await groupStandings(driver, tid));
    const res = await driver.rawRequest("PATCH", `/api/tournaments/${tid}/players/${pid(ctx, "A006")}`, { group: "A" });
    const after = groupScores(ctx, await groupStandings(driver, tid));
    test.info().annotations.push({ type: "S03-2", description: JSON.stringify({ status: res.status, before, after }) });
    const block = expectBlock(res, "WAM_GROUP_SCHEDULE_BOUND", false, { payload: true });
    expect(block.workarounds.map((w) => w.id)).toEqual(["openPairings", "copyTournament"]);
    expect(after).toEqual(before);
    // Clearing every group is refused the same way.
    expectBlock(await driver.rawRequest("DELETE", `/api/tournaments/${tid}/wam-groups`), "WAM_GROUP_SCHEDULE_BOUND", false);
    expect(groupScores(ctx, await groupStandings(driver, tid))).toEqual(before);
  });

  // S03-3 (fixed, altbach-day FINDING-31): a player who leaves after the
  // complete group phase (all played 3 games) no longer makes the WAM → Swiss
  // conversion claim CONVERT_WAM_GROUPS_UNEVEN ("players of smaller groups
  // have played fewer games"): a group's size counts its players who are
  // active or played (src/lib/wam/group-sizes.ts), not the active ones only.
  test("S03-3 (fixed): a withdrawal after the group phase does not trigger CONVERT_WAM_GROUPS_UNEVEN", async ({
    driver,
  }) => {
    test.setTimeout(120_000);
    const ctx = await wam(driver, { keys: GROUPS_AB });
    const tid = ctx.tournamentId;
    await createRound(driver, ctx);
    for (let n = 1; n <= 3; n++) await playByPair(driver, ctx, n);
    await expectStatus(driver, 200, "PATCH", `/api/tournaments/${tid}/players/${pid(ctx, "A004")}`, { active: false });
    const res = await convertType(driver, tid, { targetType: "SWISS", totalRounds: 5, acknowledge: ["CONVERT_AFTER_ROUNDS"] });
    test.info().annotations.push({ type: "S03-3", description: JSON.stringify(res.body).slice(0, 600) });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
  });

  // S03-4 (fixed, altbach-day FINDING-32): a cross-group game (accepted
  // WAM_CROSS_GROUP_GAME: "counts in no group table") lengthens neither
  // group: group B, whose only round-4 game is the play-off against group A,
  // keeps completedRounds 3 / totalRounds 3 (wam-calculator.ts
  // `countGroupRounds` counts a round for a group only with a game inside it
  // or a bye of one of its players; it once counted any pairing of a member).
  test("S03-4 (fixed): a cross-group game counts as a played round of neither group", async ({ driver }) => {
    test.setTimeout(120_000);
    const ctx = await wam(driver, { keys: GROUPS_AB });
    const tid = ctx.tournamentId;
    await createRound(driver, ctx);
    for (let n = 1; n <= 3; n++) await playByPair(driver, ctx, n);
    await createRound(driver, ctx, { manual: true, accept: ["TOURNAMENT_COMPLETED", "SCHEDULE_ALREADY_GENERATED"] });
    const edit = { additions: [{ whitePlayerId: pid(ctx, "A001"), blackPlayerId: pid(ctx, "A005"), boardNumber: 1 }] };
    await expectStatus(driver, 200, "PATCH", `/api/tournaments/${tid}/rounds/4/pairings?ack=WAM_CROSS_GROUP_GAME`, edit);
    const [row] = (await getRound(driver, ctx, 4)).pairings ?? [];
    await expectStatus(driver, 200, "PATCH", `/api/tournaments/${tid}/rounds/4`, { results: [{ pairingId: row.id, result: "WHITE_WIN" }] });
    const groups = await groupStandings(driver, tid);
    test.info().annotations.push({
      type: "S03-4",
      description: JSON.stringify([...groups.values()].map((g) => ({ ...g, standings: undefined }))),
    });
    expect(groups.get("A")).toMatchObject({ totalRounds: 3, completedRounds: 3 });
    expect(groups.get("B")).toMatchObject({ totalRounds: 3, completedRounds: 3 });
  });

  // S03-5 (fixed, altbach-day FINDING-33): the backup did not carry
  // Round.wamPhase, so a WAM imported as a new tournament / restored had every
  // round with wamPhase null instead of GROUP. The backup now carries every
  // column (src/lib/backup-fields.ts, pinned against Prisma's columns).
  test("S03-5 (fixed): backup → import as new keeps Round.wamPhase of a WAM", async ({ driver }) => {
    test.setTimeout(120_000);
    const ctx = await wam(driver, { keys: GROUPS_AB });
    await createRound(driver, ctx);
    for (let n = 1; n <= 3; n++) await playByPair(driver, ctx, n);
    const backup = await expectStatus(driver, 200, "GET", `/api/tournaments/${ctx.tournamentId}/export/backup`);
    const imported = await expectStatus(driver, 201, "POST", "/api/tournaments/import", backup.body);
    const copyId = (imported.body as { id: string }).id;
    const rows = await roundsOf(driver, copyId);
    test.info().annotations.push({ type: "S03-5", description: JSON.stringify(rows.map((r) => [r.roundNumber, r.wamPhase])) });
    expect(rows.map((r) => r.wamPhase)).toEqual(["GROUP", "GROUP", "GROUP"]);
  });
});
