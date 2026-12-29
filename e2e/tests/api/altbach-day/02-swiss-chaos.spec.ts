import { test, expect } from "../../../fixtures/base";
import type { RoundData, TournamentDriver } from "../../../drivers/tournament-driver";
import {
  blockCodes,
  expectBlock,
  expectBlocked,
  forceComplete,
  postRound,
  readiness,
  type BlockedBody,
} from "../../../helpers/blocks";
import { missedRounds, putMissedRounds, setActive } from "../../../helpers/entrants";
import {
  applyWithdrawals,
  closingSweep,
  keyOf,
  loadAltbach,
  overriddenBlocks,
  pid,
  replayRound,
  tracked,
  type AltbachContext,
} from "../../../helpers/altbach";
import {
  activeKeys,
  createAltbachField,
  expectRoundSane,
  expectSurfacesAgree,
  forget,
  gamesOf,
  listPlayers,
  pairKey,
  playOpenGames,
  putSettings,
  remember,
  roundRows,
  startedRounds,
  surfacePoints,
  syncSweepRounds,
  tournamentState,
} from "./02-helpers";

/**
 * The Altbach day, SSGT grades 3-7 (14 unrated school children, categories
 * "Kl 3/4" / "Kl 5/7", A171 withdrawn after round 2), individual SWISS,
 * paired by the app's engine: the arbiter's messy day, every mistake and
 * correction an arbiter can reach, chained in one tournament per leg.
 *
 * The field is unrated: every tournament is created with `unratedHandling:
 * SORT_TO_END` (the default refuses round 1 with the explained
 * NO_RATING_FOR_DISPLAY, FINDING-03).
 *
 * Legs (one tournament each):
 * - start: list imported back to front → PARTICIPANTS_NOT_SORTED (preview,
 *   `?force=1`, `?ack=`), round 1 deleted twice (start over), resort with
 *   another criterion, the unrated lottery (needs "rating required"), then
 *   preview round 2 → a child goes home → PREVIEW_STALE → preview again →
 *   commit.
 * - mid-event: latecomers with zero / half / full missed-round byes, one
 *   while round 3 is paired (LATE_ENTRY_OPEN_ROUND), their missed rounds
 *   edited later; round 3 edited under way (PAIRING_HAS_RESULT, the last
 *   open game removed completes it); A171 seated by hand (PLAYER_WITHDRAWN);
 *   regenerate full / over hand-made (REGENERATE_HAND_MADE_ROUND, preview
 *   hash) / "pair the rest"; an announced bye (exclusion) and
 *   EXCLUSIONS_ROUND_STARTED.
 * - end-game: stuck round → FORCE_COMPLETE_ROUND, next round with the
 *   double-forfeit players, reopen + correct a result, delete the latest
 *   round and pair it again, TOURNAMENT_COMPLETED + ROUNDS_LIMIT_REACHED →
 *   round 8, ROUNDS_BELOW_EXISTING.
 * - after the last round: mark absent (before / after round 1), delete vs
 *   withdraw, a bye-only latecomer deleted, age categories, the prize list.
 *
 * Throughout: nobody twice in a round, every active player once, no
 * withdrawn player paired, no rematch of a played game, no avoidable second
 * bye, points equal on every surface (`expectSurfacesAgree`), no 5xx, and a
 * closing sweep per leg.
 */

test.describe.configure({ retries: 0 });

const FIXTURE = "ssgt-kl3-7" as const;
const UNRATED = { unratedHandling: "SORT_TO_END" };

interface Preview {
  preview: true;
  ready: boolean;
  previewHash: string | null;
  previewToken: string | null;
  blocks: { code: string; acknowledged: boolean }[];
  rounds: { roundNumber: number; pairings: { boardNumber: number; whitePlayer: { id: string }; blackPlayer: { id: string } | null; result: string }[] }[];
}

async function previewRound(driver: TournamentDriver, tid: string, body?: unknown, query = ""): Promise<Preview> {
  const res = await driver.rawRequest("POST", `/api/tournaments/${tid}/rounds?preview=1${query}`, body ?? {});
  expect(res.status, JSON.stringify(res.body).slice(0, 400)).toBe(200);
  return res.body as Preview;
}

const shapeOfPreview = (p: Preview["rounds"][number]) =>
  p.pairings
    .map((x) => `${x.boardNumber}:${x.whitePlayer.id}-${x.blackPlayer?.id ?? "bye"}`)
    .sort();
const shapeOfRound = (r: RoundData) =>
  (r.pairings ?? []).map((x) => `${x.boardNumber}:${x.whitePlayerId}-${x.blackPlayerId ?? "bye"}`).sort();

test.describe("Altbach day — SSGT grades 3-7, the arbiter's messy Swiss day", () => {
  test("start: unsorted list (force=1 and ack), start over, resort by another criterion, unrated lottery, preview → withdrawal → PREVIEW_STALE", async ({
    driver: raw,
  }) => {
    test.setTimeout(600_000);
    const t = tracked(raw);
    const driver = t.driver;
    const ctx = await createAltbachField(driver, loadAltbach(FIXTURE), { order: "reversed", fields: UNRATED });
    const tid = ctx.tournamentId;
    const all = [...ctx.playerIdByKey.values()];

    await test.step("the list was imported back to front: readiness and generation explain the unsorted start", async () => {
      const ready = await readiness(driver, tid);
      test.info().annotations.push({ type: "readiness-unsorted", description: JSON.stringify(ready).slice(0, 600) });
      expect(blockCodes(ready)).toContain("PARTICIPANTS_NOT_SORTED");
      const blocked = expectBlocked(await postRound(driver, tid), "PARTICIPANTS_NOT_SORTED", true);
      expect(blocked.violations).toBeDefined();
      expect(blocked.criterion).toBeDefined();
      expect(blocked.block.workarounds.map((w) => w.id)).toContain("openPlayers");
      expect((await tournamentState(driver, tid)).roundsList).toEqual([]);
    });

    await test.step("the preview names the block, and with the acknowledgement shows round 1 — nothing written", async () => {
      const blockedPreview = await previewRound(driver, tid);
      expect(blockedPreview.ready).toBe(false);
      expect(blockedPreview.blocks.map((b) => b.code)).toContain("PARTICIPANTS_NOT_SORTED");
      const accepted = await previewRound(driver, tid, { acknowledge: ["PARTICIPANTS_NOT_SORTED"] });
      expect(accepted.ready, JSON.stringify(accepted.blocks)).toBe(true);
      expect(accepted.rounds[0].pairings).toHaveLength(7);
      expect((await tournamentState(driver, tid)).roundsList).toEqual([]);
    });

    await test.step("legacy ?force=1 pairs round 1 from the list as it stands", async () => {
      const res = await postRound(driver, tid, { force: true });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      const rounds = await startedRounds(driver, tid);
      expectRoundSane(ctx, rounds, 1, { mustSeat: all, engine: true });
      expect(gamesOf(rounds[0])).toHaveLength(7);
      expect((await tournamentState(driver, tid)).status).toBe("IN_PROGRESS");
      expect(await overriddenBlocks(driver, tid)).toContain("PARTICIPANTS_NOT_SORTED");
    });

    await test.step("resorting now is refused (round 1 exists): slug confirmation, criterion change before round 1 only", async () => {
      const noSlug = await driver.rawRequest("POST", `/api/tournaments/${tid}/players/resort`, { mode: "RATING" });
      expect(noSlug.status, JSON.stringify(noSlug.body)).toBe(400);
      const otherCriterion = await driver.rawRequest("POST", `/api/tournaments/${tid}/players/resort`, {
        mode: "RATING",
        sortingDisplay: "INTERNATIONAL_RATING",
        confirmSlug: ctx.publicSlug,
      });
      expect(otherCriterion.status, JSON.stringify(otherCriterion.body)).toBe(409);
      expect((otherCriterion.body as { code: string }).code).toBe("SORT_CRITERION_PRE_R1_ONLY");
    });

    await test.step("start over: delete round 1 → the tournament is back before its start", async () => {
      const del = await driver.rawRequest("DELETE", `/api/tournaments/${tid}/rounds/1`);
      expect(del.status, JSON.stringify(del.body)).toBe(200);
      const state = await tournamentState(driver, tid);
      test.info().annotations.push({ type: "after-delete-r1", description: JSON.stringify(state) });
      expect(state.roundsList).toEqual([]);
      expect(blockCodes(await readiness(driver, tid))).toContain("PARTICIPANTS_NOT_SORTED");
    });

    await test.step("the same start accepted with ?ack=PARTICIPANTS_NOT_SORTED, then deleted again", async () => {
      const res = await postRound(driver, tid, { ack: ["PARTICIPANTS_NOT_SORTED"] });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      expectRoundSane(ctx, await startedRounds(driver, tid), 1, { mustSeat: all, engine: true });
      expect((await driver.rawRequest("DELETE", `/api/tournaments/${tid}/rounds/1`)).status).toBe(200);
    });

    await test.step("resort by another criterion (international rating): the list is in order, readiness clear", async () => {
      const res = await driver.rawRequest("POST", `/api/tournaments/${tid}/players/resort`, {
        mode: "RATING",
        sortingDisplay: "INTERNATIONAL_RATING",
      });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      const t2 = (await driver.rawRequest("GET", `/api/tournaments/${tid}`)).body as { sortingDisplay: string };
      expect(t2.sortingDisplay).toBe("INTERNATIONAL_RATING");
      // Unrated everywhere: the rating sort falls back to the name — the fixture's order.
      const players = (await listPlayers(driver, tid)).sort((a, b) => a.startingRank - b.startingRank);
      expect(players.map((p) => keyOf(ctx, p.id))).toEqual(ctx.fixture.players.map((p) => p.key));
      const ready = await readiness(driver, tid);
      expect(blockCodes(ready)).not.toContain("PARTICIPANTS_NOT_SORTED");
    });

    await test.step("the lottery needs the policy 'rating required': not applicable under SORT_TO_END", async () => {
      expectBlock(await postRound(driver, tid, { unratedLottery: true }), "UNRATED_LOTTERY_NOT_APPLICABLE", false);
      const put = await putSettings(driver, tid, { unratedHandling: "ESTIMATE_REQUIRED" });
      expect(put.status, JSON.stringify(put.body).slice(0, 300)).toBe(200);
      // FINDING-03 (fixed): a plain generation answers the explained NO_RATING_FOR_DISPLAY,
      // the draw its first way out — and readiness says the same before.
      expect(blockCodes(await readiness(driver, tid))).toContain("NO_RATING_FOR_DISPLAY");
      const block = expectBlock(await postRound(driver, tid), "NO_RATING_FOR_DISPLAY", false);
      expect(block.workarounds[0].id).toBe("drawUnratedLottery");
      expect((await tournamentState(driver, tid)).roundsList).toEqual([]);
    });

    let drawn: Map<string, number>;
    await test.step("the unrated lottery draws the starting ranks and pairs round 1 from them", async () => {
      const before = new Map((await listPlayers(driver, tid)).map((p) => [p.id, p.startingRank]));
      const res = await postRound(driver, tid, { unratedLottery: true });
      test.info().annotations.push({ type: "lottery", description: `${res.status} ${JSON.stringify(res.body).slice(0, 300)}` });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      drawn = new Map((await listPlayers(driver, tid)).map((p) => [p.id, p.startingRank]));
      expect([...drawn.values()].sort((a, b) => a - b)).toEqual(Array.from({ length: 14 }, (_, i) => i + 1));
      test.info().annotations.push({
        type: "lottery-changed",
        description: String([...drawn].filter(([id, r]) => before.get(id) !== r).length),
      });
      const r1 = await roundRows(driver, tid, 1);
      expectRoundSane(ctx, [r1], 1, { mustSeat: all, engine: true });
      // Round 1 of a Swiss: the top half meets the bottom half by the drawn ranks.
      for (const g of gamesOf(r1)) {
        const [a, b] = [drawn.get(g.whitePlayerId)!, drawn.get(g.blackPlayerId!)!].sort((x, y) => x - y);
        expect(b - a, `${keyOf(ctx, g.whitePlayerId)}-${keyOf(ctx, g.blackPlayerId)}`).toBe(7);
      }
      // The draw switched the policy, so later rounds pair without it.
      const after = (await driver.rawRequest("GET", `/api/tournaments/${tid}`)).body as { unratedHandling: string };
      expect(after.unratedHandling).toBe("SORT_TO_END");
    });

    await test.step("round 1 played; the lottery again for round 2 is not applicable", async () => {
      await playOpenGames(driver, tid, 1, 301);
      expect((await roundRows(driver, tid, 1)).status).toBe("COMPLETED");
      const again = await postRound(driver, tid, { unratedLottery: true });
      expectBlock(again, "UNRATED_LOTTERY_NOT_APPLICABLE", false);
      expect((await tournamentState(driver, tid)).roundsList).toHaveLength(1);
      await expectSurfacesAgree(driver, ctx, "after round 1");
    });

    const leaver = pid(ctx, "A165");
    await test.step("preview round 2 → a child goes home → commit the old preview: PREVIEW_STALE, nothing written", async () => {
      const stale = await previewRound(driver, tid);
      expect(stale.ready).toBe(true);
      expect(stale.rounds[0].pairings.some((p) => p.whitePlayer.id === leaver || p.blackPlayer?.id === leaver)).toBe(true);
      await setActive(driver, tid, "players", leaver, false);
      const refused = await postRound(driver, tid, { body: { previewHash: stale.previewHash, previewToken: stale.previewToken } });
      const body = expectBlocked(refused, "PREVIEW_STALE", false) as BlockedBody;
      expect(body.block.workarounds.map((w) => w.id)).toContain("previewAgain");
      expect((await tournamentState(driver, tid)).roundsList).toHaveLength(1);
    });

    await test.step("preview again (without the leaver) → commit → round 2 is exactly the previewed one", async () => {
      const fresh = await previewRound(driver, tid);
      expect(fresh.ready).toBe(true);
      const shape = shapeOfPreview(fresh.rounds[0]);
      expect(shape.some((s) => s.includes(leaver))).toBe(false);
      const res = await postRound(driver, tid, { body: { previewHash: fresh.previewHash, previewToken: fresh.previewToken } });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      const rounds = await startedRounds(driver, tid);
      expect(shapeOfRound(rounds[1])).toEqual(shape);
      expectRoundSane(ctx, rounds, 2, { mustSeat: all.filter((id) => id !== leaver), mustNotSeat: [leaver], engine: true });
      // Committing the same preview again: stale, still one round 2.
      const twice = await postRound(driver, tid, { body: { previewHash: fresh.previewHash, previewToken: fresh.previewToken } });
      expect(twice.status).toBe(409);
      expect(["PREVIEW_STALE", "ROUND_ALREADY_CREATED", "PREVIOUS_ROUND_INCOMPLETE"]).toContain((twice.body as BlockedBody).code);
      expect((await tournamentState(driver, tid)).roundsList).toHaveLength(2);
    });

    await test.step("round 2 played: every surface shows the same points", async () => {
      await playOpenGames(driver, tid, 2, 302);
      await expectSurfacesAgree(driver, ctx, "after round 2");
    });

    await test.step("closing sweep", async () => {
      await syncSweepRounds(driver, ctx);
      await closingSweep(driver, ctx, { expectedOverrides: ["PARTICIPANTS_NOT_SORTED"] });
    });
    t.expectNoServerErrors();
  });

  test("mid-event: late entrants (zero / half / full), an open round, in-progress edits, a withdrawn child seated, announced byes, regenerate full / pair the rest / over hand-made", async ({
    driver: raw,
  }) => {
    test.setTimeout(900_000);
    const t = tracked(raw);
    const driver = t.driver;
    const ctx = await createAltbachField(driver, loadAltbach(FIXTURE), { fields: UNRATED });
    const tid = ctx.tournamentId;
    const notPab = new Set<string>();

    await test.step("rounds 1 and 2 by the engine, then A171 goes home (the real withdrawal)", async () => {
      for (const n of [1, 2]) {
        await replayRound(driver, ctx, n, { mode: "engine" });
        const rounds = await startedRounds(driver, tid);
        expectRoundSane(ctx, rounds, n, { mustSeat: [...ctx.playerIdByKey.values()], engine: true });
      }
      expect(await applyWithdrawals(driver, ctx, 2)).toEqual(["A171"]);
    });

    const late: Record<string, string> = {};
    await test.step("three latecomers after round 2: zero, half and full points for the two missed rounds", async () => {
      const info = await driver.rawRequest("GET", `/api/tournaments/${tid}/late-entry`);
      expect(info.body).toMatchObject({ kind: "byes", completedRounds: [1, 2], openRound: null });
      for (const [key, result] of [
        ["L01", "ZERO_POINT_BYE"],
        ["L02", "HALF_POINT_BYE"],
        ["L03", "BYE"],
      ] as const) {
        const added = await addLatePlayer(driver, tid, `Player ${key}`, { missedRounds: missedRounds(result, 1, 2), klassenstufe: "Kl 3/4", birthDate: "2016" });
        expect(added.status, JSON.stringify(added.body)).toBe(201);
        const body = added.body as { id: string; notice?: unknown; missedRounds: unknown[] };
        expect(body.notice ?? null).toBeNull();
        expect(body.missedRounds).toHaveLength(2);
        late[key] = body.id;
        remember(ctx, key, body.id);
        notPab.add(`1:${body.id}`).add(`2:${body.id}`);
      }
      const scores = await scoresById(driver, tid);
      expect([scores.get(late.L01), scores.get(late.L02), scores.get(late.L03)]).toEqual([0, 1, 2]);
      const trf = String((await driver.rawRequest("GET", `/api/tournaments/${tid}/export/trf`)).body);
      expect(trfCodes(trf, "Player L01")).toEqual(["Z", "Z"]);
      expect(trfCodes(trf, "Player L02")).toEqual(["H", "H"]);
      expect(trfCodes(trf, "Player L03")).toEqual(["F", "F"]); // a late entrant's credited round: F, not U
      await expectSurfacesAgree(driver, ctx, "after the late entries");
    });

    await test.step("a late entry for a round that has a game is refused; an unknown round too", async () => {
      const players = await listPlayers(driver, tid);
      const played = players.find((p) => keyOf(ctx, p.id) === "A158")!;
      const refused = await putMissedRounds(driver, tid, played.id, { missedRounds: [{ roundNumber: 1, result: "BYE" }] });
      expect(refused.status, JSON.stringify(refused.body)).toBe(400);
      expect((refused.body as { code: string }).code).toBe("MISSED_ROUNDS_INVALID");
      const future = await addLatePlayer(driver, tid, "Player Too Far", { missedRounds: missedRounds("BYE", 3) });
      expect(future.status).toBe(400);
    });

    await test.step("round 3: every latecomer is paired, A171 is not, no rematch", async () => {
      expect((await postRound(driver, tid)).status).toBe(201);
      const rounds = await startedRounds(driver, tid);
      const active = (await listPlayers(driver, tid)).filter((p) => p.active !== false).map((p) => p.id);
      expectRoundSane(ctx, rounds, 3, { mustSeat: active, mustNotSeat: [pid(ctx, "A171")], engine: true, notPab });
    });

    await test.step("a fourth latecomer while round 3 is paired: LATE_ENTRY_OPEN_ROUND, not in round 3", async () => {
      const info = await driver.rawRequest("GET", `/api/tournaments/${tid}/late-entry`);
      expect(info.body).toMatchObject({ kind: "byes", openRound: 3 });
      const withOpenRound = await addLatePlayer(driver, tid, "Player L04 Wrong", { missedRounds: missedRounds("ZERO_POINT_BYE", 1, 2, 3) });
      expect(withOpenRound.status, JSON.stringify(withOpenRound.body)).toBe(400);
      const added = await addLatePlayer(driver, tid, "Player L04", { missedRounds: missedRounds("ZERO_POINT_BYE", 1, 2) });
      expect(added.status, JSON.stringify(added.body)).toBe(201);
      const body = added.body as { id: string; notice: { code: string; workarounds: { id: string }[] } | null };
      expect(body.notice?.code).toBe("LATE_ENTRY_OPEN_ROUND");
      expect(body.notice!.workarounds.map((w) => w.id)).toEqual(["openPairings"]);
      late.L04 = body.id;
      remember(ctx, "L04", body.id);
      notPab.add(`1:${body.id}`).add(`2:${body.id}`);
      expect((await roundRows(driver, tid, 3)).pairings!.some((p) => p.whitePlayerId === body.id || p.blackPlayerId === body.id)).toBe(false);
    });

    await test.step("round 3 under way: two results in, the open games re-paired, a game with a result is locked", async () => {
      const r3 = await roundRows(driver, tid, 3);
      const games = gamesOf(r3).sort((a, b) => a.boardNumber - b.boardNumber);
      const [g1, g2, g3, g4] = games;
      await submit(driver, tid, 3, [
        { pairingId: g1.id, result: "WHITE_WIN" },
        { pairingId: g2.id, result: "DRAW" },
      ]);
      expect((await roundRows(driver, tid, 3)).status).toBe("IN_PROGRESS");
      // Swap the black players of two open games — only if they have not met.
      const met = metPairs(await startedRounds(driver, tid), 3);
      const swap = !met.has(pairKey(g3.whitePlayerId, g4.blackPlayerId!)) && !met.has(pairKey(g4.whitePlayerId, g3.blackPlayerId!));
      if (swap) {
        const edit = await driver.rawRequest("PATCH", `/api/tournaments/${tid}/rounds/3/pairings`, {
          updates: [
            { pairingId: g3.id, whitePlayerId: g3.whitePlayerId, blackPlayerId: g4.blackPlayerId, boardNumber: g3.boardNumber },
            { pairingId: g4.id, whitePlayerId: g4.whitePlayerId, blackPlayerId: g3.blackPlayerId, boardNumber: g4.boardNumber },
          ],
        });
        expect(edit.status, JSON.stringify(edit.body)).toBe(200);
      }
      test.info().annotations.push({ type: "r3-swap", description: String(swap) });
      // The decided game cannot be changed or deleted.
      const locked = await driver.rawRequest("PATCH", `/api/tournaments/${tid}/rounds/3/pairings`, {
        updates: [{ pairingId: g1.id, whitePlayerId: g1.blackPlayerId, blackPlayerId: g1.whitePlayerId, boardNumber: g1.boardNumber }],
      });
      expectBlock(locked, "PAIRING_HAS_RESULT", false);
      const lockedDelete = await driver.rawRequest("PATCH", `/api/tournaments/${tid}/rounds/3/pairings`, { deletions: [g2.id] });
      expectBlock(lockedDelete, "PAIRING_HAS_RESULT", false);
      const after = await roundRows(driver, tid, 3);
      expect(after.pairings!.find((p) => p.id === g1.id)).toMatchObject({ whitePlayerId: g1.whitePlayerId, result: "WHITE_WIN" });
      expect(after.pairings!.find((p) => p.id === g2.id)?.result).toBe("DRAW");
      expectRoundSane(ctx, await startedRounds(driver, tid), 3, { mustNotSeat: [pid(ctx, "A171"), late.L04] });
    });

    let absentPair: string[] = [];
    await test.step("all but one game decided; the last open game is removed (both children left) → round 3 completes", async () => {
      const r3 = await roundRows(driver, tid, 3);
      const open = gamesOf(r3).filter((p) => p.result === "NOT_PLAYED").sort((a, b) => a.boardNumber - b.boardNumber);
      const last = open.pop()!;
      await submit(driver, tid, 3, open.map((p, i) => ({ pairingId: p.id, result: i % 2 ? "BLACK_WIN" : "WHITE_WIN" })));
      expect((await roundRows(driver, tid, 3)).status).toBe("IN_PROGRESS");
      const removed = await driver.rawRequest("PATCH", `/api/tournaments/${tid}/rounds/3/pairings`, { deletions: [last.id] });
      expect(removed.status, JSON.stringify(removed.body)).toBe(200);
      const done = await roundRows(driver, tid, 3);
      expect(done.status).toBe("COMPLETED");
      absentPair = [last.whitePlayerId, last.blackPlayerId!];
      expect(done.pairings!.some((p) => absentPair.includes(p.whitePlayerId) || absentPair.includes(p.blackPlayerId ?? ""))).toBe(false);
      await expectSurfacesAgree(driver, ctx, "after round 3");
    });

    await test.step("the latecomers' missed rounds edited afterwards: L04 half a point for round 3, L02 a full point in round 1", async () => {
      const view = await driver.rawRequest("GET", `/api/tournaments/${tid}/players/${late.L04}/missed-rounds`);
      expect(view.status, JSON.stringify(view.body)).toBe(200);
      test.info().annotations.push({ type: "L04-missed-rounds", description: JSON.stringify(view.body).slice(0, 400) });
      const r3 = await putMissedRounds(driver, tid, late.L04, { missedRounds: [{ roundNumber: 3, result: "HALF_POINT_BYE" }] });
      expect(r3.status, JSON.stringify(r3.body)).toBe(200);
      notPab.add(`3:${late.L04}`);
      const l02 = await putMissedRounds(driver, tid, late.L02, { missedRounds: [{ roundNumber: 1, result: "BYE" }] });
      expect(l02.status, JSON.stringify(l02.body)).toBe(200);
      const scores = await scoresById(driver, tid);
      expect(scores.get(late.L04)).toBe(0.5);
      const trf = String((await driver.rawRequest("GET", `/api/tournaments/${tid}/export/trf`)).body);
      expect(trfCodes(trf, "Player L04")).toEqual(["Z", "Z", "H"]);
      expect(trfCodes(trf, "Player L02").slice(0, 2)).toEqual(["F", "H"]);
      expect((await roundRows(driver, tid, 3)).status).toBe("COMPLETED");
      await expectSurfacesAgree(driver, ctx, "after editing missed rounds");
    });

    await test.step("round 4 by the engine, then regenerated in full (an engine round: no acknowledgement needed)", async () => {
      expect((await postRound(driver, tid)).status).toBe(201);
      const res = await driver.rawRequest("POST", `/api/tournaments/${tid}/rounds/4/regenerate`, {});
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      const active = (await listPlayers(driver, tid)).filter((p) => p.active !== false).map((p) => p.id);
      expectRoundSane(ctx, await startedRounds(driver, tid), 4, { mustSeat: active, mustNotSeat: [pid(ctx, "A171")], engine: true, notPab });
    });

    await test.step("A171 came back after all: seating them by hand is PLAYER_WITHDRAWN; accepting reinstates and seats", async () => {
      const r4 = await roundRows(driver, tid, 4);
      const bye = r4.pairings!.find((p) => p.blackPlayerId === null);
      const a171 = pid(ctx, "A171");
      // 18 active → no bye: seat A171 against … the arbiter adds them as an extra row.
      const edit = bye
        ? { updates: [{ pairingId: bye.id, whitePlayerId: bye.whitePlayerId, blackPlayerId: a171, boardNumber: bye.boardNumber }] }
        : { additions: [{ whitePlayerId: a171, blackPlayerId: null, boardNumber: 99 }] };
      test.info().annotations.push({ type: "r4-bye", description: bye ? keyOf(ctx, bye.whitePlayerId) : "none" });
      const refused = await driver.rawRequest("PATCH", `/api/tournaments/${tid}/rounds/4/pairings`, edit);
      expectBlock(refused, "PLAYER_WITHDRAWN", true, { ack: true });
      expect((await listPlayers(driver, tid)).find((p) => p.id === a171)?.active).toBe(false);
      const accepted = await driver.rawRequest("PATCH", `/api/tournaments/${tid}/rounds/4/pairings`, { ...edit, acknowledge: ["PLAYER_WITHDRAWN"] });
      expect(accepted.status, JSON.stringify(accepted.body)).toBe(200);
      expect((await listPlayers(driver, tid)).find((p) => p.id === a171)?.active).toBe(true);
      const active = (await listPlayers(driver, tid)).filter((p) => p.active !== false).map((p) => p.id);
      expectRoundSane(ctx, await startedRounds(driver, tid), 4, { mustSeat: active });
    });

    await test.step("regenerating over the hand-made round: REGENERATE_HAND_MADE_ROUND; preview with the acknowledgement, commit", async () => {
      const refused = await driver.rawRequest("POST", `/api/tournaments/${tid}/rounds/4/regenerate`, {});
      expectBlock(refused, "REGENERATE_HAND_MADE_ROUND", true, { ack: true });
      const preview = await driver.rawRequest("POST", `/api/tournaments/${tid}/rounds/4/regenerate?preview=1`, {
        acknowledge: ["REGENERATE_HAND_MADE_ROUND"],
      });
      expect(preview.status, JSON.stringify(preview.body).slice(0, 400)).toBe(200);
      const p = preview.body as Preview;
      expect(p.ready, JSON.stringify(p.blocks)).toBe(true);
      const commit = await driver.rawRequest("POST", `/api/tournaments/${tid}/rounds/4/regenerate`, {
        acknowledge: ["REGENERATE_HAND_MADE_ROUND"],
        previewHash: p.previewHash,
        previewToken: p.previewToken,
      });
      expect(commit.status, JSON.stringify(commit.body).slice(0, 400)).toBe(200);
      const r4 = await roundRows(driver, tid, 4);
      expect(shapeOfRound(r4)).toEqual(shapeOfPreview(p.rounds[0]));
      const active = (await listPlayers(driver, tid)).filter((p) => p.active !== false).map((p) => p.id);
      expectRoundSane(ctx, await startedRounds(driver, tid), 4, { mustSeat: active, engine: true, notPab });
    });

    let announced = "";
    await test.step("an announced bye for round 4 (exclusion), regenerate: the child is not paired", async () => {
      const r4 = await roundRows(driver, tid, 4);
      announced = gamesOf(r4)[0].blackPlayerId!;
      const put = await driver.rawRequest("PUT", `/api/tournaments/${tid}/rounds/4/exclusions`, { playerIds: [announced] });
      expect(put.status, JSON.stringify(put.body)).toBe(200);
      const regen = await driver.rawRequest("POST", `/api/tournaments/${tid}/rounds/4/regenerate`, {});
      expect(regen.status, JSON.stringify(regen.body).slice(0, 400)).toBe(200);
      const after = await roundRows(driver, tid, 4);
      const row = after.pairings!.find((p) => p.whitePlayerId === announced || p.blackPlayerId === announced);
      test.info().annotations.push({ type: "announced-bye-row", description: JSON.stringify(row ?? null) });
      // Not paired: a requested-bye row scored pointsForRequestedBye (½).
      expect(row).toMatchObject({ blackPlayerId: null, result: "HALF_POINT_BYE" });
      notPab.add(`4:${announced}`);
      const active = (await listPlayers(driver, tid)).filter((p) => p.active !== false).map((p) => p.id);
      expectRoundSane(ctx, await startedRounds(driver, tid), 4, { mustSeat: active, engine: true, notPab });
    });

    await test.step("two games deleted by hand, then 'pair the rest': kept boards stay, the four are paired again", async () => {
      const r4 = await roundRows(driver, tid, 4);
      const games = gamesOf(r4).sort((a, b) => a.boardNumber - b.boardNumber);
      const drop = games.slice(-2);
      const keep = shapeOfRound({ ...r4, pairings: games.slice(0, -2) });
      const del = await driver.rawRequest("PATCH", `/api/tournaments/${tid}/rounds/4/pairings`, { deletions: drop.map((d) => d.id) });
      expect(del.status, JSON.stringify(del.body)).toBe(200);
      const rest = await driver.rawRequest("POST", `/api/tournaments/${tid}/rounds/4/regenerate`, { keepPaired: true });
      expect(rest.status, JSON.stringify(rest.body).slice(0, 400)).toBe(200);
      const after = await roundRows(driver, tid, 4);
      const now = shapeOfRound(after);
      for (const k of keep) expect(now).toContain(k);
      const active = (await listPlayers(driver, tid)).filter((p) => p.active !== false).map((p) => p.id);
      expectRoundSane(ctx, await startedRounds(driver, tid), 4, { mustSeat: active, engine: true, notPab });
      // The announced bye keeps its requested-bye row.
      expect(after.pairings!.filter((p) => p.whitePlayerId === announced || p.blackPlayerId === announced)).toEqual([
        expect.objectContaining({ blackPlayerId: null, result: "HALF_POINT_BYE" }),
      ]);
    });

    await test.step("round 4 under way: the announced bye can no longer change, regenerate is refused", async () => {
      const r4 = await roundRows(driver, tid, 4);
      await submit(driver, tid, 4, [{ pairingId: gamesOf(r4)[0].id, result: "WHITE_WIN" }]);
      const put = await driver.rawRequest("PUT", `/api/tournaments/${tid}/rounds/4/exclusions`, { playerIds: [] });
      expectBlock(put, "EXCLUSIONS_ROUND_STARTED", false);
      const regen = await driver.rawRequest("POST", `/api/tournaments/${tid}/rounds/4/regenerate`, {});
      expect(regen.status).toBe(400);
      await playOpenGames(driver, tid, 4, 404);
      expect((await roundRows(driver, tid, 4)).status).toBe("COMPLETED");
      await expectSurfacesAgree(driver, ctx, "after round 4");
    });

    await test.step("closing sweep", async () => {
      await syncSweepRounds(driver, ctx);
      await closingSweep(driver, ctx, { expectedOverrides: ["PLAYER_WITHDRAWN", "REGENERATE_HAND_MADE_ROUND"] });
    });
    t.expectNoServerErrors();
  });

  test("end-game: stuck round → forceComplete, reopen and correct a result, delete and re-pair the latest round, one round more, completed → reopened, settings below the rounds played", async ({
    driver: raw,
  }) => {
    test.setTimeout(900_000);
    const t = tracked(raw);
    const driver = t.driver;
    const ctx = await createAltbachField(driver, loadAltbach(FIXTURE), { fields: UNRATED });
    const tid = ctx.tournamentId;
    const active = async () => (await listPlayers(driver, tid)).filter((p) => p.active !== false).map((p) => p.id);
    const a171 = pid(ctx, "A171");

    await test.step("rounds 1-4 by the engine, A171 withdrawn after round 2", async () => {
      for (const n of [1, 2, 3, 4]) {
        await replayRound(driver, ctx, n, { mode: "engine" });
        const rounds = await startedRounds(driver, tid);
        expectRoundSane(ctx, rounds, n, { mustSeat: await active(), mustNotSeat: n > 2 ? [a171] : [], engine: true });
        await applyWithdrawals(driver, ctx, n);
      }
    });

    let forfeited: string[] = [];
    await test.step("round 5: two boards never report — the next round is refused, explained", async () => {
      expect((await postRound(driver, tid)).status).toBe(201);
      const r5 = await roundRows(driver, tid, 5);
      const games = gamesOf(r5).sort((a, b) => a.boardNumber - b.boardNumber);
      const stuck = games.slice(-2);
      forfeited = stuck.flatMap((g) => [g.whitePlayerId, g.blackPlayerId!]);
      await submit(driver, tid, 5, games.slice(0, -2).map((g) => ({ pairingId: g.id, result: "WHITE_WIN" })));
      const blocked = expectBlocked(await postRound(driver, tid), "PREVIOUS_ROUND_INCOMPLETE", false);
      expect(blocked.block.workarounds.map((w) => w.id)).toEqual(["enterResults", "forceCompleteRound", "pairManually"]);
      // The preview says the same and writes nothing.
      const p = await previewRound(driver, tid);
      expect(p.ready).toBe(false);
      expect(p.blocks.map((b) => b.code)).toContain("PREVIOUS_ROUND_INCOMPLETE");
    });

    await test.step("forceComplete: refused without the acknowledgement, with it the two boards are double forfeits", async () => {
      const refused = expectBlocked(await forceComplete(driver, tid, 5), "FORCE_COMPLETE_ROUND", true);
      expect(refused.block.reason).toContain("5");
      expect((await roundRows(driver, tid, 5)).status).toBe("IN_PROGRESS");
      const forced = await forceComplete(driver, tid, 5, { acknowledge: ["FORCE_COMPLETE_ROUND"] });
      expect(forced.status, JSON.stringify(forced.body)).toBe(200);
      const r5 = await roundRows(driver, tid, 5);
      expect(r5.status).toBe("COMPLETED");
      for (const g of gamesOf(r5)) {
        if (forfeited.includes(g.whitePlayerId)) expect(g.result).toBe("DOUBLE_FORFEIT");
        else expect(g.result).toBe("WHITE_WIN");
      }
      // A second force on the completed round: 400, nothing changes.
      expect((await forceComplete(driver, tid, 5, { acknowledge: ["FORCE_COMPLETE_ROUND"] })).status).toBe(400);
      await expectSurfacesAgree(driver, ctx, "after the forced round 5");
    });

    await test.step("round 6 pairs sensibly: the double-forfeit children are still in, no rematch of a played game", async () => {
      expect((await postRound(driver, tid)).status).toBe(201);
      const rounds = await startedRounds(driver, tid);
      expectRoundSane(ctx, rounds, 6, { mustSeat: await active(), mustNotSeat: [a171], engine: true });
      for (const id of forfeited) expect(rounds[5].pairings!.some((p) => p.whitePlayerId === id || p.blackPlayerId === id)).toBe(true);
      // Whether a double-forfeit pair meets again (FIDE allows it), for the record.
      const forfeitPairs = new Set(gamesOf(rounds[4]).filter((g) => g.result === "DOUBLE_FORFEIT").map((g) => pairKey(g.whitePlayerId, g.blackPlayerId!)));
      test.info().annotations.push({
        type: "r6-forfeit-pair-again",
        description: String(gamesOf(rounds[5]).filter((g) => forfeitPairs.has(pairKey(g.whitePlayerId, g.blackPlayerId!))).length),
      });
    });

    await test.step("a wrong result in round 4 noticed: changing it directly is refused, reopen → correct → completed again", async () => {
      const r4 = await roundRows(driver, tid, 4);
      const game = gamesOf(r4)[0];
      const fixed = game.result === "WHITE_WIN" ? "BLACK_WIN" : "WHITE_WIN";
      const direct = await driver.rawRequest("PATCH", `/api/tournaments/${tid}/rounds/4`, { results: [{ pairingId: game.id, result: fixed }] });
      expect(direct.status).toBe(400);
      const before = await scoresById(driver, tid);
      const r6Before = shapeOfRound(await roundRows(driver, tid, 6));
      const reopened = await driver.rawRequest("PATCH", `/api/tournaments/${tid}/rounds/4`, { action: "reopen" });
      expect(reopened.status, JSON.stringify(reopened.body)).toBe(200);
      expect((reopened.body as RoundData).status).toBe("IN_PROGRESS");
      // Reopening twice: the second answers 400.
      expect((await driver.rawRequest("PATCH", `/api/tournaments/${tid}/rounds/4`, { action: "reopen" })).status).toBe(400);
      await submit(driver, tid, 4, [{ pairingId: game.id, result: fixed }]);
      expect((await roundRows(driver, tid, 4)).status).toBe("COMPLETED");
      const after = await scoresById(driver, tid);
      const delta = (id: string) => after.get(id)! - before.get(id)!;
      const pts = (r: string, white: boolean) => (r === "DRAW" ? 0.5 : (r === "WHITE_WIN") === white ? 1 : 0);
      expect(delta(game.whitePlayerId)).toBe(pts(fixed, true) - pts(game.result, true));
      expect(delta(game.blackPlayerId!)).toBe(pts(fixed, false) - pts(game.result, false));
      // The later round keeps its pairings.
      expect(shapeOfRound(await roundRows(driver, tid, 6))).toEqual(r6Before);
      expect(await audited(driver, tid, "ROUND_REOPENED")).toBeGreaterThan(0);
      await expectSurfacesAgree(driver, ctx, "after correcting round 4");
    });

    await test.step("round 6 started wrongly: one result in, then the latest round deleted and paired again", async () => {
      const r6 = await roundRows(driver, tid, 6);
      await submit(driver, tid, 6, [{ pairingId: gamesOf(r6)[0].id, result: "DRAW" }]);
      // Only the latest round can go, and a completed Swiss round never.
      const notLatest = await driver.rawRequest("DELETE", `/api/tournaments/${tid}/rounds/5`);
      expect(notLatest.status).toBe(400);
      const del = await driver.rawRequest("DELETE", `/api/tournaments/${tid}/rounds/6`);
      test.info().annotations.push({ type: "delete-r6-with-result", description: `${del.status} ${JSON.stringify(del.body).slice(0, 200)}` });
      expect(del.status, JSON.stringify(del.body)).toBe(200);
      expect((await tournamentState(driver, tid)).roundsList.map((r) => r.roundNumber)).toEqual([1, 2, 3, 4, 5]);
      expect((await postRound(driver, tid)).status).toBe(201);
      const rounds = await startedRounds(driver, tid);
      expectRoundSane(ctx, rounds, 6, { mustSeat: await active(), mustNotSeat: [a171], engine: true });
      await playOpenGames(driver, tid, 6, 606);
      await expectSurfacesAgree(driver, ctx, "after round 6 again");
    });

    await test.step("round 7, the last planned: the tournament completes", async () => {
      expect((await postRound(driver, tid)).status).toBe(201);
      expectRoundSane(ctx, await startedRounds(driver, tid), 7, { mustSeat: await active(), mustNotSeat: [a171], engine: true });
      await playOpenGames(driver, tid, 7, 707);
      expect((await tournamentState(driver, tid)).status).toBe("COMPLETED");
    });

    await test.step("one round more: TOURNAMENT_COMPLETED, then ROUNDS_LIMIT_REACHED; both accepted → round 8, budget 8", async () => {
      const ready = await readiness(driver, tid);
      expect(blockCodes(ready)).toEqual(["TOURNAMENT_COMPLETED", "ROUNDS_LIMIT_REACHED"]);
      expectBlocked(await postRound(driver, tid), "TOURNAMENT_COMPLETED", true);
      const second = expectBlocked(await postRound(driver, tid, { ack: ["TOURNAMENT_COMPLETED"] }), "ROUNDS_LIMIT_REACHED", true);
      expect(second.block.consequence).toContain("8");
      expect((await tournamentState(driver, tid)).status).toBe("COMPLETED");
      const res = await postRound(driver, tid, { ack: ["TOURNAMENT_COMPLETED", "ROUNDS_LIMIT_REACHED"] });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      const state = await tournamentState(driver, tid);
      expect(state.status).toBe("IN_PROGRESS");
      expect(state.rounds).toBe(8);
      expectRoundSane(ctx, await startedRounds(driver, tid), 8, { mustSeat: await active(), mustNotSeat: [a171], engine: true });
    });

    await test.step("settings: 7 rounds while round 8 exists is ROUNDS_BELOW_EXISTING", async () => {
      const put = await putSettings(driver, tid, { rounds: 7 });
      expectBlock(put, "ROUNDS_BELOW_EXISTING", false);
      expect((await tournamentState(driver, tid)).rounds).toBe(8);
    });

    await test.step("round 8 played: completed again; every surface agrees", async () => {
      await playOpenGames(driver, tid, 8, 808);
      expect((await tournamentState(driver, tid)).status).toBe("COMPLETED");
      await expectSurfacesAgree(driver, ctx, "after round 8");
      const overrides = await overriddenBlocks(driver, tid);
      for (const code of ["FORCE_COMPLETE_ROUND", "TOURNAMENT_COMPLETED", "ROUNDS_LIMIT_REACHED"]) expect(overrides).toContain(code);
    });

    await test.step("closing sweep", async () => {
      await syncSweepRounds(driver, ctx);
      await closingSweep(driver, ctx, { expectedOverrides: ["FORCE_COMPLETE_ROUND", "TOURNAMENT_COMPLETED", "ROUNDS_LIMIT_REACHED"] });
    });
    t.expectNoServerErrors();
  });

  test("after the last round: delete vs withdraw, mark absent, a bye-only latecomer, categories and the prize list", async ({
    driver: raw,
  }) => {
    test.setTimeout(900_000);
    const t = tracked(raw);
    const driver = t.driver;
    const ctx = await createAltbachField(driver, loadAltbach(FIXTURE), { fields: UNRATED, rounds: 3 });
    const tid = ctx.tournamentId;

    await test.step("mark absent before round 1 works (nobody checked in: everyone withdrawn), reinstated again", async () => {
      // Check-in is how the arbiter finds out who is there; here everyone came.
      const players = await listPlayers(driver, tid);
      const res = await driver.rawRequest("POST", `/api/tournaments/${tid}/check-ins/mark-absent`);
      test.info().annotations.push({ type: "mark-absent-before-r1", description: `${res.status} ${JSON.stringify(res.body).slice(0, 200)}` });
      expect(res.status).toBe(200);
      const all = await driver.rawRequest("PATCH", `/api/tournaments/${tid}/players/bulk-active`, { playerIds: players.map((p) => p.id), active: true });
      expect(all.status, JSON.stringify(all.body)).toBe(200);
      expect((await listPlayers(driver, tid)).every((p) => p.active !== false)).toBe(true);
    });

    await test.step("three rounds, A171 withdrawn after round 2", async () => {
      for (const n of [1, 2, 3]) {
        await replayRound(driver, ctx, n, { mode: "engine" });
        await applyWithdrawals(driver, ctx, n);
      }
      expect((await tournamentState(driver, tid)).status).toBe("COMPLETED");
    });

    await test.step("mark absent after a round: MARK_ABSENT_AFTER_ROUND, nobody withdrawn", async () => {
      const before = await activeKeys(driver, ctx);
      expectBlock(await driver.rawRequest("POST", `/api/tournaments/${tid}/check-ins/mark-absent`), "MARK_ABSENT_AFTER_ROUND", false);
      expect(await activeKeys(driver, ctx)).toEqual(before);
    });

    await test.step("delete a player with games: DELETE_PLAYER_WITH_GAMES (withdraw instead); all players: DELETE_ALL_PLAYERS_WITH_GAMES", async () => {
      const block = expectBlock(await driver.rawRequest("DELETE", `/api/tournaments/${tid}/players/${pid(ctx, "A158")}`), "DELETE_PLAYER_WITH_GAMES", false);
      expect(block.workarounds.map((w) => w.id)).toContain("withdrawPlayer");
      // The withdrawn A171 has games too.
      expectBlock(await driver.rawRequest("DELETE", `/api/tournaments/${tid}/players/${pid(ctx, "A171")}`), "DELETE_PLAYER_WITH_GAMES", false);
      expectBlock(await driver.rawRequest("DELETE", `/api/tournaments/${tid}/players`), "DELETE_ALL_PLAYERS_WITH_GAMES", false);
      expect(await listPlayers(driver, tid)).toHaveLength(14);
    });

    await test.step("a latecomer: refused while finished (ENTRY_TOURNAMENT_COMPLETED), reopened, entered by mistake (byes only), deleted with their bye rows; the standings are as before", async () => {
      const before = await surfacePoints(driver, ctx);
      // F-A2: an add into the finished tournament is refused with an
      // explanation (it would change the final standings); the way out is
      // "Reopen" on the overview, then the add.
      const refused = await addLatePlayer(driver, tid, "Player L09", { missedRounds: missedRounds("BYE", 1, 2, 3) });
      expect(expectBlock(refused, "ENTRY_TOURNAMENT_COMPLETED", false).workarounds.map((w) => w.id)).toEqual(["reopenTournamentToAdd"]);
      expect(await listPlayers(driver, tid)).toHaveLength(14);
      const reopened = await driver.rawRequest("PUT", `/api/tournaments/${tid}`, { action: "setStatus", status: "IN_PROGRESS" });
      expect(reopened.status, JSON.stringify(reopened.body)).toBe(200);
      const added = await addLatePlayer(driver, tid, "Player L09", { missedRounds: missedRounds("BYE", 1, 2, 3) });
      expect(added.status, JSON.stringify(added.body)).toBe(201);
      const id = (added.body as { id: string }).id;
      remember(ctx, "L09", id);
      expect((await scoresById(driver, tid)).get(id)).toBe(3);
      // No round was opened by the add.
      expect((await startedRounds(driver, tid)).every((r) => r.status === "COMPLETED")).toBe(true);
      const del = await driver.rawRequest("DELETE", `/api/tournaments/${tid}/players/${id}`);
      expect(del.status, JSON.stringify(del.body)).toBe(200);
      forget(ctx, "L09");
      for (const r of await startedRounds(driver, tid)) {
        expect(r.pairings!.some((p) => p.whitePlayerId === id)).toBe(false);
        expect(r.status).toBe("COMPLETED");
      }
      expect(await surfacePoints(driver, ctx)).toEqual(before);
      // Finished again.
      const done = await driver.rawRequest("PUT", `/api/tournaments/${tid}`, { action: "setStatus", status: "COMPLETED" });
      expect(done.status, JSON.stringify(done.body)).toBe(200);
      expect((await tournamentState(driver, tid)).status).toBe("COMPLETED");
    });

    await test.step("categories by birth year: the category standings are the overall order, re-ranked (ties shared), scores unchanged", async () => {
      const put = await driver.rawRequest("PUT", `/api/tournaments/${tid}/categories`, {
        categories: [
          { type: "AGE", name: "U11 (born 2016+)", maxValue: 2016, priority: 0 },
          { type: "AGE", name: "U13 (born 2014+)", maxValue: 2014, priority: 1 },
        ],
      });
      expect(put.status, JSON.stringify(put.body)).toBe(200);
      const cats = put.body as { id: string; name: string; maxValue: number }[];
      const overall = (((await driver.rawRequest("GET", `/api/public/tournaments/${ctx.publicSlug}/standings.json`)).body as { data: { rows: { playerId: string; rank: number; score: number }[] } }).data.rows);
      const birth = new Map(ctx.fixture.players.map((p) => [pid(ctx, p.key), p.birthYear]));
      for (const cat of cats) {
        const res = await driver.rawRequest("GET", `/api/public/tournaments/${ctx.publicSlug}/standings.json?category=${cat.id}`);
        expect(res.status).toBe(200);
        const rows = (res.body as { data: { rows: { playerId: string; rank: number; score: number }[] } }).data.rows;
        // The withdrawn A171 (born 2017) included, as in the overall table (S02-2 fixed).
        const expected = overall.filter((r) => (birth.get(r.playerId) ?? 0) >= cat.maxValue);
        expect(rows.map((r) => r.playerId), cat.name).toEqual(expected.map((r) => r.playerId));
        expect(rows.map((r) => r.rank)).toEqual(categoryRanks(expected));
        expect(rows.map((r) => r.score)).toEqual(expected.map((r) => r.score));
        // A163 has no birth year: in no age category.
        expect(rows.some((r) => r.playerId === pid(ctx, "A163"))).toBe(false);
        // The kiosk snapshot filters the same way.
        const kiosk = await driver.rawRequest("GET", `/api/public/tournaments/${ctx.publicSlug}/snapshot/standings?category=${cat.id}`);
        expect(kiosk.status).toBe(200);
        test.info().annotations.push({ type: `kiosk-category-${cat.name}`, description: JSON.stringify(kiosk.body).slice(0, 200) });
      }
    });

    await test.step("the prize list: three prizes, the HTML view and the overall order", async () => {
      const put = await driver.rawRequest("PUT", `/api/tournaments/${tid}/prizes`, {
        prizes: [
          { place: 1, amount: 30 },
          { place: 2, amount: 20 },
          { place: 3, amount: 10 },
        ],
      });
      expect(put.status, JSON.stringify(put.body)).toBe(200);
      const page = await driver.rawRequest("GET", `/tournaments/${tid}/reports?type=prize-list`);
      expect(page.status).toBe(200);
      const top = (await driver.rawRequest("GET", `/api/tournaments/${tid}/standings`)).body as { rows: { name: string }[] };
      const html = String(page.body);
      for (const r of top.rows.slice(0, 3)) expect(html).toContain(r.name);
    });

    await test.step("closing sweep", async () => {
      await syncSweepRounds(driver, ctx);
      await closingSweep(driver, ctx);
    });
    t.expectNoServerErrors();
  });

  // S02-2 (fixed, FINDING-14): a withdrawn player keeps their row and
  // points in the overall standings (every surface), and now in the category
  // standings too: `loadCategoryPlayerMap` (src/lib/category/load-filter.ts)
  // loads the withdrawn players as well. A171 (born 2017, withdrawn after
  // round 2 in reality) stays in the "born 2016+" category of public
  // standings.json / the kiosk / the dashboard with their points.
  test("S02-2 (fixed): a withdrawn player stays in the category standings with their points, as in the overall standings", async ({ driver }) => {
    test.setTimeout(180_000);
    const ctx = await createAltbachField(driver, loadAltbach(FIXTURE), { fields: UNRATED, rounds: 3 });
    const tid = ctx.tournamentId;
    expect((await postRound(driver, tid)).status).toBe(201);
    await playOpenGames(driver, tid, 1, 1);
    await setActive(driver, tid, "players", pid(ctx, "A171"), false);
    const put = await driver.rawRequest("PUT", `/api/tournaments/${tid}/categories`, {
      categories: [{ type: "AGE", name: "born 2016+", maxValue: 2016, priority: 0 }],
    });
    expect(put.status, JSON.stringify(put.body)).toBe(200);
    const cat = (put.body as { id: string }[])[0];
    type Rows = { data: { rows: { playerId: string; score: number }[] } };
    const overall = ((await driver.rawRequest("GET", `/api/public/tournaments/${ctx.publicSlug}/standings.json`)).body as Rows).data.rows;
    const inCat = ((await driver.rawRequest("GET", `/api/public/tournaments/${ctx.publicSlug}/standings.json?category=${cat.id}`)).body as Rows).data.rows;
    expect(overall.some((r) => r.playerId === pid(ctx, "A171"))).toBe(true);
    expect(inCat.map((r) => keyOf(ctx, r.playerId))).toContain("A171");
    const score = (rows: Rows["data"]["rows"]) => rows.find((r) => r.playerId === pid(ctx, "A171"))?.score;
    expect(score(inCat)).toBe(score(overall));
  });

  // S02-3 (fixed, FINDING-13): a withdrawn player reinstated while a Swiss
  // round is paired (`PATCH …/players/{id} { active: true }`) is not in that
  // round; the 200 now carries the explained notice REINSTATED_OPEN_ROUND
  // (pair by hand, or a bye once the round is completed), as an add carries
  // LATE_ENTRY_OPEN_ROUND. A reinstatement racing the generation of a later
  // round refuses it (409 ENTRANTS_CHANGED_DURING_GENERATION, every round now,
  // `markStageActive`) — seen in 09-concurrency.
  test("S02-3 (fixed): reinstating a player while a round is paired answers the REINSTATED_OPEN_ROUND notice", async ({ driver }) => {
    test.setTimeout(180_000);
    const ctx = await createAltbachField(driver, loadAltbach(FIXTURE), { fields: UNRATED, rounds: 3 });
    const tid = ctx.tournamentId;
    const a171 = pid(ctx, "A171");
    await setActive(driver, tid, "players", a171, false);
    expect((await postRound(driver, tid)).status).toBe(201);
    const back = await driver.rawRequest("PATCH", `/api/tournaments/${tid}/players/${a171}`, { active: true });
    expect(back.status, JSON.stringify(back.body)).toBe(200);
    const r1 = await roundRows(driver, tid, 1);
    expect(r1.pairings!.some((p) => p.whitePlayerId === a171 || p.blackPlayerId === a171)).toBe(false);
    // The answer explains it, like a late entry does.
    const notice = (back.body as { notice?: { code?: string; overridable?: boolean; reason?: string; workarounds?: { id: string }[] } | null }).notice;
    expect(notice, "a notice about the open round").toMatchObject({ code: "REINSTATED_OPEN_ROUND", overridable: false });
    expect(notice?.reason).toContain("1");
    expect(notice?.workarounds?.map((w) => w.id)).toEqual(["openPairings"]);
    // Once the round is completed, a reinstatement says nothing more.
    await playOpenGames(driver, tid, 1, 1);
    await setActive(driver, tid, "players", a171, false);
    const later = await driver.rawRequest("PATCH", `/api/tournaments/${tid}/players/${a171}`, { active: true });
    expect(later.status).toBe(200);
    expect((later.body as { notice?: unknown }).notice ?? null).toBeNull();
  });

  // F-A3 (follow-up of FINDING-13): "activate all" (`PATCH …/players/
  // bulk-active { active: true }`) reinstated the withdrawn players without the
  // notice the single PATCH answers. It now names every reinstated player a
  // paired Swiss round left out in one notice (REINSTATED_OPEN_ROUND_SEVERAL)
  // and lists them (`reinstatedNotInRound`).
  test("F-A3: activate all while a round is paired names every reinstated player left out (REINSTATED_OPEN_ROUND_SEVERAL)", async ({ driver }) => {
    test.setTimeout(180_000);
    const ctx = await createAltbachField(driver, loadAltbach(FIXTURE), { fields: UNRATED, rounds: 3 });
    const tid = ctx.tournamentId;
    const out = [pid(ctx, "A171"), pid(ctx, "A158")];
    for (const p of out) await setActive(driver, tid, "players", p, false);
    expect((await postRound(driver, tid)).status).toBe(201);
    const all = await driver.rawRequest("PATCH", `/api/tournaments/${tid}/players/bulk-active`, { active: true });
    expect(all.status, JSON.stringify(all.body)).toBe(200);
    const body = all.body as {
      notice?: { code?: string; overridable?: boolean; reason?: string; workarounds?: { id: string }[] } | null;
      reinstatedNotInRound?: { id: string; name: string }[];
    };
    expect(body.notice, "a notice about the open round").toMatchObject({ code: "REINSTATED_OPEN_ROUND_SEVERAL", overridable: false });
    expect(body.notice?.workarounds?.map((w) => w.id)).toEqual(["openPairings"]);
    expect(body.reinstatedNotInRound?.map((p) => p.id).sort()).toEqual([...out].sort());
    for (const p of body.reinstatedNotInRound ?? []) expect(body.notice?.reason).toContain(p.name);
    // Once the round is completed, activate all says nothing more.
    await playOpenGames(driver, tid, 1, 1);
    for (const p of out) await setActive(driver, tid, "players", p, false);
    const later = await driver.rawRequest("PATCH", `/api/tournaments/${tid}/players/bulk-active`, { active: true });
    expect((later.body as { notice?: unknown }).notice ?? null).toBeNull();
  });

  // F-A4 (follow-up of FINDING-03): round 1 made by hand over an unrated
  // field under "rating required", then "pair the rest" (`regenerate
  // { keepPaired: true }`) or the full regenerate: both answered the plain
  // 400 of the rating preflight (or, the full one, paired anyway). They now
  // answer generation's explained 409 NO_RATING_FOR_DISPLAY with its settings
  // and rating ways out — not the lottery, round 1 exists already — and
  // write nothing; after "sort unrated to the end" both pair.
  test("F-A4: pair the rest and regenerate of round 1 over an unrated field answer NO_RATING_FOR_DISPLAY with ways out", async ({ driver }) => {
    test.setTimeout(180_000);
    const ctx = await createAltbachField(driver, loadAltbach(FIXTURE), { fields: { unratedHandling: "ESTIMATE_REQUIRED" }, rounds: 3 });
    const tid = ctx.tournamentId;
    const made = await postRound(driver, tid, { manual: true });
    expect(made.status, JSON.stringify(made.body).slice(0, 300)).toBe(201);
    const before = shapeOfRound(await roundRows(driver, tid, 1));
    const regenerate = (body: unknown, ack = "") =>
      driver.rawRequest("POST", `/api/tournaments/${tid}/rounds/1/regenerate${ack}`, body);

    for (const [label, res] of [
      ["pair the rest", await regenerate({ keepPaired: true })],
      ["full regenerate", await regenerate({}, "?ack=REGENERATE_HAND_MADE_ROUND")],
    ] as const) {
      const block = expectBlock(res, "NO_RATING_FOR_DISPLAY", false);
      const ids = block.workarounds.map((w) => w.id);
      expect(ids, label).toEqual(["sortUnratedToEnd", "changeRatingDisplay", "updateRatings"]);
      expect(shapeOfRound(await roundRows(driver, tid, 1)), label).toEqual(before);
    }

    // The first way out: "sort unrated to the end" — then pair the rest pairs.
    expect((await putSettings(driver, tid, UNRATED)).status).toBe(200);
    const paired = await regenerate({ keepPaired: true });
    expect(paired.status, JSON.stringify(paired.body).slice(0, 300)).toBe(200);
    expect(gamesOf(await roundRows(driver, tid, 1)).length).toBe(7);
  });

  // S02-1 (fixed, FINDING-12): the SSGT field records each child's grade
  // (`klassenstufe` "Kl 3/4" / "Kl 5/7") and the real tournament awarded
  // prizes per grade. Birth years do not separate the grades (A159 and A170,
  // both born 2015, are in different groups). A category of type GRADE
  // (minValue..maxValue, src/lib/category/predicate.ts) now holds the players
  // whose grade lies in the range: the category standings of every surface
  // are the real grade standings.
  test("S02-1 (fixed, FINDING-12): grade categories (Klassenstufe) of a school tournament give the real grade standings", async ({ driver }) => {
    test.setTimeout(180_000);
    const fixture = loadAltbach(FIXTURE);
    const kl34 = fixture.players.filter((p) => p.category === "Kl 3/4");
    // Birth years cannot stand in: no "born in Y or later" cut yields exactly the Kl 3/4 children.
    const cuts = [...new Set(fixture.players.map((p) => p.birthYear ?? 0))].filter((y) => {
      const inCut = fixture.players.filter((p) => (p.birthYear ?? 0) >= y).map((p) => p.key).sort();
      return JSON.stringify(inCut) === JSON.stringify(kl34.map((p) => p.key).sort());
    });
    expect(cuts).toEqual([]);

    const ctx = await createAltbachField(driver, fixture, { fields: UNRATED, rounds: 3 });
    const tid = ctx.tournamentId;
    expect((await postRound(driver, tid)).status).toBe(201);
    await playOpenGames(driver, tid, 1, 1);
    const put = await driver.rawRequest("PUT", `/api/tournaments/${tid}/categories`, {
      categories: [
        { type: "GRADE", name: "Kl 3/4", minValue: 3, maxValue: 4, priority: 1 },
        { type: "GRADE", name: "Kl 5/7", minValue: 5, maxValue: 7, priority: 2 },
      ],
    });
    expect(put.status, JSON.stringify(put.body)).toBe(200);
    const cats = put.body as { id: string; type: string; name: string; minValue: number | null; maxValue: number }[];
    expect(cats.map((c) => [c.type, c.name, c.minValue, c.maxValue])).toEqual([
      ["GRADE", "Kl 3/4", 3, 4],
      ["GRADE", "Kl 5/7", 5, 7],
    ]);
    // An unknown type is still refused.
    const unknown = await driver.rawRequest("PUT", `/api/tournaments/${tid}/categories`, {
      categories: [{ type: "KLASSENSTUFE", name: "Kl 3/4", maxValue: 4, priority: 0 }],
    });
    expect(unknown.status).toBe(400);

    type Rows = { data: { rows: { playerId: string; rank: number; score: number }[] } };
    const overall = ((await driver.rawRequest("GET", `/api/public/tournaments/${ctx.publicSlug}/standings.json`)).body as Rows).data.rows;
    const grade = new Map(fixture.players.map((p) => [pid(ctx, p.key), p.category]));
    for (const cat of cats) {
      const res = await driver.rawRequest("GET", `/api/public/tournaments/${ctx.publicSlug}/standings.json?category=${cat.id}`);
      expect(res.status).toBe(200);
      const rows = (res.body as Rows).data.rows;
      // Exactly the children of that grade group, in the overall order, re-ranked (ties shared), scores unchanged.
      const expected = overall.filter((r) => grade.get(r.playerId) === cat.name);
      expect(expected.length, cat.name).toBeGreaterThan(0);
      expect(rows.map((r) => keyOf(ctx, r.playerId)), cat.name).toEqual(expected.map((r) => keyOf(ctx, r.playerId)));
      expect(rows.map((r) => r.rank)).toEqual(categoryRanks(expected));
      expect(rows.map((r) => r.score)).toEqual(expected.map((r) => r.score));
      // The kiosk snapshot filters the same way.
      const kiosk = await driver.rawRequest("GET", `/api/public/tournaments/${ctx.publicSlug}/snapshot/standings?category=${cat.id}`);
      expect(kiosk.status).toBe(200);
      expect((kiosk.body as { rows: { playerId: string }[] }).rows.map((r) => r.playerId), `kiosk ${cat.name}`).toEqual(rows.map((r) => r.playerId));
    }
    // The two children born 2015 land in different grade groups.
    const inCat = async (name: string) => {
      const cat = cats.find((c) => c.name === name)!;
      const rows = ((await driver.rawRequest("GET", `/api/public/tournaments/${ctx.publicSlug}/standings.json?category=${cat.id}`)).body as Rows).data.rows;
      return rows.map((r) => keyOf(ctx, r.playerId));
    };
    expect(await inCat("Kl 5/7")).toContain("A159");
    expect(await inCat("Kl 3/4")).toContain("A170");

    // A plain copy keeps the grade ranges (lower bound included).
    const copy = await driver.rawRequest("POST", `/api/tournaments/${tid}/copy`, {});
    expect(copy.status, JSON.stringify(copy.body)).toBe(201);
    const copied = await driver.rawRequest("GET", `/api/tournaments/${(copy.body as { id: string }).id}/categories`);
    expect((copied.body as typeof cats).map((c) => [c.type, c.name, c.minValue, c.maxValue])).toEqual([
      ["GRADE", "Kl 3/4", 3, 4],
      ["GRADE", "Kl 5/7", 5, 7],
    ]);
  });
});

// ─── Local helpers ────────────────────────────────────────────────────────

/**
 * The ranks of a category table (F-B6): the overall order re-ranked from 1,
 * players who share a rank in the overall table share it in the category too
 * (competition ranking: 1, 2, 2, 4).
 */
function categoryRanks(overallRows: readonly { rank: number }[]): number[] {
  return overallRows.map((row, i) => {
    let first = i;
    while (first > 0 && overallRows[first - 1].rank === row.rank) first--;
    return first + 1;
  });
}

function addLatePlayer(driver: TournamentDriver, tid: string, name: string, extra: Record<string, unknown> = {}) {
  return driver.rawRequest("POST", `/api/tournaments/${tid}/players`, { name, ratingNational: 0, ratingInternational: 0, ...extra });
}

async function scoresById(driver: TournamentDriver, tid: string): Promise<Map<string, number>> {
  const res = await driver.rawRequest("GET", `/api/tournaments/${tid}/standings`);
  expect(res.status).toBe(200);
  return new Map((res.body as { rows: { playerId: string; score: number }[] }).rows.map((r) => [r.playerId, r.score]));
}

/** The result codes of a player's TRF round columns. */
function trfCodes(trf: string, name: string): string[] {
  const line = trf.split("\n").find((l) => l.startsWith("001 ") && l.includes(name));
  expect(line, `TRF line of ${name}`).toBeDefined();
  const cols = line!.slice(91);
  const out: string[] = [];
  for (let i = 0; i < cols.length; i += 10) {
    const chunk = cols.slice(i, i + 10);
    if (chunk.trim() === "") continue;
    out.push(chunk.trim().split(/\s+/)[2]);
  }
  return out;
}

/** How many audit entries of this type the tournament has. */
async function audited(driver: TournamentDriver, tid: string, type: string): Promise<number> {
  const res = await driver.rawRequest("GET", `/api/tournaments/${tid}/audit?limit=200`);
  expect(res.status).toBe(200);
  return (res.body as { items: { type: string }[] }).items.filter((i) => i.type === type).length;
}

async function submit(driver: TournamentDriver, tid: string, n: number, results: { pairingId: string; result: string }[]) {
  const res = await driver.rawRequest("PATCH", `/api/tournaments/${tid}/rounds/${n}`, { results });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
}

/** Pairs that met in a round before `n`. */
function metPairs(rounds: readonly RoundData[], n: number): Set<string> {
  return new Set(
    rounds.filter((r) => r.roundNumber < n).flatMap((r) => gamesOf(r).map((g) => pairKey(g.whitePlayerId, g.blackPlayerId!))),
  );
}

export type { AltbachContext };
