import { test, expect } from "../../../fixtures/base";
import type { RoundData, TournamentDriver } from "../../../drivers/tournament-driver";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";
import { seededRandom } from "../../../data/result-generators";
import { expectBlocked, forceComplete, postRound, type RawResponse } from "../../../helpers/blocks";
import { createEvent, type CreatedEvent } from "../../../helpers/events";
import { missedRounds } from "../../../helpers/entrants";
import { fillRandom, playToTheEnd, roundStatuses, testCopyWithRounds } from "../../../helpers/test-copy";
import { uniqueId } from "../../../helpers/unique-id";
import {
  closingSweep,
  comparableStandings,
  createAltbachTournament,
  getRound,
  loadAltbach,
  replayRound,
  tracked,
  type AltbachContext,
  type ReplaySummary,
} from "../../../helpers/altbach";
import {
  auditItems,
  backupRows,
  excerpt,
  expectStandingsMatchTrf,
  hubSummary,
  newBackups,
  patchPlayer,
  playerRows,
  publicEventTournamentIds,
  refreshIds,
  type BackupRow,
} from "./04-helpers";
import { backupExport, deleteTournament, identityOf, playState, putSettings, roundsByName } from "./08-helpers";

/**
 * Altbach day, scenario 08 — rehearse the rest of WJPT U10 on a test copy,
 * then undo mid-event edits on the real one with the automatic backups.
 *
 * Base: WJPT U10 (21 players, 5 rounds, a bye every round), rounds 1-3 paired
 * by the engine (bbpPairings with SORT_TO_END reproduces SwissChess for U10:
 * every game of rounds 1-3 is the recorded one — `different === 0`, a
 * regression check) with the recorded results.
 *
 * Rehearsal: a test copy with rounds is the original's state (rounds,
 * results, standings, the next round's pairing), DRAFT and invisible on
 * every public surface, refused for publishing / the event / rating exports;
 * fill-random is deterministic per seed, keeps entered results unless
 * `overwrite`, and plays the copy to its end; chaos on the copy (convert,
 * delete rounds, reset, delete the copy) leaves the original byte-for-byte
 * unchanged; random results on the real one are never possible.
 *
 * Undo: mid-event edits on the real tournament each leave the automatic
 * backup the arbiter expects; restoring the backup taken before round 4
 * brings back exactly the state after round 3, its BEFORE_RESTORE snapshot
 * undoes the undo; a test copy's backup never restores over the real one,
 * its import is a test copy; foreign / other-type / older backups; a restore
 * while a round is under way; then the event continues to the end.
 *
 * Findings were pinned as `test.fail("S08-n: …")`; S08-1, S08-2 and S08-3
 * are fixed (altbach-day FINDING-25 / 26 / 27) and run as plain tests.
 */

test.describe.configure({ retries: 0, mode: "parallel" });

const SORT_TO_END = { unratedHandling: "SORT_TO_END" };

/** The event with U10 replayed by the engine up to round 3 (recorded results; the pairings must be SwissChess'). */
async function u10ToRound3(driver: TournamentDriver): Promise<{ event: CreatedEvent; ctx: AltbachContext; summaries: ReplaySummary[] }> {
  const event = await createEvent(driver, {
    name: `Altbach U10 ${uniqueId()}`,
    fields: { location: "Altbach", dateFrom: "2026-06-14", dateTo: "2026-06-14" },
  });
  const ctx = await createAltbachTournament(driver, loadAltbach("wjpt-u10"), { eventId: event.id, fields: SORT_TO_END });
  const summaries: ReplaySummary[] = [];
  for (const n of [1, 2, 3]) {
    const s = await replayRound(driver, ctx, n, { mode: "engine" });
    summaries.push(s);
    // Regression check: bbpPairings pairs U10 exactly as SwissChess did.
    expect.soft(s.different, `U10 R${n}: games the engine pairs differently from SwissChess`).toBe(0);
    expect.soft(s.byes.app, `U10 R${n}: bye`).toEqual(s.byes.recorded);
    expect((await getRound(driver, ctx, n)).status).toBe("COMPLETED");
  }
  return { event, ctx, summaries };
}

/** Everything of the original a test copy must never touch: backup export, backups list, audit types. */
async function untouchable(driver: TournamentDriver, tid: string) {
  return {
    backup: await backupExport(driver, tid),
    backups: await backupRows(driver, tid),
    audit: (await auditItems(driver, tid)).map((a) => a.type),
  };
}

/** The round's pairing by names, ids dropped. */
function previewShape(round: { pairings: { boardNumber: number; whitePlayer: { name?: string; id: string }; blackPlayer: { name?: string; id: string } | null }[] }, names: Map<string, string>) {
  return round.pairings
    .map((p) => ({
      board: p.boardNumber,
      white: names.get(p.whitePlayer.id) ?? p.whitePlayer.name,
      black: p.blackPlayer ? (names.get(p.blackPlayer.id) ?? p.blackPlayer.name) : null,
    }))
    .sort((a, b) => a.board - b.board);
}

/** The first game of round `n` that has no result yet. */
async function firstOpenGame(driver: TournamentDriver, tid: string, n: number) {
  const r = (await driver.rawRequest("GET", `/api/tournaments/${tid}/rounds/${n}`)).body as RoundData;
  return (r.pairings ?? []).find((p) => p.blackPlayerId !== null && p.result === "NOT_PLAYED")!;
}

/** The trigger list of `rows` (oldest first). */
const triggers = (rows: readonly BackupRow[]) => rows.map((b) => b.trigger);

/**
 * POST a restore (stored backup: no body; uploaded file: the backup) or a
 * backup import. No retry: since S08-3 (FINDING-27) a restore writes in
 * batches under the tournament-sized transaction limit and never answers 500.
 */
function restore(driver: TournamentDriver, path: string, body?: unknown): Promise<RawResponse> {
  return driver.rawRequest("POST", path, body);
}

test.describe("Altbach day 08 — rehearsal on a test copy, undo on the real U10", () => {
  test("rehearsal: test copy with rounds = the original; invisible; fill-random variants; played to the end; chaos on the copy; the original untouched", async ({
    driver: raw,
    playwright,
  }) => {
    test.setTimeout(1_200_000);
    const t = tracked(raw);
    const driver = t.driver;
    const { event, ctx } = await u10ToRound3(driver);
    const original = ctx.tournamentId;
    const before = await untouchable(driver, original);
    const copies: string[] = [];

    let copyA = "";
    await test.step("test copy with rounds: DRAFT, flagged, outside the event, identical rounds / standings / next pairing", async () => {
      copyA = await testCopyWithRounds(driver, original);
      copies.push(copyA);
      const id = await identityOf(driver, copyA);
      expect(id).toMatchObject({ isTestCopy: true, testCopyOfId: original, visibility: "DRAFT", eventId: null, status: "IN_PROGRESS" });
      expect(await roundsByName(driver, copyA)).toEqual(await roundsByName(driver, original));
      expect(await comparableStandings(driver, copyA)).toEqual(await comparableStandings(driver, original));
      // The next round is paired as the original's would be (the original only previews: nothing written).
      const pOrig = await postRound(driver, original, { preview: true });
      const pCopy = await postRound(driver, copyA, { preview: true });
      expect(pOrig.status, excerpt(pOrig)).toBe(200);
      expect(pCopy.status, excerpt(pCopy)).toBe(200);
      const namesO = new Map((await playerRows(driver, original)).map((p) => [p.id, p.name]));
      const namesC = new Map((await playerRows(driver, copyA)).map((p) => [p.id, p.name]));
      const roundOf = (r: RawResponse) => (r.body as { rounds: never[] }).rounds[0];
      expect(previewShape(roundOf(pCopy), namesC)).toEqual(previewShape(roundOf(pOrig), namesO));
    });

    await test.step("never public: pages / JSON / lists / event hub, publish and event refused, rating exports refused", async () => {
      const copy = await identityOf(driver, copyA);
      const slug = String(copy.publicSlug);
      const anonymous = await playwright.request.newContext({ baseURL: test.info().project.use.baseURL });
      try {
        for (const path of [`/public/tournaments/${slug}`, `/public/kiosk/${slug}`]) {
          const res = await anonymous.get(path);
          const html = await res.text();
          expect(res.status() === 404 || html.includes("NEXT_HTTP_ERROR_FALLBACK;404"), path).toBe(true);
          expect(html, path).not.toContain(String(copy.name));
        }
        for (const f of ["tournament.json", "standings.json", "pairings.json"]) {
          expect((await anonymous.get(`/api/public/tournaments/${slug}/${f}`)).status(), f).toBe(404);
        }
        const list = await anonymous.get("/api/public/tournaments");
        expect(await list.text()).not.toContain(copyA);
      } finally {
        await anonymous.dispose();
      }
      expect(await publicEventTournamentIds(driver, event.publicSlug)).toEqual([original]);
      expect(await hubSummary(driver, event.publicSlug)).toEqual({ sections: 1, players: 21 });

      expectBlocked(await putSettings(driver, copyA, { visibility: "PUBLISHED" }), "TEST_COPY_NOT_PUBLIC", false);
      expectBlocked(await driver.rawRequest("PUT", `/api/tournaments/${copyA}/event`, { eventId: event.id }), "TEST_COPY_NOT_PUBLIC", false);
      expect((await identityOf(driver, copyA)).visibility).toBe("DRAFT");
      for (const path of ["export/dwz", "export/rating-report"]) {
        const res = await driver.rawRequest("GET", `/api/tournaments/${copyA}/${path}`);
        const block = expectBlocked(res, "TEST_COPY_RATING_EXPORT", false).block;
        expect(block.workarounds.map((w) => w.id)).toContain("openOriginal");
      }
      const trf = await driver.rawRequest("GET", `/api/tournaments/${copyA}/export/trf`);
      test.info().annotations.push({ type: "test-copy-trf-export", description: String(trf.status) });
    });

    let copyB = "";
    let copyC = "";
    await test.step("fill-random: the same seed on the same round gives the same results; overwrite false keeps an entered result", async () => {
      copyB = await testCopyWithRounds(driver, original);
      copyC = await testCopyWithRounds(driver, original);
      copies.push(copyB, copyC);
      for (const c of [copyA, copyB, copyC]) expect((await postRound(driver, c)).status).toBe(201);
      expect(await roundsByName(driver, copyB)).toEqual(await roundsByName(driver, copyA));
      // The arbiter enters board 1 by hand in A and B, then fills the rest with seed 4242.
      for (const c of [copyA, copyB]) {
        const game = await firstOpenGame(driver, c, 4);
        expect((await driver.rawRequest("PATCH", `/api/tournaments/${c}/rounds/4`, { results: [{ pairingId: game.id, result: "DRAW" }] })).status).toBe(200);
      }
      const opts = { seed: 4242, body: { drawRate: 0.3, forfeitRate: 0.1, avoidTies: true } };
      const fa = await fillRandom(driver, copyA, 4, opts);
      const fb = await fillRandom(driver, copyB, 4, opts);
      for (const f of [fa, fb]) {
        expect(f.status, excerpt(f)).toBe(200);
        expect(f.body).toMatchObject({ seed: 4242, filled: 9, roundNumber: 4, status: "COMPLETED" });
      }
      const ra = await roundsByName(driver, copyA);
      expect(await roundsByName(driver, copyB)).toEqual(ra);
      const r4 = ra.find((r) => r.round === 4)!;
      expect(r4.games.filter((g) => g.result === "DRAW").length).toBeGreaterThanOrEqual(1);
      expect(r4.games.find((g) => g.board === Math.min(...r4.games.filter((x) => x.black).map((x) => x.board)))?.result).toBe("DRAW");
      // A completed round is not filled again, overwrite or not.
      const again = await fillRandom(driver, copyA, 4, { seed: 1, body: { overwrite: true } });
      expect(again.status, excerpt(again)).toBe(400);
      // Audited as RESULT_ENTERED with the fill's parameters.
      const entered = (await auditItems(driver, copyA, "RESULT_ENTERED")).at(-1)!;
      expect(entered.payload?.meta).toMatchObject({ roundNumber: 4, randomFill: { seed: 4242, drawRate: 0.3, forfeitRate: 0.1, overwrite: false } });
    });

    await test.step("fill-random with overwrite and forfeitRate 1: the entered result is replaced, backed up first", async () => {
      const game = await firstOpenGame(driver, copyC, 4);
      expect((await driver.rawRequest("PATCH", `/api/tournaments/${copyC}/rounds/4`, { results: [{ pairingId: game.id, result: "DRAW" }] })).status).toBe(200);
      const backups = await backupRows(driver, copyC);
      const f = await fillRandom(driver, copyC, 4, { seed: 77, body: { overwrite: true, forfeitRate: 1 } });
      expect(f.status, excerpt(f)).toBe(200);
      expect(f.body).toMatchObject({ filled: 10, status: "COMPLETED" });
      const r4 = (await roundsByName(driver, copyC)).find((r) => r.round === 4)!;
      for (const g of r4.games.filter((x) => x.black)) expect(g.result, `board ${g.board}`).toMatch(/_FORFEIT$/);
      expect(triggers(await newBackups(driver, copyC, backups))).toEqual(["RESULT_OVERRIDDEN"]);
      expect((await auditItems(driver, copyC, "RESULT_OVERRIDDEN")).at(-1)?.payload?.meta).toMatchObject({ overrideCount: 1 });
    });

    await test.step("copy A played to the end; standings and TRF agree", async () => {
      const end = await playToTheEnd(driver, copyA);
      expect((end.body as { code?: string }).code, excerpt(end)).toBe("TOURNAMENT_COMPLETED");
      const statuses = await roundStatuses(driver, copyA);
      expect([...statuses.values()]).toEqual(["COMPLETED", "COMPLETED", "COMPLETED", "COMPLETED", "COMPLETED"]);
      expect((await identityOf(driver, copyA)).status).toBe("COMPLETED");
      await expectStandingsMatchTrf(driver, copyA, "test copy A");
    });

    await test.step("random results on the real U10: never, whatever is acknowledged", async () => {
      for (const [n, query, body] of [
        [3, "", {}],
        [3, "?ack=FILL_RANDOM_NOT_TEST_COPY&force=1", { acknowledge: ["FILL_RANDOM_NOT_TEST_COPY"], breakGlass: true, overwrite: true }],
        [4, "", {}],
      ] as const) {
        const res = await fillRandom(driver, original, n, { query, body });
        const block = expectBlocked(res, "FILL_RANDOM_NOT_TEST_COPY", false).block;
        expect(block.workarounds.map((w) => w.id)).toContain("createTestCopy");
      }
    });

    await test.step("copies the arbiter may try: rounds without test (refused), plain copy, copies of a test copy", async () => {
      const count = async () => ((await driver.rawRequest("GET", "/api/tournaments?limit=100")).body as unknown[] | { tournaments?: unknown[] });
      const before = JSON.stringify(await count());
      for (const body of [{ withRounds: true }, { test: false, withRounds: true }]) {
        expectBlocked(await driver.rawRequest("POST", `/api/tournaments/${original}/copy`, body), "COPY_ROUNDS_NEEDS_TEST", false);
      }
      expect(JSON.stringify(await count())).toBe(before);

      const plain = await driver.rawRequest("POST", `/api/tournaments/${original}/copy`, {});
      expect(plain.status, excerpt(plain)).toBe(201);
      const plainId = (plain.body as { id: string }).id;
      copies.push(plainId);
      expect(await identityOf(driver, plainId)).toMatchObject({ isTestCopy: false, status: "SETUP", eventId: null });
      expect(await roundsByName(driver, plainId)).toEqual([]);
      const ps = await playerRows(driver, plainId);
      expect(ps.map((p) => p.name).sort()).toEqual((await playerRows(driver, original)).map((p) => p.name).sort());
      expect(ps.every((p) => p.active)).toBe(true);

      const ofCopy = await driver.rawRequest("POST", `/api/tournaments/${copyA}/copy`, { test: true, withRounds: true });
      expect(ofCopy.status, excerpt(ofCopy)).toBe(201);
      const ofCopyId = (ofCopy.body as { id: string }).id;
      copies.push(ofCopyId);
      expect(await identityOf(driver, ofCopyId)).toMatchObject({ isTestCopy: true, testCopyOfId: copyA, visibility: "DRAFT", status: "COMPLETED" });
      expect(await roundsByName(driver, ofCopyId)).toEqual(await roundsByName(driver, copyA));

      const plainOfCopy = await driver.rawRequest("POST", `/api/tournaments/${copyA}/copy`, {});
      expect(plainOfCopy.status, excerpt(plainOfCopy)).toBe(201);
      const pocId = (plainOfCopy.body as { id: string }).id;
      copies.push(pocId);
      const poc = await identityOf(driver, pocId);
      test.info().annotations.push({ type: "plain-copy-of-test-copy", description: JSON.stringify(poc) });
      expect(await roundsByName(driver, pocId)).toEqual([]);
    });

    await test.step("chaos on copy B: convert, delete a round, reset, delete the copy", async () => {
      const convert = await driver.rawRequest("PUT", `/api/tournaments/${copyB}`, {
        action: "convertType",
        targetType: "ROUND_ROBIN",
        acknowledge: ["CONVERT_AFTER_ROUNDS"],
      });
      test.info().annotations.push({ type: "convert-copy", description: excerpt(convert, 300) });
      expect(convert.status, excerpt(convert)).toBeLessThan(500);
      const latest = (await roundStatuses(driver, copyB)).size;
      if (latest > 0) {
        const del = await driver.rawRequest("DELETE", `/api/tournaments/${copyB}/rounds/${latest}`);
        test.info().annotations.push({ type: "delete-round-copy", description: excerpt(del, 200) });
        expect(del.status, excerpt(del)).toBeLessThan(500);
      }
      const slug = String((await identityOf(driver, copyB)).publicSlug);
      const reset = await driver.rawRequest("POST", `/api/tournaments/${copyB}/reset`, { confirmSlug: slug });
      expect(reset.status, excerpt(reset)).toBe(200);
      expect(await roundsByName(driver, copyB)).toEqual([]);
      await deleteTournament(driver, copyB);
      expect((await driver.rawRequest("GET", `/api/tournaments/${copyB}`)).status).toBe(404);
    });

    await test.step("the original is byte-for-byte unchanged; its audit trail only gained the copies", async () => {
      const after = await untouchable(driver, original);
      expect(after.backup).toEqual(before.backup);
      expect(after.backups).toEqual(before.backups);
      const added = after.audit.slice(before.audit.length);
      expect(after.audit.slice(0, before.audit.length)).toEqual(before.audit);
      // Copies of the original: A, B, C and the plain one (the copies of copy A are A's).
      expect(added).toEqual(["TOURNAMENT_COPIED", "TOURNAMENT_COPIED", "TOURNAMENT_COPIED", "TOURNAMENT_COPIED"]);
      for (const c of copies.filter((x) => x !== copyB)) await deleteTournament(driver, c);
      expect(await untouchable(driver, original)).toMatchObject({ backup: before.backup, backups: before.backups });
      expect(await publicEventTournamentIds(driver, event.publicSlug)).toEqual([original]);
    });

    await test.step("closing sweep of the original (3 rounds)", async () => {
      const sliced = { ...ctx, fixture: { ...ctx.fixture, rounds: ctx.fixture.rounds.slice(0, 3) } };
      await closingSweep(driver, sliced, { eventSlug: event.publicSlug, expectedOverrides: ctx.acceptedBlocks });
    });
    t.expectNoServerErrors();
  });

  test("undo: mid-event edits leave backups, restoring the one before round 4 gives back round 3 exactly, BEFORE_RESTORE undoes the undo; then to the end", async ({
    driver: raw,
  }) => {
    test.setTimeout(1_200_000);
    const t = tracked(raw);
    const driver = t.driver;
    const { event, ctx } = await u10ToRound3(driver);
    const tid = ctx.tournamentId;
    const identity = await identityOf(driver, tid);
    const state3 = await playState(driver, tid);
    const export3 = await backupExport(driver, tid);
    const log: { action: string; backups: string[] }[] = [];
    const did = async (action: string, fn: () => Promise<void>) => {
      const b = await backupRows(driver, tid);
      await fn();
      const added = await newBackups(driver, tid, b);
      log.push({ action, backups: triggers(added) });
      return added;
    };

    await test.step("the automatic backups of rounds 1-3", async () => {
      const rows = await backupRows(driver, tid);
      test.info().annotations.push({ type: "backups-after-r3", description: JSON.stringify(triggers([...rows].reverse())) });
      expect(triggers(rows).filter((x) => x === "PAIRING_GENERATION").length + triggers(rows).filter((x) => x === "BLOCK_OVERRIDE").length).toBe(3);
    });

    let beforeR4: BackupRow | undefined;
    let withdrawn = "";
    await test.step("mid-event edits on the real U10, each with the backup it should leave", async () => {
      [beforeR4] = await did("pair round 4", async () => {
        expect((await postRound(driver, tid)).status).toBe(201);
      });
      expect(beforeR4?.trigger).toBe("PAIRING_GENERATION");
      const r4 = await getRound(driver, ctx, 4);
      const games = (r4.pairings ?? []).filter((p) => p.blackPlayerId !== null);
      await did("enter half of round 4", async () => {
        const res = await driver.rawRequest("PATCH", `/api/tournaments/${tid}/rounds/4`, { results: seededRandom(games.slice(0, 5), 44) });
        expect(res.status).toBe(200);
      });
      await did("correct an entered result", async () => {
        const current = (await getRound(driver, ctx, 4)).pairings!.find((p) => p.id === games[0].id)!.result;
        const res = await driver.rawRequest("PATCH", `/api/tournaments/${tid}/rounds/4`, {
          results: [{ pairingId: games[0].id, result: current === "DRAW" ? "WHITE_WIN" : "DRAW" }],
        });
        expect(res.status).toBe(200);
      });
      await did("swap the colours of an open game", async () => {
        const res = await driver.rawRequest("POST", `/api/tournaments/${tid}/rounds/4/pairings/swap-colors`, { pairingIds: [games[7].id] });
        test.info().annotations.push({ type: "swap-colors", description: excerpt(res, 200) });
        expect(res.status, excerpt(res)).toBeLessThan(300);
      });
      withdrawn = games[1].whitePlayerId;
      await did("withdraw a player whose game is entered", async () => {
        expect((await patchPlayer(driver, tid, withdrawn, { active: false })).status).toBe(200);
      });
      await did("late entry with missed rounds 1-3", async () => {
        const res = await driver.rawRequest("POST", `/api/tournaments/${tid}/players`, {
          name: "Player Late U10",
          ratingNational: 700,
          ratingInternational: 0,
          missedRounds: missedRounds("ZERO_POINT_BYE", 1, 2, 3),
        });
        expect(res.status, excerpt(res)).toBe(201);
        test.info().annotations.push({ type: "late-entry-notice", description: JSON.stringify((res.body as { notice?: unknown }).notice ?? null) });
      });
      await did("force-complete round 4 (accepting FORCE_COMPLETE_ROUND)", async () => {
        const asked = await forceComplete(driver, tid, 4);
        expectBlocked(asked, "FORCE_COMPLETE_ROUND", true);
        const ok = await forceComplete(driver, tid, 4, { ack: ["FORCE_COMPLETE_ROUND"] });
        expect(ok.status, excerpt(ok)).toBe(200);
      });
      test.info().annotations.push({ type: "backups-per-action", description: JSON.stringify(log) });
      const byAction = Object.fromEntries(log.map((l) => [l.action, l.backups]));
      expect(byAction).toMatchObject({
        "pair round 4": ["PAIRING_GENERATION"],
        "enter half of round 4": [],
        "correct an entered result": ["RESULT_OVERRIDDEN"],
        "swap the colours of an open game": ["PAIRING_EDITED"],
        "force-complete round 4 (accepting FORCE_COMPLETE_ROUND)": ["ROUND_FORCE_COMPLETED"],
      });
      expect((await getRound(driver, ctx, 4)).status).toBe("COMPLETED");
    });

    const state4 = await playState(driver, tid);
    const export4 = await backupExport(driver, tid);
    await test.step("restore the backup taken before round 4: exactly the state after round 3", async () => {
      const res = await restore(driver, `/api/tournaments/${tid}/backups/${beforeR4!.id}`);
      expect(res.status, excerpt(res)).toBe(200);
      expect(await playState(driver, tid)).toEqual(state3);
      expect(await backupExport(driver, tid)).toEqual(export3);
      expect(await identityOf(driver, tid)).toEqual(identity);
      const newest = (await backupRows(driver, tid))[0];
      expect(newest.trigger).toBe("BEFORE_RESTORE");
    });

    await test.step("undo the undo: restoring BEFORE_RESTORE brings round 4, the withdrawal and the late entrant back", async () => {
      const snapshot = (await backupRows(driver, tid))[0];
      const res = await restore(driver, `/api/tournaments/${tid}/backups/${snapshot.id}`);
      expect(res.status, excerpt(res)).toBe(200);
      expect(await playState(driver, tid)).toEqual(state4);
      expect(await backupExport(driver, tid)).toEqual(export4);
      // …and again to the state after round 3 (the arbiter's final decision).
      const again = await restore(driver, `/api/tournaments/${tid}/backups/${beforeR4!.id}`);
      expect(again.status).toBe(200);
      expect(await playState(driver, tid)).toEqual(state3);
    });

    await test.step("a test copy's backup over the real U10: RESTORE_TEST_COPY_OVER_REAL, never; imported it is a test copy", async () => {
      const copyId = await testCopyWithRounds(driver, tid);
      const copyBackup = (await driver.rawRequest("GET", `/api/tournaments/${copyId}/export/backup`)).body as Record<string, unknown>;
      expect(copyBackup.tournament).toMatchObject({ isTestCopy: true });
      const before = await backupExport(driver, tid);
      for (const [query, extra] of [
        ["", {}],
        ["?ack=RESTORE_TEST_COPY_OVER_REAL&force=1", { acknowledge: ["RESTORE_TEST_COPY_OVER_REAL"], breakGlass: true }],
      ] as const) {
        const res = await driver.rawRequest("POST", `/api/tournaments/${tid}/restore${query}`, { ...copyBackup, ...extra });
        const block = expectBlocked(res, "RESTORE_TEST_COPY_OVER_REAL", false).block;
        expect(block.workarounds.map((w) => w.id)).toEqual(["importAsNewTournament"]);
      }
      expect(await backupExport(driver, tid)).toEqual(before);
      const imported = await restore(driver, "/api/tournaments/import", copyBackup);
      expect(imported.status, excerpt(imported)).toBe(201);
      const importedId = (imported.body as { id: string }).id;
      expect(await identityOf(driver, importedId)).toMatchObject({ isTestCopy: true, visibility: "DRAFT", eventId: null });
      expect(await roundsByName(driver, importedId)).toEqual(await roundsByName(driver, tid));
      // Consistent with every other test copy: no event, no rating export, random results allowed, not public.
      expectBlocked(await driver.rawRequest("PUT", `/api/tournaments/${importedId}/event`, { eventId: event.id }), "TEST_COPY_NOT_PUBLIC", false);
      expectBlocked(await driver.rawRequest("GET", `/api/tournaments/${importedId}/export/dwz`), "TEST_COPY_RATING_EXPORT", false);
      const slug = String((await identityOf(driver, importedId)).publicSlug);
      expect((await driver.rawRequest("GET", `/api/public/tournaments/${slug}/standings.json`)).status).toBe(404);
      expect((await postRound(driver, importedId)).status).toBe(201);
      expect((await fillRandom(driver, importedId, 4, { seed: 5 })).status).toBe(200);
      // The real one's backup imports as a real tournament (outside any event).
      const real = await restore(driver, "/api/tournaments/import", (await driver.rawRequest("GET", `/api/tournaments/${tid}/export/backup`)).body);
      expect(real.status, excerpt(real)).toBe(201);
      const realId = (real.body as { id: string }).id;
      test.info().annotations.push({ type: "real-import", description: JSON.stringify(await identityOf(driver, realId)) });
      expect(await identityOf(driver, realId)).toMatchObject({ isTestCopy: false, eventId: null });
      for (const x of [copyId, importedId, realId]) await deleteTournament(driver, x);
      expect(await playState(driver, tid)).toEqual(state3);
    });

    await test.step("a backup of another tournament / another type over U10: what the restore does, and its undo", async () => {
      const other = await driver.rawRequest("POST", "/api/tournaments", {
        ...new TournamentBuilder().wam().withRounds(3).withName(`Other WAM ${uniqueId()}`).build(),
      });
      expect(other.status).toBe(201);
      const otherId = (other.body as { id: string }).id;
      await driver.rawRequest("POST", `/api/tournaments/${otherId}/players/bulk`, {
        players: generatePlayers(8, { groupSplit: ["A", "A", "A", "A", "B", "B", "B", "B"] }),
      });
      const otherBackup = (await driver.rawRequest("GET", `/api/tournaments/${otherId}/export/backup`)).body as Record<string, unknown>;
      // S08-2 (fixed): asked first, naming both; nothing written, no snapshot.
      const backupsBefore = (await backupRows(driver, tid)).length;
      const asked = expectBlocked(await restore(driver, `/api/tournaments/${tid}/restore`, otherBackup), "RESTORE_OTHER_TOURNAMENT", true);
      expect(asked.block.workarounds.map((w) => w.id)).toEqual(["importAsNewTournament"]);
      expect(asked.block.reason).toContain(String(identity.name));
      expect(asked.block.reason).toContain(String((otherBackup.tournament as { name: string }).name));
      expect(await playState(driver, tid)).toEqual(state3);
      expect((await backupRows(driver, tid)).length).toBe(backupsBefore);
      // Accepted: the restore runs; the event and the public slug stay the tournament's.
      const res = await restore(driver, `/api/tournaments/${tid}/restore`, { ...otherBackup, acknowledge: ["RESTORE_OTHER_TOURNAMENT"] });
      expect(res.status, excerpt(res)).toBe(200);
      const after = await identityOf(driver, tid);
      test.info().annotations.push({ type: "foreign-backup-restore", description: JSON.stringify({ after }) });
      expect(after).toMatchObject({ type: "WAM", eventId: identity.eventId, publicSlug: identity.publicSlug });
      expect((await auditItems(driver, tid, "BLOCK_OVERRIDDEN")).length).toBeGreaterThanOrEqual(1);
      // Undo with the BEFORE_RESTORE snapshot.
      const snapshot = (await backupRows(driver, tid))[0];
      expect(snapshot.trigger).toBe("BEFORE_RESTORE");
      expect((await restore(driver, `/api/tournaments/${tid}/backups/${snapshot.id}`)).status).toBe(200);
      expect(await playState(driver, tid)).toEqual(state3);
      expect(await identityOf(driver, tid)).toEqual(identity);
      await deleteTournament(driver, otherId);
    });

    await test.step("an older backup without the optional newer fields still restores", async () => {
      const old = structuredClone(export3) as Record<string, unknown> & {
        tournament: Record<string, unknown>;
        rounds: Record<string, unknown>[];
        players: Record<string, unknown>[];
      };
      delete old.stages;
      delete old.tournament.visibility;
      delete old.tournament.unratedHandling;
      for (const r of old.rounds) delete r.pairingSystem;
      for (const p of old.players) delete p.ratingNationalAtStart;
      const res = await restore(driver, `/api/tournaments/${tid}/restore`, { ...old, exportedAt: new Date().toISOString() });
      expect(res.status, excerpt(res)).toBe(200);
      const s = await playState(driver, tid);
      expect(s.rounds).toEqual(state3.rounds);
      expect(s.players).toEqual(state3.players);
      expect(s.standings.map((r) => [r.name, r.score])).toEqual(state3.standings.map((r) => [r.name, r.score]));
      const ready = await driver.rawRequest("GET", `/api/tournaments/${tid}/rounds/next/readiness`);
      test.info().annotations.push({ type: "older-backup-readiness", description: excerpt(ready, 300) });
      // Back to the full state (the uploaded restore of the export taken after round 3).
      const full = await restore(driver, `/api/tournaments/${tid}/restore`, { ...export3, exportedAt: new Date().toISOString() });
      expect(full.status, excerpt(full)).toBe(200);
      expect(await backupExport(driver, tid)).toEqual(export3);
    });

    await test.step("restore while round 4 is under way: round 4 goes, round 3's state is back", async () => {
      expect((await postRound(driver, tid)).status).toBe(201);
      const open = await firstOpenGame(driver, tid, 4);
      expect((await driver.rawRequest("PATCH", `/api/tournaments/${tid}/rounds/4`, { results: [{ pairingId: open.id, result: "WHITE_WIN" }] })).status).toBe(200);
      const res = await restore(driver, `/api/tournaments/${tid}/restore`, { ...export3, exportedAt: new Date().toISOString() });
      expect(res.status, excerpt(res)).toBe(200);
      expect(await playState(driver, tid)).toEqual(state3);
      // The uploaded-file restore is audited (the stored-backup restore is not, by design).
      expect((await auditItems(driver, tid, "TOURNAMENT_RESTORED")).length).toBeGreaterThanOrEqual(1);
    });

    await test.step("the event goes on: rounds 4 and 5 with the recorded results where the pairs met", async () => {
      await refreshIds(driver, ctx);
      expect(ctx.playerIdByKey.size).toBe(21);
      for (const n of [4, 5]) {
        const s = await replayRound(driver, ctx, n, { mode: "engine" });
        test.info().annotations.push({ type: `u10-r${n}-after-restore`, description: JSON.stringify({ same: s.same, different: s.different }) });
      }
      expect((await identityOf(driver, tid)).status).toBe("COMPLETED");
      await expectStandingsMatchTrf(driver, tid, "U10 after the restores");
      expect(await publicEventTournamentIds(driver, event.publicSlug)).toEqual([tid]);
      expect(await hubSummary(driver, event.publicSlug)).toEqual({ sections: 1, players: 21 });
      const pub = await driver.rawRequest("GET", `/api/public/tournaments/${identity.publicSlug}/standings.json`);
      expect(pub.status).toBe(200);
    });

    await test.step("closing sweep", async () => {
      // The audit trail survives every restore: each accepted block is still there.
      await closingSweep(driver, ctx, { eventSlug: event.publicSlug, expectedOverrides: [...ctx.acceptedBlocks, "FORCE_COMPLETE_ROUND"] });
    });
    // No 5xx, restores included (S08-3 fixed).
    expect(t.serverErrors(), "requests answered ≥ 500").toEqual([]);
  });
});

// ─── Findings ────────────────────────────────────────────────────────────

// S08-1 (fixed, altbach-day FINDING-25): a backup restore dropped player
// data the backup never carried — e-mail, profile link, klassenstufe, PKZ /
// DWZ index, withdrawal, consents, entry fee, registrations. The backup now
// carries every column of every tournament model or says why not
// (src/lib/backup-fields.ts, pinned against Prisma's columns by
// src/lib/__tests__/backup-fields.test.ts).
const PLAYER_FIELDS = [
  "name",
  "email",
  "startingRank",
  "ratingNational",
  "klassenstufe",
  "pkz",
  "dwzIndex",
  "active",
  "withdrawnAt",
  "withdrawnReason",
  "entryFeeStatus",
  "profileConsent",
  "createdAt",
] as const;
const playerShape = (rows: Record<string, unknown>[]) =>
  rows.map((p) => Object.fromEntries(PLAYER_FIELDS.map((f) => [f, p[f] ?? null]))).sort((a, b) => Number(a.startingRank) - Number(b.startingRank));

test("S08-1 (fixed): restoring a backup keeps every player column (e-mail, grade, PKZ, withdrawal, …)", async ({ driver }) => {
  const ctx = await createAltbachTournament(driver, loadAltbach("wjpt-u10"), { fields: SORT_TO_END });
  const tid = ctx.tournamentId;
  const [first, second] = await playerRows(driver, tid);
  const put = await driver.rawRequest("PUT", `/api/tournaments/${tid}/players/${first.id}`, {
    name: first.name,
    email: first.email ?? undefined,
    klassenstufe: "4b",
    pkz: "10012345",
    dwzIndex: 17,
  });
  expect(put.status, excerpt(put)).toBe(200);
  expect((await patchPlayer(driver, tid, second.id, { active: false })).status).toBe(200);
  const before = playerShape((await playerRows(driver, tid)) as unknown as Record<string, unknown>[]);
  expect(before.every((p) => p.email)).toBe(true);
  expect(before.find((p) => p.klassenstufe === "4b")).toMatchObject({ pkz: "10012345", dwzIndex: 17 });
  const backup = (await driver.rawRequest("GET", `/api/tournaments/${tid}/export/backup`)).body;
  // The uploaded file …
  const uploaded = await driver.rawRequest("POST", `/api/tournaments/${tid}/restore`, backup);
  expect(uploaded.status, excerpt(uploaded)).toBe(200);
  expect(playerShape((await playerRows(driver, tid)) as unknown as Record<string, unknown>[]), "uploaded").toEqual(before);
  // … and a stored backup (the BEFORE_RESTORE snapshot that restore took).
  const snapshot = (await backupRows(driver, tid))[0];
  expect(snapshot.trigger).toBe("BEFORE_RESTORE");
  const stored = await driver.rawRequest("POST", `/api/tournaments/${tid}/backups/${snapshot.id}`);
  expect(stored.status, excerpt(stored)).toBe(200);
  expect(playerShape((await playerRows(driver, tid)) as unknown as Record<string, unknown>[]), "stored").toEqual(before);
});

// S08-2 (fixed, altbach-day FINDING-26): an uploaded backup of ANOTHER
// tournament replaced a started one without a word. Now the explained,
// overridable RESTORE_OTHER_TOURNAMENT naming both (name, type, players,
// rounds), "import as a new tournament" as the way out; accepted, the
// restore runs (BEFORE_RESTORE first) without restoring profile links.
test("S08-2 (fixed): restoring the backup of another tournament over a started one is asked first, naming both", async ({ driver }) => {
  test.setTimeout(300_000);
  const ctx = await createAltbachTournament(driver, loadAltbach("wjpt-u10"), { fields: SORT_TO_END });
  await replayRound(driver, ctx, 1, { mode: "engine" });
  const other = await driver.rawRequest("POST", "/api/tournaments", new TournamentBuilder().wam().withRounds(3).withName(`Other WAM ${uniqueId()}`).build());
  expect(other.status).toBe(201);
  const otherId = (other.body as { id: string }).id;
  await driver.rawRequest("POST", `/api/tournaments/${otherId}/players/bulk`, {
    players: generatePlayers(8, { groupSplit: ["A", "A", "A", "A", "B", "B", "B", "B"] }),
  });
  const backup = (await driver.rawRequest("GET", `/api/tournaments/${otherId}/export/backup`)).body as Record<string, unknown>;
  const before = await identityOf(driver, ctx.tournamentId);
  const res = await driver.rawRequest("POST", `/api/tournaments/${ctx.tournamentId}/restore`, backup);
  const { block } = expectBlocked(res, "RESTORE_OTHER_TOURNAMENT", true);
  for (const fragment of [String(before.name), "SWISS", "21", String((backup.tournament as { name: string }).name), "WAM", "8"]) {
    expect(block.reason, fragment).toContain(fragment);
  }
  expect(await identityOf(driver, ctx.tournamentId)).toEqual(before);
  const accepted = await driver.rawRequest("POST", `/api/tournaments/${ctx.tournamentId}/restore?ack=RESTORE_OTHER_TOURNAMENT`, backup);
  expect(accepted.status, excerpt(accepted)).toBe(200);
  expect(await identityOf(driver, ctx.tournamentId)).toMatchObject({ type: "WAM", publicSlug: before.publicSlug });
  await deleteTournament(driver, otherId);
});

// S08-3 (fixed, altbach-day FINDING-27): a restore (and the backup import)
// wrote every row one statement at a time inside ONE interactive Prisma
// transaction with the default 5 s timeout → 500 P2028 on a large
// tournament or a loaded server. Now one `createMany` per model (in chunks)
// under the tournament-sized limit (src/lib/tx-policy.ts). A 500-player
// Swiss after 15 rounds (the in-tournament bound; 500 + 3 750 rows) restores
// onto a fresh tournament and imports as a new one.
test("S08-3 (fixed): restoring and importing a large tournament (500 players, 15 rounds) succeeds", async ({ driver }) => {
  test.setTimeout(300_000);
  const t = await driver.rawRequest("POST", "/api/tournaments", new TournamentBuilder().swiss().withRounds(15).withName(`Big open ${uniqueId()}`).build());
  expect(t.status).toBe(201);
  const tid = (t.body as { id: string }).id;
  const base = (await driver.rawRequest("GET", `/api/tournaments/${tid}/export/backup`)).body as Record<string, unknown> & {
    tournament: Record<string, unknown>;
  };
  const n = 500;
  const players = Array.from({ length: n }, (_, i) => ({ startingRank: i + 1, name: `Big Player ${i + 1}`, ratingNational: 2400 - i, ratingInternational: 0, active: true }));
  // Round r: the field split in two halves, the second half rotated by r (no pair twice).
  const rounds = Array.from({ length: 15 }, (_, r) => ({
    roundNumber: r + 1,
    status: "COMPLETED",
    pairings: Array.from({ length: n / 2 }, (_, b) => ({
      boardNumber: b + 1,
      whitePlayerRank: b + 1,
      blackPlayerRank: n / 2 + ((b + r) % (n / 2)) + 1,
      result: (b + r) % 3 === 0 ? "DRAW" : "WHITE_WIN",
    })),
  }));
  const backup = { ...base, tournament: { ...base.tournament, status: "IN_PROGRESS", rounds: 15 }, players, rounds, stages: undefined };
  let t0 = Date.now();
  const res = await driver.rawRequest("POST", `/api/tournaments/${tid}/restore`, backup);
  test.info().annotations.push({ type: "large-restore", description: `${excerpt(res, 160)} in ${Date.now() - t0} ms` });
  expect(res.status, excerpt(res)).toBe(200);
  expect((await playerRows(driver, tid)).length).toBe(n);
  t0 = Date.now();
  const imported = await driver.rawRequest("POST", "/api/tournaments/import", backup);
  test.info().annotations.push({ type: "large-import", description: `${excerpt(imported, 160)} in ${Date.now() - t0} ms` });
  expect(imported.status, excerpt(imported)).toBe(201);
  const importedId = (imported.body as { id: string }).id;
  expect((await playerRows(driver, importedId)).length).toBe(n);
  await deleteTournament(driver, importedId);
});
