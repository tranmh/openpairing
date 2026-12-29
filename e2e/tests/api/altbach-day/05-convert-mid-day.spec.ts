import { test, expect } from "../../../fixtures/base";
import { blockCodes, expectBlock, forceComplete, postRound, readiness } from "../../../helpers/blocks";
import { createEvent } from "../../../helpers/events";
import { expectMoved, movePlayers } from "../../../helpers/entrants";
import { playToTheEnd, roundStatuses, testCopyWithRounds } from "../../../helpers/test-copy";
import { setTournamentTypeDirect } from "../../../helpers/db-admin";
import { expectValidTrf } from "../../../helpers/assertions";
import { uniqueId } from "../../../helpers/unique-id";
import { TournamentBuilder } from "../../../data/tournament-builder";
import {
  backupRoundTrip,
  closingSweep,
  createAltbachTournament,
  createRound,
  getRound,
  keyOf,
  loadAltbach,
  pid,
  replayRound,
  scoresByKey,
  standingsRows,
  tracked,
  type AltbachContext,
  type Probe,
} from "../../../helpers/altbach";
import type { TournamentDriver } from "../../../drivers/tournament-driver";
import {
  asSwissSweep,
  auditEntries,
  call,
  convertType,
  expectNoServerErrors,
  expectStatus,
  generateSchedule,
  gamePairs,
  metPairs,
  pairedIds,
  playByPair,
  roundProbes,
  roundsOf,
  tournamentOf,
} from "./03-helpers";

/**
 * Type conversions in the middle of the Altbach day (PUT /api/tournaments/:id
 * { action: "convertType", targetType, totalRounds?, cutSize?, acknowledge? }),
 * on real players and, where the pair met in reality, real results:
 *
 * (a) A round robin of WAM groups A + B (8 players), 2 rounds → Swiss in place →
 *     Swiss rounds (preview, no rematches, Round.pairingSystem stamps) → round
 *     deletion latest first → back to a round robin (manual, pre-filled with
 *     pairs that have not met) → RR_SCHEDULE_FORCES_REMATCHES for an automatic
 *     mode → the round robin finished by hand.
 * (b) WJPT U12 Swiss, 3 rounds (engine) → knockout stage of the best 8 (seeds
 *     from the standings, the tie at the cut split by the tiebreaks) → a test
 *     copy played to the end → the bracket played → final ranking, prize list,
 *     public bracket / kiosk, backup → import; CONVERT_MULTI_STAGE afterwards.
 * (c) Refusals and their ways out: CONVERT_ROUND_IN_PROGRESS (delete / force-
 *     complete), CONVERT_FROM_KNOCKOUT (copy), CONVERT_REPLACES_STAGE_PLAN,
 *     CONVERT_FIDE_MODE (break-glass).
 * (d) Arbiter mistakes around a conversion: twice, back and forth, a late
 *     entrant with missed rounds, a withdrawal, a move to another tournament of
 *     the event, regenerate, a test copy, backup → import, reset.
 * (e) Type / stage mismatch on real data (STAGE_TYPE_MISMATCH,
 *     CONVERT_KEEP_PAIRING_SYSTEM).
 *
 * Every converted tournament ends with the closing sweep over its mixed
 * history (TRF, Excel, reports, public JSON, kiosk) and the audit entries.
 */

test.describe.configure({ retries: 0 });

const WAM = loadAltbach("wam");
/** WAM groups A and B: 8 rated players. */
const GROUPS_AB = WAM.players.filter((p) => p.group === "A" || p.group === "B").map((p) => p.key);
/** The ten rated U12 players (A127–A136), already in DWZ order. */
const U12_RATED = loadAltbach("wjpt-u12").players.filter((p) => p.dwz !== null).map((p) => p.key);

/** A round robin (standard mode) of groups A + B, its whole schedule paired; rounds 1..`played` with results by pair. */
async function roundRobinAB(driver: TournamentDriver, played: number): Promise<AltbachContext> {
  const ctx = await createAltbachTournament(driver, loadAltbach("wam"), {
    keys: GROUPS_AB,
    builder: (b) => b.roundRobin("standard").withRounds(7),
  });
  await createRound(driver, ctx);
  expect((await roundsOf(driver, ctx.tournamentId)).map((r) => r.pairingSystem)).toEqual(Array(7).fill("ROUND_ROBIN"));
  for (let n = 1; n <= played; n++) await playByPair(driver, ctx, n);
  return ctx;
}

/** WJPT U12 as a Swiss (unrated players sorted to the end), rounds 1..`played` paired by the engine with the recorded results. */
async function u12(driver: TournamentDriver, played: number, opts: { keys?: string[]; fields?: Record<string, unknown> } = {}) {
  const ctx = await createAltbachTournament(driver, loadAltbach("wjpt-u12"), {
    keys: opts.keys,
    fields: { unratedHandling: "SORT_TO_END", ...opts.fields },
  });
  for (let n = 1; n <= played; n++) await replayRound(driver, ctx, n, { mode: "engine" });
  return ctx;
}

/** Round number → the system that paired it. */
async function systems(driver: TournamentDriver, tid: string): Promise<Record<number, string | null | undefined>> {
  return Object.fromEntries((await roundsOf(driver, tid)).map((r) => [r.roundNumber, r.pairingSystem]));
}

/** Standings as [name, score] in rank order. */
async function table(driver: TournamentDriver, tid: string) {
  return (await standingsRows(driver, tid)).map((r) => [r.name, r.score]);
}

/**
 * The TOURNAMENT_TYPE_CONVERTED entries, oldest first: [system before, system
 * after, mode]. The entry records the pairing system (the type only where it
 * changes: an appended knockout stage keeps the type).
 */
async function conversions(driver: TournamentDriver, tid: string) {
  type Side = { type?: string; pairingSystem?: string };
  return (await auditEntries(driver, tid))
    .filter((a) => a.type === "TOURNAMENT_TYPE_CONVERTED")
    .map((a) => {
      const pl = a.payload as { before: Side; after: Side; meta: { mode: string } };
      return [pl.before.pairingSystem ?? pl.before.type, pl.after.pairingSystem ?? pl.after.type, pl.meta.mode];
    })
    .reverse();
}

/** Decisive results for every open game of round `n`: white wins, except the boards listed in `blackWins`. */
async function decide(driver: TournamentDriver, ctx: AltbachContext, n: number, blackWins: number[] = []) {
  const open = ((await getRound(driver, ctx, n)).pairings ?? []).filter((p) => p.blackPlayerId && p.result === "NOT_PLAYED");
  const results = open.map((p) => ({ pairingId: p.id, result: blackWins.includes(p.boardNumber) ? "BLACK_WIN" : "WHITE_WIN" }));
  if (results.length > 0) await expectStatus(driver, 200, "PATCH", `/api/tournaments/${ctx.tournamentId}/rounds/${n}`, { results });
}

test.describe("(a) round robin of groups A + B → Swiss → round robin again", () => {
  test("two rounds as a round robin, two as Swiss, then by hand as a round robin to the end", async ({ driver: raw }) => {
    test.setTimeout(400_000);
    const t = tracked(raw);
    const driver = t.driver;
    const ctx = await roundRobinAB(driver, 2);
    const tid = ctx.tournamentId;
    const path = (s: string) => `/api/tournaments/${tid}${s}`;
    const before = await table(driver, tid);

    await test.step("convert to Swiss: asked first — rounds 1–2 stay, the unplayed schedule 3–7 goes", async () => {
      const ask = await convertType(driver, tid, { targetType: "SWISS", totalRounds: 6 });
      expectBlock(ask, "CONVERT_AFTER_ROUNDS", true, { ack: true });
      expect((ask.body as { conversion: unknown }).conversion).toEqual({
        mode: "in-place",
        targetType: "SWISS",
        keptRounds: [1, 2],
        deletedRounds: [3, 4, 5, 6, 7],
        totalRounds: 6,
        stage: null,
      });
      expect(await roundsOf(driver, tid)).toHaveLength(7);
      const res = await convertType(driver, tid, { targetType: "SWISS", totalRounds: 6, acknowledge: ["CONVERT_AFTER_ROUNDS"] });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(res.body).toMatchObject({ type: "SWISS", rounds: 6, status: "IN_PROGRESS" });
      expect(await systems(driver, tid)).toEqual({ 1: "ROUND_ROBIN", 2: "ROUND_ROBIN" });
      expect(await table(driver, tid)).toEqual(before);
    });

    await test.step("the arbiter sends the same conversion again: SAME_TYPE, nothing changes", async () => {
      const again = await convertType(driver, tid, { targetType: "SWISS", totalRounds: 6, acknowledge: ["CONVERT_AFTER_ROUNDS"] });
      expect(again.status).toBe(400);
      expect(again.body).toMatchObject({ code: "SAME_TYPE" });
      expect(await conversions(driver, tid)).toEqual([["ROUND_ROBIN", "SWISS", "in-place"]]);
    });

    await test.step("'paired as Swiss' in readiness and the preview; the committed round is the previewed one", async () => {
      expect(await readiness(driver, tid)).toMatchObject({ ready: true, nextRoundNumber: 3, pairingSystem: "SWISS", blocks: [] });
      const preview = await postRound(driver, tid, { preview: true });
      expect(preview.status, JSON.stringify(preview.body)).toBe(200);
      const p = preview.body as {
        roundNumber: number;
        pairingSystem: string;
        previewHash: string;
        previewToken: string;
        rounds: { pairings: { whitePlayer: { id: string }; blackPlayer: { id: string } | null }[] }[];
      };
      expect(p).toMatchObject({ roundNumber: 3, pairingSystem: "SWISS" });
      const previewed = p.rounds[0].pairings.map((x) => [x.whitePlayer.id, x.blackPlayer?.id ?? null]);
      const met = await metPairs(driver, ctx, [1, 2]);
      for (const [w, b] of previewed) expect(met.has([w, b].sort().join("|")), "preview rematch").toBe(false);
      const commit = await postRound(driver, tid, { body: { previewHash: p.previewHash, previewToken: p.previewToken } });
      expect(commit.status, JSON.stringify(commit.body)).toBe(201);
      const r3 = await getRound(driver, ctx, 3);
      expect((r3.pairings ?? []).map((x) => [x.whitePlayerId, x.blackPlayerId])).toEqual(previewed);
      expect((r3 as { pairingSystem?: string }).pairingSystem).toBe("SWISS");
      await playByPair(driver, ctx, 3);
    });

    await test.step("round 4 paired, then the arbiter deletes — only the latest, unplayed round goes", async () => {
      expect((await postRound(driver, tid)).status).toBe(201);
      const r4 = await getRound(driver, ctx, 4);
      const met = await metPairs(driver, ctx, [1, 2, 3]);
      for (const pair of gamePairs(r4.pairings ?? [])) expect(met.has(pair), `R4 rematch ${pair}`).toBe(false);
      for (const n of [2, 3]) {
        const res = await driver.rawRequest("DELETE", path(`/rounds/${n}`));
        expect(res.status, `delete round ${n}: ${JSON.stringify(res.body)}`).toBe(400);
      }
      const del = await expectStatus(driver, 200, "DELETE", path("/rounds/4"));
      expect(del.body).toMatchObject({ scope: "single" });
      expect(await systems(driver, tid)).toEqual({ 1: "ROUND_ROBIN", 2: "ROUND_ROBIN", 3: "SWISS" });
      expect((await postRound(driver, tid)).status).toBe(201);
      await playByPair(driver, ctx, 4);
      expect(await systems(driver, tid)).toEqual({ 1: "ROUND_ROBIN", 2: "ROUND_ROBIN", 3: "SWISS", 4: "SWISS" });
    });

    await test.step("back to a round robin: in place, by hand, 7 rounds in all", async () => {
      const ask = await convertType(driver, tid, { targetType: "ROUND_ROBIN" });
      expectBlock(ask, "CONVERT_AFTER_ROUNDS", true);
      expect((ask.body as { conversion: unknown }).conversion).toMatchObject({ mode: "in-place", keptRounds: [1, 2, 3, 4], totalRounds: 7 });
      const res = await convertType(driver, tid, { targetType: "ROUND_ROBIN", acknowledge: ["CONVERT_AFTER_ROUNDS"] });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(res.body).toMatchObject({ type: "ROUND_ROBIN", rounds: 7, rrMode: "manual" });
      expect(await readiness(driver, tid)).toMatchObject({ ready: true, nextRoundNumber: 5, pairingSystem: "ROUND_ROBIN" });
    });

    await test.step("round 5 is pre-filled with pairs who have not met", async () => {
      expect((await postRound(driver, tid)).status).toBe(201);
      const r5 = await getRound(driver, ctx, 5);
      expect((r5 as { pairingSystem?: string }).pairingSystem).toBe("ROUND_ROBIN");
      const met = await metPairs(driver, ctx, [1, 2, 3, 4]);
      expect(gamePairs(r5.pairings ?? [])).toHaveLength(4);
      for (const pair of gamePairs(r5.pairings ?? [])) expect(met.has(pair), `R5 rematch ${pair}`).toBe(false);
      await playByPair(driver, ctx, 5);
    });

    await test.step("the arbiter switches the round robin back to the automatic mode: RR_SCHEDULE_FORCES_REMATCHES", async () => {
      await driver.updateTournament(tid, { rrMode: "standard" });
      const ready = await readiness(driver, tid);
      expect(blockCodes(ready)).toEqual(["RR_SCHEDULE_FORCES_REMATCHES"]);
      const block = expectBlock(await postRound(driver, tid), "RR_SCHEDULE_FORCES_REMATCHES", false, { payload: true });
      expect(block.workarounds.map((w) => w.id)).toEqual(["pairManually", "openSettings"]);
      expect(await roundsOf(driver, tid)).toHaveLength(5);
      await driver.updateTournament(tid, { rrMode: "manual" });
    });

    await test.step("rounds 6 and 7 by hand (pre-filled): every pair has met at most once", async () => {
      const filled: number[] = [];
      for (const n of [6, 7]) {
        expect((await postRound(driver, tid)).status).toBe(201);
        const round = await getRound(driver, ctx, n);
        filled.push(gamePairs(round.pairings ?? []).length);
        await playByPair(driver, ctx, n);
      }
      test.info().annotations.push({ type: "rr-prefill-games", description: JSON.stringify(filled) });
      const all = new Map<string, number>();
      for (let n = 1; n <= 7; n++) {
        for (const pair of gamePairs((await getRound(driver, ctx, n)).pairings ?? [])) all.set(pair, (all.get(pair) ?? 0) + 1);
      }
      expect([...all.values()].filter((c) => c > 1)).toEqual([]);
      expect(await systems(driver, tid)).toEqual({
        1: "ROUND_ROBIN",
        2: "ROUND_ROBIN",
        3: "SWISS",
        4: "SWISS",
        5: "ROUND_ROBIN",
        6: "ROUND_ROBIN",
        7: "ROUND_ROBIN",
      });
    });

    await test.step("audit: two conversions, both accepted", async () => {
      expect(await conversions(driver, tid)).toEqual([
        ["ROUND_ROBIN", "SWISS", "in-place"],
        ["SWISS", "ROUND_ROBIN", "in-place"],
      ]);
    });

    await test.step("closing sweep over the mixed history", async () => {
      await closingSweep(driver, asSwissSweep(ctx, 7), { expectedOverrides: ["PARTICIPANTS_NOT_SORTED", "CONVERT_AFTER_ROUNDS"] });
    });
    t.expectNoServerErrors();
  });
});

test.describe("(b) WJPT U12: Swiss → knockout of the best eight", () => {
  test("seeds from the standings, a test copy played out, the bracket played, every surface", async ({ driver: raw }) => {
    test.setTimeout(500_000);
    const t = tracked(raw);
    const driver = t.driver;
    const ctx = await u12(driver, 3);
    const tid = ctx.tournamentId;
    const slug = ctx.publicSlug;
    let ranking: string[] = [];
    let stages: { id: string; pairingSystem: string; status: string; _count?: { slots: number } }[] = [];

    await test.step("three Swiss rounds: the engine paired as SwissChess did", async () => {
      for (let n = 1; n <= 3; n++) expect((await getRound(driver, ctx, n)).status).toBe("COMPLETED");
      const rows = await standingsRows(driver, tid);
      ranking = rows.map((r) => keyOf(ctx, r.playerId));
      // The cut falls on a tie on points (1.5) that the Buchholz splits.
      expect(rows[7].score).toBe(rows[8].score);
      expect(rows[7].rank).toBeLessThan(rows[8].rank);
    });

    await test.step("convert to knockout, cut 8: asked first, then an appended stage closed at once", async () => {
      const noCut = await convertType(driver, tid, { targetType: "KNOCKOUT", acknowledge: ["CONVERT_AFTER_ROUNDS"] });
      expect(noCut.status).toBe(400);
      expect(noCut.body).toMatchObject({ code: "CUT_SIZE_REQUIRED" });
      const tooBig = await convertType(driver, tid, { targetType: "KNOCKOUT", cutSize: 16, acknowledge: ["CONVERT_AFTER_ROUNDS"] });
      expect(tooBig.body).toMatchObject({ code: "CUT_SIZE_INVALID" });
      const ask = await convertType(driver, tid, { targetType: "KNOCKOUT", cutSize: 8 });
      expectBlock(ask, "CONVERT_AFTER_ROUNDS", true);
      expect((ask.body as { conversion: unknown }).conversion).toEqual({
        mode: "append-stage",
        targetType: "KNOCKOUT",
        keptRounds: [1, 2, 3],
        deletedRounds: [],
        totalRounds: 6,
        // `perGroup`: the qualifiers of each group of a grouped stage 0, null
        // for a Swiss (added by c8cc92e5, WAM → knockout cut per group).
        stage: { pairingSystem: "KNOCKOUT", cutSize: 8, perGroup: null, rounds: 3 },
      });
      const res = await convertType(driver, tid, { targetType: "KNOCKOUT", cutSize: 8, acknowledge: ["CONVERT_AFTER_ROUNDS"] });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      // The type stays stage 0's system.
      expect(res.body).toMatchObject({ type: "SWISS", rounds: 6 });
      stages = ((await call(driver, "GET", `/api/tournaments/${tid}/stages`)).body as { stages: typeof stages }).stages;
      expect(stages.map((s) => [s.pairingSystem, s.status, s._count?.slots])).toEqual([
        ["SWISS", "COMPLETED", 0],
        ["KNOCKOUT", "PENDING", 8],
      ]);
      expect(await readiness(driver, tid)).toMatchObject({ ready: true, nextRoundNumber: 4, pairingSystem: "KNOCKOUT" });
      expect(await conversions(driver, tid)).toEqual([["SWISS", "KNOCKOUT", "append-stage"]]);
    });

    await test.step("round 4: 1–8, 4–5, 2–7, 3–6 by the Swiss standings", async () => {
      expect((await postRound(driver, tid)).status).toBe(201);
      const r4 = await getRound(driver, ctx, 4);
      expect((r4 as { pairingSystem?: string }).pairingSystem).toBe("KNOCKOUT");
      const pairs = (r4.pairings ?? [])
        .sort((a, b) => a.boardNumber - b.boardNumber)
        .map((p) => [ranking.indexOf(keyOf(ctx, p.whitePlayerId)) + 1, ranking.indexOf(keyOf(ctx, p.blackPlayerId)) + 1]);
      expect(pairs).toEqual([
        [1, 8],
        [4, 5],
        [2, 7],
        [3, 6],
      ]);
      // The seven players below the cut are not in the bracket.
      for (const k of ranking.slice(8)) expect(pairedIds(r4.pairings ?? [])).not.toContain(pid(ctx, k));
    });

    await test.step("a test copy of the converted tournament, played to the end; the original untouched", async () => {
      const copyId = await testCopyWithRounds(driver, tid);
      const end = await playToTheEnd(driver, copyId);
      expect(end.status, JSON.stringify(end.body)).toBeGreaterThanOrEqual(300);
      expect([...(await roundStatuses(driver, copyId)).values()]).toEqual(Array(6).fill("COMPLETED"));
      expect((await tournamentOf(driver, copyId)).status).toBe("COMPLETED");
      const statuses = await roundStatuses(driver, tid);
      expect([...statuses.entries()]).toEqual([
        [1, "COMPLETED"],
        [2, "COMPLETED"],
        [3, "COMPLETED"],
        [4, "PAIRED"],
      ]);
    });

    let champion = "";
    await test.step("the bracket played: the 3rd seed falls in round 4, white wins every other game", async () => {
      // Board 4 is 3–6: the sixth seed wins.
      await decide(driver, ctx, 4, [4]);
      for (const n of [5, 6]) {
        expect((await postRound(driver, tid)).status).toBe(201);
        await decide(driver, ctx, n);
      }
      const final = await getRound(driver, ctx, 6);
      expect(final.pairings).toHaveLength(1);
      champion = keyOf(ctx, final.pairings![0].whitePlayerId);
      expect([ranking[0], ranking[1], ranking[3], ranking[5]]).toContain(champion);
      const done = await postRound(driver, tid);
      expect(done.status, JSON.stringify(done.body)).toBe(200);
      expect((await tournamentOf(driver, tid)).status).toBe("COMPLETED");
    });

    await test.step("final ranking: the bracket first, the Swiss field after it", async () => {
      const res = await expectStatus(driver, 200, "GET", `/api/tournaments/${tid}/standings?view=final`);
      const body = res.body as { status: string; entries: { playerId: string; rank: number; exitStageIndex: number }[] };
      expect(body.status).toBe("FINAL");
      const byRank = body.entries.map((e) => [e.rank, keyOf(ctx, e.playerId), e.exitStageIndex]);
      expect(byRank).toHaveLength(15);
      expect(byRank[0]).toEqual([1, champion, 1]);
      expect(body.entries.filter((e) => e.exitStageIndex === 1)).toHaveLength(8);
      // The non-qualifiers keep their Swiss order after the bracket.
      expect(body.entries.filter((e) => e.exitStageIndex === 0).map((e) => keyOf(ctx, e.playerId))).toEqual(ranking.slice(8));
      const stage = await expectStatus(driver, 200, "GET", `/api/tournaments/${tid}/standings?stageId=${stages[1].id}`);
      const rows = (stage.body as { decided: boolean; rows: { playerId: string; rank: number }[] });
      expect(rows.decided).toBe(true);
      expect(rows.rows).toHaveLength(8);
      expect(rows.rows[0]).toMatchObject({ rank: 1, playerId: pid(ctx, champion) });
    });

    await test.step("public bracket, kiosk bracket snapshot, prize list", async () => {
      const bracket = await expectStatus(driver, 200, "GET", `/api/public/tournaments/${slug}/bracket.json`);
      const data = (bracket.body as { data: { rounds: { roundNumber: number; matches: unknown[] }[] } }).data;
      expect(data.rounds.map((r) => [r.roundNumber, r.matches.length])).toEqual([
        [4, 4],
        [5, 2],
        [6, 1],
      ]);
      await expectStatus(driver, 200, "GET", `/api/public/tournaments/${slug}/snapshot/ko-bracket`);
      const prizes = await expectStatus(driver, 200, "GET", `/api/tournaments/${tid}/prizes`);
      test.info().annotations.push({ type: "prizes", description: JSON.stringify(prizes.body).slice(0, 500) });
    });

    await test.step("a second conversion of the pipeline: CONVERT_MULTI_STAGE", async () => {
      const block = expectBlock(
        await convertType(driver, tid, { targetType: "ROUND_ROBIN", acknowledge: ["CONVERT_AFTER_ROUNDS"] }),
        "CONVERT_MULTI_STAGE",
        false,
        { payload: true },
      );
      expect(block.workarounds.map((w) => w.id)).toEqual(["openSettings", "copyTournament"]);
    });

    await test.step("backup → import as new: the same rounds by system, the same standings", async () => {
      const { importedId, original, copy } = await backupRoundTrip(driver, ctx);
      expect(copy).toEqual(original);
      expect(await systems(driver, importedId)).toEqual(await systems(driver, tid));
      const finalOf = async (id: string) =>
        ((await call(driver, "GET", `/api/tournaments/${id}/standings?view=final`)).body as { entries: { rank: number }[] }).entries.map(
          (e) => e.rank,
        );
      expect(await finalOf(importedId)).toEqual(await finalOf(tid));
    });

    await test.step("closing sweep over Swiss + knockout", async () => {
      const p = `/api/public/tournaments/${slug}`;
      const extra: Probe[] = [
        ...roundProbes(tid, 4, 6),
        { name: "public bracket.json", path: `${p}/bracket.json`, kind: "json", expect: "ok" },
        { name: "kiosk snapshot ko-bracket", path: `${p}/snapshot/ko-bracket`, kind: "json", expect: "ok" },
        { name: "final standings", path: `/api/tournaments/${tid}/standings?view=final`, kind: "json", expect: "ok" },
        { name: "public page standings", path: `/public/tournaments/${slug}/standings`, kind: "html", expect: "lt500" },
      ];
      // A pipeline's TRF16 is one file per stage: the plain export answers an
      // explained 400 ("choose a stage", ?stageId=) — probed below per stage.
      const pipelineCtx = { ...ctx, fixture: { ...ctx.fixture, type: "WAM" as const } };
      const sweep = await closingSweep(driver, pipelineCtx, { extra, expectedOverrides: ["CONVERT_AFTER_ROUNDS"] });
      expect(sweep.probes.find((x) => x.name === "export trf")?.status).toBe(400);
      const swissTrf = await expectStatus(driver, 200, "GET", `/api/tournaments/${tid}/export/trf?stageId=${stages[0].id}`);
      expectValidTrf(String(swissTrf.body), 15);
      const koTrf = await driver.rawRequest("GET", `/api/tournaments/${tid}/export/trf?stageId=${stages[1].id}`);
      expect(koTrf.status, String(koTrf.body).slice(0, 300)).toBeLessThan(500);
      test.info().annotations.push({ type: "ko-stage-trf", description: `${koTrf.status} ${String(koTrf.body).slice(0, 200)}` });
    });
    t.expectNoServerErrors();
  });

  // S05-1 (fixed, altbach-day FINDING-30): while the first bracket round is
  // paired and unplayed, the knockout stage's standings (GET …/standings, the
  // active stage) listed only the four white players, all "rank 2". The
  // bracket ranking (src/lib/knockout/bracket-ranking.ts) lists every
  // entrant; nobody is out yet, so all eight share rank 1.
  test("S05-1 (fixed): knockout stage standings before any result list all 8 entrants, level at rank 1", async ({ driver }) => {
    test.setTimeout(240_000);
    const ctx = await u12(driver, 3);
    const tid = ctx.tournamentId;
    const res = await convertType(driver, tid, { targetType: "KNOCKOUT", cutSize: 8, acknowledge: ["CONVERT_AFTER_ROUNDS"] });
    expect(res.status).toBe(200);
    expect((await postRound(driver, tid)).status).toBe(201);
    const stage = await expectStatus(driver, 200, "GET", `/api/tournaments/${tid}/standings`);
    const rows = (stage.body as { rows: { playerId: string; rank: number }[] }).rows;
    test.info().annotations.push({ type: "S05-1", description: JSON.stringify(rows.map((r) => [keyOf(ctx, r.playerId), r.rank])) });
    expect(rows).toHaveLength(8);
    expect(rows.map((r) => r.rank)).toEqual([1, 1, 1, 1, 1, 1, 1, 1]);
  });
});

test.describe("(c) refusals and their ways out", () => {
  test("CONVERT_ROUND_IN_PROGRESS: delete the round or force-complete it, then convert", async ({ driver: raw }) => {
    test.setTimeout(300_000);
    const t = tracked(raw);
    const driver = t.driver;
    const ctx = await u12(driver, 3);
    const tid = ctx.tournamentId;
    const firstResult = async () => {
      expect((await postRound(driver, tid)).status).toBe(201);
      const [game] = ((await getRound(driver, ctx, 4)).pairings ?? []).filter((p) => p.blackPlayerId);
      await expectStatus(driver, 200, "PATCH", `/api/tournaments/${tid}/rounds/4`, { results: [{ pairingId: game.id, result: "DRAW" }] });
      expect((await getRound(driver, ctx, 4)).status).toBe("IN_PROGRESS");
    };

    await firstResult();
    await test.step("round 4 under way: explained with its ways out, accepting does not help", async () => {
      const res = await convertType(driver, tid, {
        targetType: "ROUND_ROBIN",
        acknowledge: ["CONVERT_AFTER_ROUNDS", "CONVERT_ROUND_IN_PROGRESS"],
      });
      const block = expectBlock(res, "CONVERT_ROUND_IN_PROGRESS", false, { payload: true });
      expect(block.workarounds.map((w) => [w.id, w.params?.roundNumber ?? null])).toEqual([
        ["enterResults", 4],
        ["forceCompleteRound", 4],
        ["deleteRound", 4],
        ["openPairings", null],
      ]);
      expect((await tournamentOf(driver, tid)).type).toBe("SWISS");
    });

    await test.step("way out 1: delete round 4 — the conversion then keeps rounds 1–3", async () => {
      await expectStatus(driver, 200, "DELETE", `/api/tournaments/${tid}/rounds/4`);
      const ask = await convertType(driver, tid, { targetType: "ROUND_ROBIN" });
      expectBlock(ask, "CONVERT_AFTER_ROUNDS", true);
      expect((ask.body as { conversion: { keptRounds: number[] } }).conversion.keptRounds).toEqual([1, 2, 3]);
    });

    await firstResult();
    await test.step("way out 2: force-complete round 4 — the conversion keeps rounds 1–4", async () => {
      const done = await forceComplete(driver, tid, 4, { ack: ["FORCE_COMPLETE_ROUND"] });
      expect(done.status, JSON.stringify(done.body)).toBe(200);
      const res = await convertType(driver, tid, { targetType: "ROUND_ROBIN", acknowledge: ["CONVERT_AFTER_ROUNDS"] });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(res.body).toMatchObject({ type: "ROUND_ROBIN", rrMode: "manual", rounds: 15 });
      expect(await systems(driver, tid)).toEqual({ 1: "SWISS", 2: "SWISS", 3: "SWISS", 4: "SWISS" });
      // Round 5: a round robin pre-filled with pairs who have not met (15 players: one bye).
      expect((await postRound(driver, tid)).status).toBe(201);
      const r5 = await getRound(driver, ctx, 5);
      const met = await metPairs(driver, ctx, [1, 2, 3, 4]);
      for (const pair of gamePairs(r5.pairings ?? [])) expect(met.has(pair)).toBe(false);
    });

    await test.step("closing sweep", async () => {
      await closingSweep(driver, asSwissSweep(ctx, 5), { expectedOverrides: ["FORCE_COMPLETE_ROUND", "CONVERT_AFTER_ROUNDS"] });
    });
    t.expectNoServerErrors();
  });

  test("CONVERT_FROM_KNOCKOUT: the U12 as a knockout after round 1 — the copy is the way out", async ({ driver: raw }) => {
    test.setTimeout(240_000);
    const t = tracked(raw);
    const driver = t.driver;
    const ctx = await createAltbachTournament(driver, loadAltbach("wjpt-u12"), {
      builder: (b) => b.knockout(),
      fields: { unratedHandling: "SORT_TO_END" },
    });
    const tid = ctx.tournamentId;
    await createRound(driver, ctx);
    const r1 = await getRound(driver, ctx, 1);
    // 15 players in a bracket of 16: the top seed has the bye.
    expect((r1.pairings ?? []).filter((p) => p.blackPlayerId === null).map((p) => keyOf(ctx, p.whitePlayerId))).toEqual(["A127"]);
    // A plain knockout's standings with round 1 paired and unplayed (S05-1).
    const plain = await expectStatus(driver, 200, "GET", `/api/tournaments/${tid}/standings`);
    test.info().annotations.push({ type: "plain-ko-standings-before-results", description: JSON.stringify(plain.body).slice(0, 700) });
    await decide(driver, ctx, 1);
    const block = expectBlock(
      await convertType(driver, tid, { targetType: "SWISS", totalRounds: 5, acknowledge: ["CONVERT_AFTER_ROUNDS"] }),
      "CONVERT_FROM_KNOCKOUT",
      false,
      { payload: true },
    );
    expect(block.workarounds.map((w) => w.id)).toEqual(["copyTournament", "openPairings"]);
    expect((await tournamentOf(driver, tid)).type).toBe("KNOCKOUT");
    // The way out: a copy (no rounds) converted before its round 1.
    const copy = await expectStatus(driver, 201, "POST", `/api/tournaments/${tid}/copy`, {});
    const copyId = (copy.body as { id: string }).id;
    const res = await convertType(driver, copyId, { targetType: "SWISS" });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const r = await postRound(driver, copyId);
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(await systems(driver, copyId)).toEqual({ 1: "SWISS" });
    t.expectNoServerErrors();
  });

  test("before round 1: a stage plan is replaced (CONVERT_REPLACES_STAGE_PLAN)", async ({ driver: raw }) => {
    test.setTimeout(180_000);
    const t = tracked(raw);
    const driver = t.driver;
    const ctx = await createAltbachTournament(driver, loadAltbach("wjpt-u12"), { fields: { unratedHandling: "SORT_TO_END" } });
    const tid = ctx.tournamentId;
    await expectStatus(driver, 201, "POST", `/api/tournaments/${tid}/stages/from-preset`, { preset: "SWISS_TO_KO", registrationCount: 15 });
    const ask = await convertType(driver, tid, { targetType: "ROUND_ROBIN" });
    expectBlock(ask, "CONVERT_REPLACES_STAGE_PLAN", true, { ack: true });
    const res = await convertType(driver, tid, { targetType: "ROUND_ROBIN", acknowledge: ["CONVERT_REPLACES_STAGE_PLAN"] });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toMatchObject({ type: "ROUND_ROBIN", rounds: 14 });
    const st = (await call(driver, "GET", `/api/tournaments/${tid}/stages`)).body as { stages: { pairingSystem: string }[] };
    expect(st.stages.map((s) => s.pairingSystem)).toEqual(["ROUND_ROBIN"]);
    // The whole schedule in one transaction (105 games): once S03-6 (fixed).
    const r1 = await generateSchedule(t, tid, { ack: ["PARTICIPANTS_NOT_SORTED"] });
    expect(r1.status, JSON.stringify(r1.body)).toBe(201);
    // 15 players: 15 rounds of 7 games and a bye.
    expect((await roundsOf(driver, tid)).length).toBe(15);
    expect(await conversions(driver, tid)).toEqual([["SWISS", "ROUND_ROBIN", "in-place"]]);
    expectNoServerErrors(t);
  });

  test("FIDE mode: leaving Swiss after two rounds is the break-glass (CONVERT_FIDE_MODE)", async ({ driver: raw }) => {
    test.setTimeout(240_000);
    const t = tracked(raw);
    const driver = t.driver;
    const ctx = await u12(driver, 2, { keys: U12_RATED, fields: { fideMode: "ACTIVE" } });
    const tid = ctx.tournamentId;
    expect((await tournamentOf(driver, tid)).fideMode).toBe("ACTIVE");
    // First what stays and goes, then the FIDE break-glass.
    expectBlock(await convertType(driver, tid, { targetType: "ROUND_ROBIN" }), "CONVERT_AFTER_ROUNDS", true);
    const fide = expectBlock(
      await convertType(driver, tid, { targetType: "ROUND_ROBIN", acknowledge: ["CONVERT_AFTER_ROUNDS"] }),
      "CONVERT_FIDE_MODE",
      true,
    );
    expect(fide.ack).toBe("FIDE_MODE_LOCKED");
    expect((await tournamentOf(driver, tid)).type).toBe("SWISS");
    const res = await convertType(driver, tid, { targetType: "ROUND_ROBIN", acknowledge: ["CONVERT_AFTER_ROUNDS"], breakGlass: true });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const after = await tournamentOf(driver, tid);
    expect(after).toMatchObject({ type: "ROUND_ROBIN", fideMode: "REVOKED", rrMode: "manual" });
    expect(await conversions(driver, tid)).toEqual([["SWISS", "ROUND_ROBIN", "in-place"]]);
    const overrides = (await auditEntries(driver, tid)).filter((a) => a.type === "BLOCK_OVERRIDDEN").map((a) => a.payload?.meta?.block);
    expect(overrides).toEqual(expect.arrayContaining(["CONVERT_AFTER_ROUNDS", "CONVERT_FIDE_MODE"]));
    expect((await postRound(driver, tid)).status).toBe(201);
    const r3 = await getRound(driver, ctx, 3);
    const met = await metPairs(driver, ctx, [1, 2]);
    for (const pair of gamePairs(r3.pairings ?? [])) expect(met.has(pair)).toBe(false);
    t.expectNoServerErrors();
  });
});

test.describe("(d) arbiter mistakes around a conversion", () => {
  test("back and forth, a late entrant, a withdrawal, a move, regenerate, test copy, backup, reset", async ({ driver: raw }) => {
    test.setTimeout(500_000);
    const t = tracked(raw);
    const driver = t.driver;
    const event = await createEvent(driver, { name: `Altbach mistakes ${uniqueId()}` });
    const ctx = await createAltbachTournament(driver, loadAltbach("wam"), {
      keys: GROUPS_AB,
      eventId: event.id,
      builder: (b) => b.roundRobin("standard").withRounds(7),
    });
    const tid = ctx.tournamentId;
    const path = (s: string) => `/api/tournaments/${tid}${s}`;
    await createRound(driver, ctx);
    for (const n of [1, 2]) await playByPair(driver, ctx, n);
    const before = await table(driver, tid);
    let lateId = "";

    await test.step("RR → Swiss → RR → Swiss without a round in between: rounds 1–2 and the table unchanged", async () => {
      const ack = { acknowledge: ["CONVERT_AFTER_ROUNDS"] };
      for (const targetType of ["SWISS", "ROUND_ROBIN", "SWISS"]) {
        const res = await convertType(driver, tid, { targetType, totalRounds: targetType === "SWISS" ? 5 : undefined, ...ack });
        expect(res.status, `${targetType}: ${JSON.stringify(res.body)}`).toBe(200);
        expect(await systems(driver, tid)).toEqual({ 1: "ROUND_ROBIN", 2: "ROUND_ROBIN" });
        expect(await table(driver, tid)).toEqual(before);
      }
      expect(await conversions(driver, tid)).toEqual([
        ["ROUND_ROBIN", "SWISS", "in-place"],
        ["SWISS", "ROUND_ROBIN", "in-place"],
        ["ROUND_ROBIN", "SWISS", "in-place"],
      ]);
      expect(await tournamentOf(driver, tid)).toMatchObject({ type: "SWISS", rounds: 5 });
    });

    await test.step("a late entrant right after the conversion: the round-robin rounds count as missed rounds", async () => {
      const res = await expectStatus(driver, 201, "POST", path("/players"), {
        name: "Player L05",
        ratingNational: 1500,
        ratingInternational: 0,
        missedRounds: [
          { roundNumber: 1, result: "ZERO_POINT_BYE" },
          { roundNumber: 2, result: "HALF_POINT_BYE" },
        ],
      });
      const body = res.body as { id: string; notice: unknown };
      lateId = body.id;
      expect(body.notice ?? null).toBeNull();
      const rows = [1, 2].map(async (n) => ((await getRound(driver, ctx, n)).pairings ?? []).find((p) => p.whitePlayerId === lateId)?.result);
      expect(await Promise.all(rows)).toEqual(["ZERO_POINT_BYE", "HALF_POINT_BYE"]);
      expect((await standingsRows(driver, tid)).find((r) => r.playerId === lateId)?.score).toBe(0.5);
    });

    let otherId = "";
    await test.step("a withdrawal and a move to another tournament of the event", async () => {
      await expectStatus(driver, 200, "PATCH", path(`/players/${pid(ctx, "A008")}`), { active: false });
      const other = await expectStatus(driver, 201, "POST", "/api/tournaments", {
        ...new TournamentBuilder().swiss().withRounds(3).withName(`Altbach side event ${uniqueId()}`).withDates("2026-06-14").build(),
        eventId: event.id,
      });
      otherId = (other.body as { id: string }).id;
      expectBlock(await movePlayers(driver, tid, otherId, [pid(ctx, "A007")]), "MOVE_SOURCE_STARTED", true);
      const moved = expectMoved(await movePlayers(driver, tid, otherId, [pid(ctx, "A007")], { acknowledge: ["MOVE_SOURCE_STARTED"] }));
      expect(moved.moves[0]).toMatchObject({ mode: "copied" });
      const players = (await call(driver, "GET", path("/players"))).body as { id: string; active: boolean }[];
      expect(players.filter((p) => p.active)).toHaveLength(7);
    });

    await test.step("round 3 by the Swiss engine, regenerated once: the late entrant in, the two who left out", async () => {
      expect((await postRound(driver, tid)).status).toBe(201);
      const check = async () => {
        const r3 = await getRound(driver, ctx, 3);
        const ids = pairedIds(r3.pairings ?? []);
        expect(ids).toContain(lateId);
        expect(ids).not.toContain(pid(ctx, "A008"));
        expect(ids).not.toContain(pid(ctx, "A007"));
        expect(ids).toHaveLength(7);
        const met = await metPairs(driver, ctx, [1, 2]);
        for (const pair of gamePairs(r3.pairings ?? [])) expect(met.has(pair), `rematch ${pair}`).toBe(false);
        expect((r3 as { pairingSystem?: string }).pairingSystem).toBe("SWISS");
      };
      await check();
      const regen = await expectStatus(driver, 200, "POST", path("/rounds/3/regenerate"), {});
      expect(regen.body).toBeTruthy();
      await check();
      await playByPair(driver, ctx, 3);
    });

    await test.step("a test copy with rounds, played to the end; the original stays at round 3", async () => {
      const copyId = await testCopyWithRounds(driver, tid);
      expect(await systems(driver, copyId)).toEqual(await systems(driver, tid));
      await playToTheEnd(driver, copyId);
      expect([...(await roundStatuses(driver, copyId)).values()]).toEqual(Array(5).fill("COMPLETED"));
      expect(await systems(driver, copyId)).toEqual({ 1: "ROUND_ROBIN", 2: "ROUND_ROBIN", 3: "SWISS", 4: "SWISS", 5: "SWISS" });
      expect([...(await roundStatuses(driver, tid)).keys()]).toEqual([1, 2, 3]);
    });

    await test.step("backup → import as new: the mixed history and the same standings", async () => {
      const { importedId, original, copy } = await backupRoundTrip(driver, ctx);
      expect(copy).toEqual(original);
      expect(await systems(driver, importedId)).toEqual({ 1: "ROUND_ROBIN", 2: "ROUND_ROBIN", 3: "SWISS" });
      // The imported tournament goes on as a Swiss over the same history.
      const r4 = await postRound(driver, importedId);
      expect(r4.status, JSON.stringify(r4.body)).toBe(201);
    });

    await test.step("closing sweep", async () => {
      // The late entrant is a TRF line of its own (9 players).
      const sweepCtx = { ...asSwissSweep(ctx, 3), playerIdByKey: new Map([...ctx.playerIdByKey, ["L05", lateId]]) };
      await closingSweep(driver, sweepCtx, {
        expectedOverrides: ["PARTICIPANTS_NOT_SORTED", "CONVERT_AFTER_ROUNDS", "MOVE_SOURCE_STARTED"],
      });
    });

    await test.step("reset after the conversion: every round gone, the tournament starts over as a Swiss", async () => {
      const res = await expectStatus(driver, 200, "POST", path("/reset"), { confirmSlug: ctx.publicSlug });
      expect(res.body).toBeTruthy();
      expect(await roundsOf(driver, tid)).toEqual([]);
      expect(await tournamentOf(driver, tid)).toMatchObject({ type: "SWISS", status: "SETUP" });
      const st = (await call(driver, "GET", path("/stages"))).body as { stages: { pairingSystem: string }[] };
      expect(st.stages.map((s) => s.pairingSystem)).toEqual(["SWISS"]);
      const r1 = await postRound(driver, tid, { ack: ["PARTICIPANTS_NOT_SORTED"] });
      expect(r1.status, JSON.stringify(r1.body)).toBe(201);
      expect(await systems(driver, tid)).toEqual({ 1: "SWISS" });
    });
    t.expectNoServerErrors();
  });
});

test.describe("(e) type and stage disagree on real data", () => {
  test("the round robin's type rewritten to SWISS: explained everywhere, repaired by keeping the round-robin system", async ({
    driver: raw,
  }) => {
    test.setTimeout(240_000);
    const t = tracked(raw);
    const driver = t.driver;
    const ctx = await roundRobinAB(driver, 2);
    const tid = ctx.tournamentId;
    await setTournamentTypeDirect(tid, "SWISS");

    const ready = await readiness(driver, tid);
    expect(blockCodes(ready)).toContain("STAGE_TYPE_MISMATCH");
    const block = expectBlock(await postRound(driver, tid), "STAGE_TYPE_MISMATCH", false, { payload: true });
    expect(block.workarounds.map((w) => [w.id, w.href ?? null])).toContainEqual(["repairTypeMismatch", `/tournaments/${tid}?convert=repair`]);

    const ask = await convertType(driver, tid, { targetType: "ROUND_ROBIN" });
    expectBlock(ask, "CONVERT_KEEP_PAIRING_SYSTEM", true, { ack: true });
    expect((ask.body as { conversion: unknown }).conversion).toMatchObject({ mode: "adopt-stage", keptRounds: [1, 2, 3, 4, 5, 6, 7] });
    const res = await convertType(driver, tid, { targetType: "ROUND_ROBIN", acknowledge: ["CONVERT_KEEP_PAIRING_SYSTEM"] });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toMatchObject({ type: "ROUND_ROBIN", rounds: 7 });
    expect((await readiness(driver, tid)).blocks.map((b) => b.block.code)).not.toContain("STAGE_TYPE_MISMATCH");
    // The schedule goes on where it was.
    for (let n = 3; n <= 7; n++) await playByPair(driver, ctx, n);
    expect((await tournamentOf(driver, tid)).status).toBe("COMPLETED");
    const scores = await scoresByKey(driver, ctx);
    expect(Object.values(scores).reduce((s, x) => s + x, 0)).toBe(28);
    expect(await conversions(driver, tid)).toEqual([["SWISS", "ROUND_ROBIN", "adopt-stage"]]);
    await closingSweep(driver, asSwissSweep(ctx, 7), { expectedOverrides: ["CONVERT_KEEP_PAIRING_SYSTEM"] });
    t.expectNoServerErrors();
  });
});
