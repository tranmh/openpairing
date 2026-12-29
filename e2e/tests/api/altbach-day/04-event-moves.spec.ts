import { test, expect } from "../../../fixtures/base";
import type { RoundData, TournamentDriver } from "../../../drivers/tournament-driver";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";
import { generateTeams } from "../../../data/team-builder";
import { seededRandom } from "../../../data/result-generators";
import { expectBlock, expectBlocked, readiness, type BlockedBody, type RawResponse } from "../../../helpers/blocks";
import { attachToEvent, createEvent, type CreatedEvent } from "../../../helpers/events";
import { expectMoved, missedRounds, movePlayers, setActive } from "../../../helpers/entrants";
import { uniqueId } from "../../../helpers/unique-id";
import {
  closingSweep,
  createAltbachTournament,
  expectScores,
  expectationOf,
  getRound,
  importOrder,
  loadAltbach,
  pid,
  replayRound,
  surfaceScores,
  tracked,
  type AltbachContext,
} from "../../../helpers/altbach";
import {
  auditItems,
  backupRows,
  eventPlayerCounts,
  excerpt,
  expectStandingsMatchTrf,
  hubSummary,
  newBackups,
  pairingOf,
  patchPlayer,
  personRows,
  playerRows,
  publicEventTournamentIds,
  remapKey,
  rowsOf,
  scoreById,
  sql,
  type PlayerRow,
} from "./04-helpers";

/**
 * Altbach day, scenario 04 — one child, two tournaments of one event.
 *
 * The real story (fixtures `wjpt-u08`, `ssgt-kl1-2`, person P102 = key
 * A102): the child was entered in WJPT U08, did not show up for round 1
 * (lost by forfeit), was withdrawn there and played all seven rounds of the
 * school tournament SSGT grades 1-2 instead (round 1: the bye). On the day
 * the arbiters entered the child in both tournaments by hand; today the
 * arbiter would MOVE the child (`POST /api/tournaments/{from}/players/move`).
 *
 * Every test builds one event with U08, SSGT 1-2 (without A102 unless the
 * child is moved there) and U10 — engine mode needs `SORT_TO_END` for the
 * unrated school field (FINDING-03) — and replays the move the way an
 * arbiter can reach it: before either started (re-point), after the source
 * started (MOVE_SOURCE_STARTED: withdrawn there + copied), into a started
 * target (MOVE_DEST_STARTED with missed rounds), with an open game
 * (MOVE_OPEN_GAME), back and forth (reactivation), activate-all /
 * single reinstate (PLAYER_ACTIVE_ELSEWHERE), the refusals, and what event
 * detach / tournament deletion do to the moved-out row. After each step the
 * person counts once on the event surfaces (hub summary, `/api/events/{id}`,
 * public event JSON), both tournaments' standings and TRF agree, the audit
 * trail shows the move.
 *
 * Findings are pinned as `test.fail("S04-n: …")`; the comment above each
 * names the request sequence, the expectation and the suspected source.
 */

test.describe.configure({ retries: 0, mode: "parallel" });

const SORT_TO_END = { unratedHandling: "SORT_TO_END" };
const U08 = "wjpt-u08";
const KL12 = "ssgt-kl1-2";
const U10 = "wjpt-u10";

interface Day {
  event: CreatedEvent;
  u08: AltbachContext;
  kl12: AltbachContext;
  u10: AltbachContext;
  /** The three tournament ids. */
  all: string[];
}

/** The event with U08 (13), SSGT 1-2 without A102 (16) and U10 (21), all `SORT_TO_END`. */
async function altbachEvent(driver: TournamentDriver): Promise<Day> {
  const event = await createEvent(driver, {
    name: `Altbach moves ${uniqueId()}`,
    fields: { location: "Altbach", dateFrom: "2026-06-14", dateTo: "2026-06-14" },
  });
  const u08 = await createAltbachTournament(driver, loadAltbach(U08), { eventId: event.id, fields: SORT_TO_END });
  const kl12Fixture = loadAltbach(KL12);
  const kl12 = await createAltbachTournament(driver, kl12Fixture, {
    eventId: event.id,
    fields: SORT_TO_END,
    keys: kl12Fixture.players.filter((p) => p.key !== "A102").map((p) => p.key),
  });
  const u10 = await createAltbachTournament(driver, loadAltbach(U10), { eventId: event.id, fields: SORT_TO_END });
  return { event, u08, kl12, u10, all: [u08, kl12, u10].map((c) => c.tournamentId) };
}

/** Seeded results for every open game of round `n` (byes untouched). */
async function finishRound(driver: TournamentDriver, tid: string, n: number, seed: number): Promise<RoundData> {
  const round = (await driver.rawRequest("GET", `/api/tournaments/${tid}/rounds/${n}`)).body as RoundData;
  const open = (round.pairings ?? []).filter((p) => p.blackPlayerId !== null && p.result === "NOT_PLAYED");
  if (open.length > 0) {
    const res = await driver.rawRequest("PATCH", `/api/tournaments/${tid}/rounds/${n}`, { results: seededRandom(open, seed) });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
  }
  const after = (await driver.rawRequest("GET", `/api/tournaments/${tid}/rounds/${n}`)).body as RoundData;
  expect(after.status, `round ${n} complete`).toBe("COMPLETED");
  return after;
}

/** A forfeit loss for `playerId` in their game of round `n` (the MOVE_OPEN_GAME workaround). */
async function forfeitLoss(driver: TournamentDriver, tid: string, n: number, playerId: string): Promise<void> {
  const game = pairingOf((await driver.rawRequest("GET", `/api/tournaments/${tid}/rounds/${n}`)).body as RoundData, playerId);
  expect(game?.blackPlayerId, "an open game").toBeTruthy();
  const result = game!.whitePlayerId === playerId ? "BLACK_WIN_FORFEIT" : "WHITE_WIN_FORFEIT";
  const res = await driver.rawRequest("PATCH", `/api/tournaments/${tid}/rounds/${n}`, { results: [{ pairingId: game!.id, result }] });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
}

/**
 * Participants of the event as the moved-out rule counts them (one person =
 * same e-mail + name): per person, the active rows, or 1 when every row is
 * withdrawn. Rows without e-mail count one each.
 */
async function expectedParticipants(driver: TournamentDriver, tids: readonly string[]): Promise<number> {
  const persons = new Map<string, PlayerRow[]>();
  let anonymous = 0;
  for (const tid of tids) {
    for (const p of await playerRows(driver, tid)) {
      if (!p.email) {
        anonymous++;
        continue;
      }
      const k = `${p.email.toLowerCase()}|${p.name.toLowerCase()}`;
      persons.set(k, [...(persons.get(k) ?? []), p]);
    }
  }
  let n = anonymous;
  for (const rows of persons.values()) {
    const active = rows.filter((r) => r.active).length;
    n += active > 0 ? active : 1;
  }
  return n;
}

/** Hub summary and `/api/events/{id}` row counts for the day. */
async function expectEventCounts(driver: TournamentDriver, day: Day, people: number, label: string) {
  const hub = await hubSummary(driver, day.event.publicSlug);
  expect(hub, `${label}: event hub summary`).toEqual({ sections: day.all.length, players: people });
  expect(await expectedParticipants(driver, day.all), `${label}: one row per person by the moved-out rule`).toBe(people);
  const counts = await eventPlayerCounts(driver, day.event.id);
  for (const tid of day.all) {
    expect(counts[tid], `${label}: playerCount of ${tid} = its rows`).toBe((await playerRows(driver, tid)).length);
  }
  expect(await publicEventTournamentIds(driver, day.event.publicSlug)).toEqual([...day.all].sort());
}

/** PLAYER_MOVED audit entries of a tournament (their meta). */
async function moveAudits(driver: TournamentDriver, tid: string) {
  return (await auditItems(driver, tid, "PLAYER_MOVED")).map((a) => a.payload?.meta as {
    fromTournamentId: string;
    toTournamentId: string;
    phase: string;
    count: number;
    moves: { sourcePlayerId: string; targetPlayerId: string; mode: string }[];
  });
}

/** `meta.block` of each BLOCK_OVERRIDDEN entry of a tournament. */
async function overrides(driver: TournamentDriver, tid: string): Promise<string[]> {
  return (await auditItems(driver, tid, "BLOCK_OVERRIDDEN")).map((a) => String(a.payload?.meta?.block));
}

/** The closing sweep over the rounds that exist (the fixture's later rounds are not played in every variant). */
async function sweepPlayed(driver: TournamentDriver, ctx: AltbachContext, eventSlug: string, expectedOverrides: string[]) {
  const played = (await driver.rawRequest("GET", `/api/tournaments/${ctx.tournamentId}`)).body as { status: string };
  let n = 0;
  while ((await driver.rawRequest("GET", `/api/tournaments/${ctx.tournamentId}/rounds/${n + 1}`)).status === 200) n++;
  const sliced: AltbachContext = { ...ctx, fixture: { ...ctx.fixture, rounds: ctx.fixture.rounds.slice(0, n) } };
  test.info().annotations.push({ type: "sweep", description: `${ctx.fixture.id}: ${n} rounds, ${played.status}` });
  return closingSweep(driver, sliced, { eventSlug, expectedOverrides });
}

// ═══════════════════════════════════════════════════════════════════════════

test.describe("Altbach day 04 — the child in two tournaments of one event", () => {
  test("the real story: A102 forfeits U08 round 1, is moved to SSGT 1-2 before its round 1; both replayed as recorded", async ({
    driver: raw,
  }) => {
    test.setTimeout(1_200_000);
    const t = tracked(raw);
    const driver = t.driver;
    const day = await altbachEvent(driver);
    const { u08, kl12 } = day;
    const a102 = pid(u08, "A102");
    const u08Name = ((await driver.rawRequest("GET", `/api/tournaments/${u08.tournamentId}`)).body as { name: string }).name;
    const kl12Name = ((await driver.rawRequest("GET", `/api/tournaments/${kl12.tournamentId}`)).body as { name: string }).name;

    await test.step("morning: 50 entries, 50 children on the event hub", async () => {
      await expectEventCounts(driver, day, 50, "before");
    });

    await test.step("U08 round 1 as recorded: A102 does not show up, A096 wins by forfeit", async () => {
      await replayRound(driver, u08, 1, { mode: "forced" });
      const game = pairingOf(await getRound(driver, u08, 1), a102);
      expect(game).toMatchObject({ whitePlayerId: a102, blackPlayerId: pid(u08, "A096"), result: "BLACK_WIN_FORFEIT" });
    });

    let copy = "";
    await test.step("moving A102 to SSGT 1-2 asks first: U08 has started (MOVE_SOURCE_STARTED)", async () => {
      const asked = await movePlayers(driver, u08.tournamentId, kl12.tournamentId, [a102]);
      const body = expectBlocked(asked, "MOVE_SOURCE_STARTED", true);
      expect(body.block.consequence).toContain(u08Name);
      expect(body.block.consequence).toContain(kl12Name);
      expect(body.reactivations).toEqual([]);
      // SSGT 1-2 has not started: missed rounds make no sense there.
      const invalid = await movePlayers(driver, u08.tournamentId, kl12.tournamentId, [a102], {
        acknowledge: ["MOVE_SOURCE_STARTED"],
        missedRounds: missedRounds("BYE", 1),
      });
      expect(invalid.status, excerpt(invalid)).toBe(400);
      expect((invalid.body as { code: string }).code).toBe("MISSED_ROUNDS_INVALID");
      expect(await personRows(driver, day.all, "Player A102")).toEqual([{ tid: u08.tournamentId, id: a102, active: true }]);
    });

    await test.step("accepted: A102 stays in U08 withdrawn with the forfeit, a new entry #17 in SSGT 1-2", async () => {
      const backupsBefore = await Promise.all([backupRows(driver, u08.tournamentId), backupRows(driver, kl12.tournamentId)]);
      const moved = expectMoved(
        await movePlayers(driver, u08.tournamentId, kl12.tournamentId, [a102], { acknowledge: ["MOVE_SOURCE_STARTED"] }),
      );
      expect(moved).toMatchObject({ count: 1, phase: "source-started", moves: [{ sourcePlayerId: a102, mode: "copied" }] });
      copy = moved.moves[0].targetPlayerId;
      expect(copy).not.toBe(a102);
      expect(await personRows(driver, day.all, "Player A102")).toEqual([
        { tid: u08.tournamentId, id: a102, active: false },
        { tid: kl12.tournamentId, id: copy, active: true },
      ]);
      const source = (await playerRows(driver, u08.tournamentId)).find((p) => p.id === a102)!;
      expect(source.withdrawnAt).toBeTruthy();
      expect(source.withdrawnReason ?? "").toContain(kl12Name);
      const target = (await playerRows(driver, kl12.tournamentId)).find((p) => p.id === copy)!;
      expect(target).toMatchObject({ startingRank: 17, email: source.email, ratingNationalAtStart: null });
      // U08's round 1 is untouched.
      expect(pairingOf(await getRound(driver, u08, 1), a102)?.result).toBe("BLACK_WIN_FORFEIT");
      // "Both tournaments are backed up first."
      expect((await newBackups(driver, u08.tournamentId, backupsBefore[0])).map((b) => b.trigger)).toEqual(["PLAYER_MOVE"]);
      expect((await newBackups(driver, kl12.tournamentId, backupsBefore[1])).map((b) => b.trigger)).toEqual(["PLAYER_MOVE"]);
      // The audit trail of both tournaments names the move; the acceptance is on the source.
      for (const tid of [u08.tournamentId, kl12.tournamentId]) {
        expect(await moveAudits(driver, tid)).toEqual([
          expect.objectContaining({
            fromTournamentId: u08.tournamentId,
            toTournamentId: kl12.tournamentId,
            phase: "source-started",
            moves: [expect.objectContaining({ sourcePlayerId: a102, targetPlayerId: copy, mode: "copied" })],
          }),
        ]);
      }
      expect(await overrides(driver, u08.tournamentId)).toContain("MOVE_SOURCE_STARTED");
      remapKey(kl12, "A102", copy);
      await expectEventCounts(driver, day, 50, "after the move");
    });

    await test.step("U08 rounds 2-5 as recorded: A102 is never seated again", async () => {
      for (const n of [2, 3, 4, 5]) {
        const s = await replayRound(driver, u08, n, { mode: "forced" });
        expect(s.handMadeRows).not.toContain("A102");
      }
    });

    await test.step("SSGT 1-2 rounds 1-7 as recorded: the moved child is #17 and has the round-1 bye", async () => {
      for (const r of kl12.fixture.rounds) await replayRound(driver, kl12, r.number, { mode: "forced" });
      expect(pairingOf(await getRound(driver, kl12, 1), copy)).toMatchObject({ blackPlayerId: null, result: "BYE" });
    });

    await test.step("final scores equal SwissChess in both tournaments, on every surface", async () => {
      await expectScores(driver, u08);
      await expectScores(driver, kl12);
      for (const ctx of [u08, kl12]) {
        for (const [surface, scores] of Object.entries(await surfaceScores(driver, ctx))) {
          expect.soft(scores, `${ctx.fixture.id}: ${surface}`).toEqual(expectationOf(ctx).scores);
        }
        await expectStandingsMatchTrf(driver, ctx.tournamentId, ctx.fixture.id);
      }
      await expectEventCounts(driver, day, 50, "end of the day");
    });

    await test.step("activate all in U08 skips A102 (active in SSGT 1-2) and says so", async () => {
      const all = await driver.rawRequest("PATCH", `/api/tournaments/${u08.tournamentId}/players/bulk-active`, { active: true });
      expect(all.status, excerpt(all)).toBe(200);
      expect((all.body as { skipped: unknown[] }).skipped).toEqual([
        { id: a102, name: "Player A102", tournamentId: kl12.tournamentId, tournamentName: kl12Name },
      ]);
      expect((await playerRows(driver, u08.tournamentId)).find((p) => p.id === a102)?.active).toBe(false);
    });

    await test.step("the single reinstate explains PLAYER_ACTIVE_ELSEWHERE (not accepted)", async () => {
      const asked = await patchPlayer(driver, u08.tournamentId, a102, { active: true });
      const block = expectBlocked(asked, "PLAYER_ACTIVE_ELSEWHERE", true).block;
      expect(block.reason).toContain(kl12Name);
      expect(block.workarounds).toEqual([
        expect.objectContaining({ id: "moveBackInstead", href: `/tournaments/${kl12.tournamentId}/players` }),
      ]);
      expect((await playerRows(driver, u08.tournamentId)).find((p) => p.id === a102)?.active).toBe(false);
      await expectEventCounts(driver, day, 50, "after activate-all");
    });

    await test.step("closing sweeps: U08 and SSGT 1-2", async () => {
      await closingSweep(driver, u08, { eventSlug: day.event.publicSlug, expectedOverrides: [...u08.acceptedBlocks, "MOVE_SOURCE_STARTED"] });
      await closingSweep(driver, kl12, { eventSlug: day.event.publicSlug, expectedOverrides: kl12.acceptedBlocks });
    });
    t.expectNoServerErrors();
  });

  test("before either started: the entry is re-pointed (same row), its U08 subgroup and stage slots go; back and forth leaves one row", async ({
    driver: raw,
  }) => {
    test.setTimeout(900_000);
    const t = tracked(raw);
    const driver = t.driver;
    const day = await altbachEvent(driver);
    const { u08, kl12 } = day;
    const a102 = pid(u08, "A102");

    await test.step("A102 sits in a U08 subgroup", async () => {
      const sg = await driver.rawRequest("POST", `/api/tournaments/${u08.tournamentId}/subgroups`, { name: "Jahrgang 2019" });
      expect(sg.status, excerpt(sg)).toBe(201);
      const sid = (sg.body as { id: string }).id;
      const put = await driver.rawRequest("PUT", `/api/tournaments/${u08.tournamentId}/subgroups/${sid}/players`, { playerIds: [a102] });
      expect(put.status, excerpt(put)).toBe(200);
      expect((await playerRows(driver, u08.tournamentId)).find((p) => p.id === a102)?.subgroupId).toBe(sid);
    });

    await test.step("move without asking: re-pointed, #17 in SSGT 1-2, nothing of U08 left on the row", async () => {
      const backups = await backupRows(driver, u08.tournamentId);
      const moved = expectMoved(await movePlayers(driver, u08.tournamentId, kl12.tournamentId, [a102]));
      expect(moved).toMatchObject({ count: 1, phase: "before-start", moves: [{ sourcePlayerId: a102, targetPlayerId: a102, mode: "repointed" }] });
      expect(await personRows(driver, day.all, "Player A102")).toEqual([{ tid: kl12.tournamentId, id: a102, active: true }]);
      const row = (await playerRows(driver, kl12.tournamentId)).find((p) => p.id === a102)!;
      expect(row).toMatchObject({ startingRank: 17, group: null, subgroupId: null });
      const slots = await sql<{ n: string }>(`SELECT count(*)::text AS n FROM "StageSlot" WHERE "playerId" = $1`, [a102]);
      expect(slots[0].n).toBe("0");
      const subgroups = (await driver.rawRequest("GET", `/api/tournaments/${u08.tournamentId}/subgroups`)).body as {
        players?: { id: string }[];
      }[];
      expect(subgroups.flatMap((s) => s.players ?? []).map((p) => p.id)).not.toContain(a102);
      // No start, no block, no backup.
      expect(await newBackups(driver, u08.tournamentId, backups)).toEqual([]);
      expect(await overrides(driver, u08.tournamentId)).toEqual([]);
      expect((await moveAudits(driver, u08.tournamentId))[0]).toMatchObject({ phase: "before-start", count: 1 });
      await expectEventCounts(driver, day, 50, "re-pointed");
    });

    await test.step("the same move again: A102 is no longer in U08 (404)", async () => {
      const again = await movePlayers(driver, u08.tournamentId, kl12.tournamentId, [a102]);
      expect(again.status, excerpt(again)).toBe(404);
    });

    await test.step("back and forth before the start: still one row, starting ranks follow", async () => {
      expectMoved(await movePlayers(driver, kl12.tournamentId, u08.tournamentId, [a102]));
      // Appended after U08's highest starting rank (14: A102's old number 10 stays a gap until a re-sort).
      const back = await playerRows(driver, u08.tournamentId);
      expect(back.find((p) => p.id === a102)?.startingRank).toBe(Math.max(...back.filter((p) => p.id !== a102).map((p) => p.startingRank)) + 1);
      test.info().annotations.push({ type: "u08-ranks-after-return", description: back.map((p) => p.startingRank).sort((a, b) => a - b).join(",") });
      expectMoved(await movePlayers(driver, u08.tournamentId, kl12.tournamentId, [a102]));
      expect(await personRows(driver, day.all, "Player A102")).toEqual([{ tid: kl12.tournamentId, id: a102, active: true }]);
      expect((await playerRows(driver, kl12.tournamentId)).find((p) => p.id === a102)?.startingRank).toBe(17);
      expect(await moveAudits(driver, kl12.tournamentId)).toHaveLength(3);
    });

    await test.step("both round 1s paired by the engine: A102 only in SSGT 1-2", async () => {
      remapKey(kl12, "A102", a102);
      u08.playerIdByKey.delete("A102");
      u08.keyByPlayerId.delete(a102);
      await replayRound(driver, u08, 1, { mode: "engine" });
      const k1 = await replayRound(driver, kl12, 1, { mode: "engine" });
      expect(rowsOf(await getRound(driver, u08, 1), a102)).toEqual([]);
      expect(rowsOf(await getRound(driver, kl12, 1), a102)).toHaveLength(1);
      test.info().annotations.push({ type: "kl12-r1-engine", description: JSON.stringify(k1) });
      for (const ctx of [u08, kl12]) await expectStandingsMatchTrf(driver, ctx.tournamentId, ctx.fixture.id);
      await expectEventCounts(driver, day, 50, "round 1");
    });

    await test.step("closing sweeps", async () => {
      await sweepPlayed(driver, u08, day.event.publicSlug, u08.acceptedBlocks);
      await sweepPlayed(driver, kl12, day.event.publicSlug, kl12.acceptedBlocks);
    });
    t.expectNoServerErrors();
  });

  test("into a started tournament, MOVE_OPEN_GAME, back and forth (reactivation), activate-all and PLAYER_ACTIVE_ELSEWHERE accepted", async ({
    driver: raw,
  }) => {
    test.setTimeout(1_200_000);
    const t = tracked(raw);
    const driver = t.driver;
    const day = await altbachEvent(driver);
    const { u08, kl12, u10 } = day;
    const a102 = pid(u08, "A102");
    const kl12Name = ((await driver.rawRequest("GET", `/api/tournaments/${kl12.tournamentId}`)).body as { name: string }).name;
    const lateKeys = importOrder(u10.fixture).slice(-3).map((p) => p.key); // A124, A125, A126
    const lateResults = ["ZERO_POINT_BYE", "HALF_POINT_BYE", "BYE"] as const;

    await test.step("U08 round 1 as recorded (A102 forfeits); SSGT 1-2 round 1 by the engine (16 without A102)", async () => {
      await replayRound(driver, u08, 1, { mode: "forced" });
      await replayRound(driver, kl12, 1, { mode: "engine" });
    });

    await test.step("three U10 children belong in U08: MOVE_DEST_STARTED, missed round 1 as zero / half / full bye", async () => {
      // A missed round that is not completed: refused, nothing moved.
      const bad = await movePlayers(driver, u10.tournamentId, u08.tournamentId, [pid(u10, lateKeys[0])], {
        acknowledge: ["MOVE_DEST_STARTED"],
        missedRounds: missedRounds("BYE", 2),
      });
      expect(bad.status, excerpt(bad)).toBe(400);
      expect((bad.body as { code: string }).code).toBe("MISSED_ROUNDS_INVALID");
      for (const [i, key] of lateKeys.entries()) {
        const id = pid(u10, key);
        const body = { missedRounds: missedRounds(lateResults[i], 1) };
        const asked = expectBlocked(await movePlayers(driver, u10.tournamentId, u08.tournamentId, [id], body), "MOVE_DEST_STARTED", true);
        expect(asked.reactivations).toEqual([]);
        const moved = expectMoved(
          await movePlayers(driver, u10.tournamentId, u08.tournamentId, [id], { ...body, acknowledge: ["MOVE_DEST_STARTED"] }),
        );
        expect(moved).toMatchObject({
          phase: "target-started",
          moves: [{ sourcePlayerId: id, targetPlayerId: id, mode: "repointed", missedRounds: [{ roundNumber: 1, before: null, after: lateResults[i] }] }],
        });
        const row = (await playerRows(driver, u08.tournamentId)).find((p) => p.id === id)!;
        expect(row.ratingNationalAtStart, "rating snapshot taken now").toBe(row.ratingNational);
        expect(pairingOf(await getRound(driver, u08, 1), id)).toMatchObject({ blackPlayerId: null, result: lateResults[i] });
        remapKey(u08, key, id);
        u10.playerIdByKey.delete(key);
        u10.keyByPlayerId.delete(id);
      }
      const scores = await scoreById(driver, u08.tournamentId);
      expect(lateKeys.map((k) => scores.get(pid(u08, k)))).toEqual([0, 0.5, 1]);
      expect((await getRound(driver, u08, 1)).status).toBe("COMPLETED");
      expect(await playerRows(driver, u10.tournamentId)).toHaveLength(18);
      // The accepted MOVE_DEST_STARTED is audited on the source (U10).
      expect(await overrides(driver, u10.tournamentId)).toEqual(["MOVE_DEST_STARTED", "MOVE_DEST_STARTED", "MOVE_DEST_STARTED"]);
      await expectStandingsMatchTrf(driver, u08.tournamentId, "U08 after the late entrants");
      await expectEventCounts(driver, day, 50, "late entrants");
    });

    await test.step("U08 round 2 by the engine pairs the three newcomers and A102; A102's game stays open", async () => {
      await replayRound(driver, u08, 2, { mode: "engine", results: false });
      const r2 = await getRound(driver, u08, 2);
      for (const key of [...lateKeys, "A102"]) expect(rowsOf(r2, pid(u08, key)), key).toHaveLength(1);
    });

    let copy = "";
    await test.step("moving A102 now: MOVE_OPEN_GAME, never overridable, nothing changes", async () => {
      const body = { missedRounds: missedRounds("ZERO_POINT_BYE", 1) };
      const plain = await movePlayers(driver, u08.tournamentId, kl12.tournamentId, [a102], body);
      test.info().annotations.push({ type: "move-open-game-without-ack", description: excerpt(plain, 200) });
      for (const acknowledge of [["MOVE_SOURCE_STARTED"], ["MOVE_SOURCE_STARTED", "MOVE_OPEN_GAME"]]) {
        const res = await movePlayers(driver, u08.tournamentId, kl12.tournamentId, [a102], { ...body, acknowledge });
        const block = expectBlocked(res, "MOVE_OPEN_GAME", false).block;
        expect(block.reason).toContain("Player A102");
        expect(block.workarounds.map((w) => w.id)).toContain("openPairings");
      }
      expect(await personRows(driver, day.all, "Player A102")).toEqual([{ tid: u08.tournamentId, id: a102, active: true }]);
      expect(await playerRows(driver, kl12.tournamentId)).toHaveLength(16);
    });

    await test.step("workaround: A102 loses the round-2 game by forfeit, then the move goes through (both started)", async () => {
      await forfeitLoss(driver, u08.tournamentId, 2, a102);
      const moved = expectMoved(
        await movePlayers(driver, u08.tournamentId, kl12.tournamentId, [a102], {
          acknowledge: ["MOVE_SOURCE_STARTED"],
          missedRounds: missedRounds("ZERO_POINT_BYE", 1),
        }),
      );
      expect(moved).toMatchObject({ phase: "both-started", moves: [{ sourcePlayerId: a102, mode: "copied" }] });
      copy = moved.moves[0].targetPlayerId;
      expect(pairingOf(await getRound(driver, kl12, 1), copy)).toMatchObject({ blackPlayerId: null, result: "ZERO_POINT_BYE" });
      remapKey(kl12, "A102", copy);
      await finishRound(driver, u08.tournamentId, 2, 802);
      await replayRound(driver, kl12, 2, { mode: "engine" });
      expect(rowsOf(await getRound(driver, kl12, 2), copy)).toHaveLength(1);
      expect(rowsOf(await getRound(driver, u08, 2), a102)).toHaveLength(1); // the forfeit stays in U08
      await expectEventCounts(driver, day, 50, "A102 in SSGT 1-2");
    });

    await test.step("back to U08: the 409 names the return, U08's earlier row comes back with its games (no third row)", async () => {
      const body = { missedRounds: missedRounds("ZERO_POINT_BYE", 1, 2) };
      const asked = expectBlocked(await movePlayers(driver, kl12.tournamentId, u08.tournamentId, [copy], body), "MOVE_SOURCE_STARTED", true);
      expect(asked.reactivations).toEqual([{ sourcePlayerId: copy, targetPlayerId: a102, name: "Player A102" }]);
      expect(asked.block.consequence).toContain("Player A102");
      const back = expectMoved(
        await movePlayers(driver, kl12.tournamentId, u08.tournamentId, [copy], { ...body, acknowledge: ["MOVE_SOURCE_STARTED"] }),
      );
      expect(back).toMatchObject({ phase: "both-started", moves: [{ sourcePlayerId: copy, targetPlayerId: a102, mode: "reactivated", missedRounds: [] }] });
      expect(await personRows(driver, day.all, "Player A102")).toEqual([
        { tid: u08.tournamentId, id: a102, active: true },
        { tid: kl12.tournamentId, id: copy, active: false },
      ]);
      for (const n of [1, 2]) expect(rowsOf(await getRound(driver, u08, n), a102), `U08 R${n}`).toHaveLength(1);
      await replayRound(driver, u08, 3, { mode: "engine" });
      await replayRound(driver, kl12, 3, { mode: "engine" });
      expect(rowsOf(await getRound(driver, u08, 3), a102)).toHaveLength(1);
      expect(rowsOf(await getRound(driver, kl12, 3), copy)).toEqual([]);
      await expectEventCounts(driver, day, 50, "back in U08");
    });

    await test.step("and to SSGT 1-2 a third time: its row is reactivated, round 3 gets the missed-round bye", async () => {
      const body = { missedRounds: missedRounds("ZERO_POINT_BYE", 1, 2, 3) };
      const asked = expectBlocked(await movePlayers(driver, u08.tournamentId, kl12.tournamentId, [a102], body), "MOVE_SOURCE_STARTED", true);
      expect(asked.reactivations).toEqual([{ sourcePlayerId: a102, targetPlayerId: copy, name: "Player A102" }]);
      const third = expectMoved(
        await movePlayers(driver, u08.tournamentId, kl12.tournamentId, [a102], { ...body, acknowledge: ["MOVE_SOURCE_STARTED"] }),
      );
      expect(third.moves).toEqual([
        { sourcePlayerId: a102, targetPlayerId: copy, mode: "reactivated", missedRounds: [{ roundNumber: 3, before: null, after: "ZERO_POINT_BYE" }] },
      ]);
      expect(await personRows(driver, day.all, "Player A102")).toEqual([
        { tid: u08.tournamentId, id: a102, active: false },
        { tid: kl12.tournamentId, id: copy, active: true },
      ]);
      expect(rowsOf(await getRound(driver, kl12, 1), copy)).toEqual([expect.objectContaining({ result: "ZERO_POINT_BYE" })]);
      expect(rowsOf(await getRound(driver, kl12, 3), copy)).toEqual([expect.objectContaining({ result: "ZERO_POINT_BYE" })]);
      const email = (await playerRows(driver, kl12.tournamentId)).find((p) => p.id === copy)!.email!;
      const rows = await sql<{ n: string }>(
        `SELECT count(*)::text AS n FROM "Player" WHERE lower(email) = lower($1) AND "tournamentId" = ANY($2)`,
        [email, day.all],
      );
      expect(rows[0].n, "two rows of the person in the event").toBe("2");
      await expectEventCounts(driver, day, 50, "third move");
      for (const ctx of [u08, kl12]) await expectStandingsMatchTrf(driver, ctx.tournamentId, ctx.fixture.id);
    });

    await test.step("activate all in U08 skips A102; the single reinstate asks PLAYER_ACTIVE_ELSEWHERE", async () => {
      const all = await driver.rawRequest("PATCH", `/api/tournaments/${u08.tournamentId}/players/bulk-active`, { active: true });
      expect(all.status, excerpt(all)).toBe(200);
      expect((all.body as { skipped: { id: string; tournamentId: string }[] }).skipped).toEqual([
        { id: a102, name: "Player A102", tournamentId: kl12.tournamentId, tournamentName: kl12Name },
      ]);
      expectBlock(await patchPlayer(driver, u08.tournamentId, a102, { active: true }), "PLAYER_ACTIVE_ELSEWHERE", true);
    });

    await test.step("accepted: active in both tournaments; the hub now counts the child twice; withdrawn again → once", async () => {
      const backups = await backupRows(driver, u08.tournamentId);
      const ok = await patchPlayer(driver, u08.tournamentId, a102, { active: true, acknowledge: ["PLAYER_ACTIVE_ELSEWHERE"] });
      expect(ok.status, excerpt(ok)).toBe(200);
      expect((await newBackups(driver, u08.tournamentId, backups)).map((b) => b.trigger)).toEqual(["BLOCK_OVERRIDE"]);
      expect(await overrides(driver, u08.tournamentId)).toContain("PLAYER_ACTIVE_ELSEWHERE");
      expect((await personRows(driver, day.all, "Player A102")).map((r) => r.active)).toEqual([true, true]);
      // Two active rows are a deliberate double entry: both count.
      await expectEventCounts(driver, day, 51, "double entry accepted");
      const [r08, r12] = await Promise.all([readiness(driver, u08.tournamentId), readiness(driver, kl12.tournamentId)]);
      test.info().annotations.push({
        type: "double-entry-readiness",
        description: JSON.stringify({ u08: r08.blocks.map((b) => b.block.code), kl12: r12.blocks.map((b) => b.block.code) }),
      });
      await setActive(driver, u08.tournamentId, "players", a102, false);
      await expectEventCounts(driver, day, 50, "withdrawn again");
    });

    await test.step("U08 round 4 without A102, SSGT 1-2 round 4 with them; standings / TRF / audit consistent", async () => {
      await replayRound(driver, u08, 4, { mode: "engine" });
      await replayRound(driver, kl12, 4, { mode: "engine" });
      expect(rowsOf(await getRound(driver, u08, 4), a102)).toEqual([]);
      expect(rowsOf(await getRound(driver, kl12, 4), copy)).toHaveLength(1);
      for (const tid of day.all) await expectStandingsMatchTrf(driver, tid, tid);
      // Each move is in both audit trails: U08 = 3 incoming + 3 of A102; SSGT 1-2 = 3; U10 = 3.
      expect(await moveAudits(driver, u08.tournamentId)).toHaveLength(6);
      expect(await moveAudits(driver, kl12.tournamentId)).toHaveLength(3);
      expect(await moveAudits(driver, u10.tournamentId)).toHaveLength(3);
      const orphans = await sql<{ n: string }>(
        `SELECT count(*)::text AS n FROM "Registration" WHERE "tournamentId" = ANY($1) AND "playerId" IS NULL`,
        [day.all],
      );
      expect(orphans[0].n).toBe("0");
    });

    await test.step("closing sweeps", async () => {
      await sweepPlayed(driver, u08, day.event.publicSlug, [...u08.acceptedBlocks, "MOVE_SOURCE_STARTED", "PLAYER_ACTIVE_ELSEWHERE"]);
      await sweepPlayed(driver, kl12, day.event.publicSlug, [...kl12.acceptedBlocks, "MOVE_SOURCE_STARTED"]);
    });
    t.expectNoServerErrors();
  });

  test("what else the arbiter tries: several at once, refusals by event / owner / test copy, other types, withdrawn / late / bye players, deleting the moved-out row", async ({
    driver: raw,
    arbiterFactory,
  }) => {
    test.setTimeout(1_200_000);
    const t = tracked(raw);
    const driver = t.driver;
    const day = await altbachEvent(driver);
    const { u08, kl12 } = day;
    const u08Id = u08.tournamentId;
    const kl12Id = kl12.tournamentId;
    const ack = { acknowledge: ["MOVE_SOURCE_STARTED"] };
    const small = (b: TournamentBuilder, eventId?: string) => ({ ...b.withName(`Altbach side ${uniqueId()}`).build(), ...(eventId ? { eventId } : {}) });
    const create = async (body: Record<string, unknown>, players: Record<string, unknown>[]) => {
      const res = await driver.rawRequest("POST", "/api/tournaments", body);
      expect(res.status, excerpt(res)).toBe(201);
      const id = (res.body as { id: string }).id;
      if (players.length > 0) {
        const bulk = await driver.rawRequest("POST", `/api/tournaments/${id}/players/bulk`, { players });
        expect(bulk.status, excerpt(bulk)).toBe(201);
      }
      return id;
    };
    const unchanged = async (label: string, u08Rows: number, kl12Rows: number) => {
      expect((await playerRows(driver, u08Id)).length, `${label}: U08 rows`).toBe(u08Rows);
      expect((await playerRows(driver, kl12Id)).length, `${label}: SSGT 1-2 rows`).toBe(kl12Rows);
    };

    // Side tournaments: another event, no event, another arbiter's, WAM / Swiss team in the event.
    const otherEvent = await createEvent(driver, { name: `Other event ${uniqueId()}` });
    const otherId = await create(small(new TournamentBuilder().swiss().withRounds(3), otherEvent.id), generatePlayers(4));
    const looseId = await create(small(new TournamentBuilder().swiss().withRounds(3)), generatePlayers(4));
    const foreign = await arbiterFactory();
    const foreignEvent = await createEvent(foreign.driver, { name: `Foreign ${uniqueId()}` });
    const foreignRes = await foreign.driver.rawRequest("POST", "/api/tournaments", small(new TournamentBuilder().swiss().withRounds(3), foreignEvent.id));
    expect(foreignRes.status).toBe(201);
    const foreignId = (foreignRes.body as { id: string }).id;
    const wamId = await create(
      small(new TournamentBuilder().wam().withRounds(3), day.event.id),
      generatePlayers(8, { groupSplit: ["A", "A", "A", "A", "B", "B", "B", "B"] }),
    );
    const teamId = await create(small(new TournamentBuilder().swissTeam(2).withRounds(3), day.event.id), generatePlayers(8));
    const teamPlayers = (await playerRows(driver, teamId)).sort((a, b) => a.startingRank - b.startingRank);
    for (const team of generateTeams(4, 2, teamPlayers as never)) {
      const created = await driver.rawRequest("POST", `/api/tournaments/${teamId}/teams`, { name: team.name, shortName: team.shortName });
      expect(created.status, excerpt(created)).toBe(201);
      const put = await driver.rawRequest("PUT", `/api/tournaments/${teamId}/teams/${(created.body as { id: string }).id}/members`, {
        members: team.memberAssignments,
      });
      expect(put.status, excerpt(put)).toBeLessThan(300);
    }
    const sideIds = [wamId, teamId];
    const eventTids = () => [...day.all, ...sideIds];

    let byePlayer = "";
    let openPlayer = "";
    await test.step("U08 rounds 1 (as recorded) and 2 (engine, not entered yet)", async () => {
      await replayRound(driver, u08, 1, { mode: "forced" });
      await replayRound(driver, u08, 2, { mode: "engine", results: false });
      const r2 = await getRound(driver, u08, 2);
      byePlayer = r2.pairings!.find((p) => p.blackPlayerId === null)!.whitePlayerId;
      openPlayer = r2.pairings!.find((p) => p.blackPlayerId !== null && p.result === "NOT_PLAYED")!.whitePlayerId;
    });

    await test.step("several at once with one who is not in U08: 404, nobody moved", async () => {
      const stranger = pid(kl12, "A142");
      const res = await movePlayers(driver, u08Id, kl12Id, [byePlayer, stranger], ack);
      expect(res.status, excerpt(res)).toBe(404);
      await unchanged("stranger", 13, 16);
    });

    await test.step("several at once with one open game: MOVE_OPEN_GAME names only that player, nobody moved", async () => {
      const res = await movePlayers(driver, u08Id, kl12Id, [byePlayer, openPlayer], ack);
      const block = expectBlocked(res, "MOVE_OPEN_GAME", false).block;
      const names = new Map((await playerRows(driver, u08Id)).map((p) => [p.id, p.name]));
      expect(block.reason).toContain(names.get(openPlayer)!);
      expect(block.reason).not.toContain(names.get(byePlayer)!);
      await unchanged("open game", 13, 16);
    });

    await test.step("the child with the round-2 bye moves alone; the bye stays with the withdrawn U08 row", async () => {
      const moved = expectMoved(await movePlayers(driver, u08Id, kl12Id, [byePlayer], ack));
      expect(moved.moves[0].mode).toBe("copied");
      const bye = pairingOf(await getRound(driver, u08, 2), byePlayer);
      test.info().annotations.push({ type: "moved-with-bye", description: JSON.stringify({ result: bye?.result, round: 2 }) });
      expect(bye, "the bye row is kept (U08's round 2 is not re-paired)").toBeDefined();
      await finishRound(driver, u08Id, 2, 902);
      await unchanged("bye moved", 13, 17);
    });

    await test.step("two at once: one PLAYER_MOVED entry, consecutive starting ranks in U08's order", async () => {
      const rows = (await playerRows(driver, u08Id)).filter((p) => p.active).sort((a, b) => a.startingRank - b.startingRank);
      const pair = [rows[3].id, rows[1].id];
      const moved = expectMoved(await movePlayers(driver, u08Id, kl12Id, pair, ack));
      expect(moved.count).toBe(2);
      expect(moved.moves.map((m) => m.sourcePlayerId)).toEqual([rows[1].id, rows[3].id]);
      const kRows = await playerRows(driver, kl12Id);
      expect(moved.moves.map((m) => kRows.find((p) => p.id === m.targetPlayerId)?.startingRank)).toEqual([18, 19]);
      const audits = await moveAudits(driver, kl12Id);
      expect(audits.at(-1)).toMatchObject({ count: 2, phase: "source-started" });
      await unchanged("two at once", 13, 19);
    });

    const someone = async () => (await playerRows(driver, u08Id)).filter((p) => p.active).sort((a, b) => a.startingRank - b.startingRank)[0];
    await test.step("refusals: another event, no event, another arbiter's tournament, a test copy, itself, nobody, a tournament that does not exist", async () => {
      const p = await someone();
      const copy = await driver.rawRequest("POST", `/api/tournaments/${u08Id}/copy`, { test: true, withRounds: true });
      expect(copy.status, excerpt(copy)).toBe(201);
      const copyId = (copy.body as { id: string }).id;
      const cases: [string, RawResponse, number][] = [
        ["another event", await movePlayers(driver, u08Id, otherId, [p.id], ack), 409],
        ["no event", await movePlayers(driver, u08Id, looseId, [p.id], ack), 409],
        ["test copy", await movePlayers(driver, u08Id, copyId, [p.id], ack), 409],
        ["from the test copy", await movePlayers(driver, copyId, kl12Id, [(await playerRows(driver, copyId))[0].id], ack), 409],
        ["itself", await movePlayers(driver, u08Id, u08Id, [p.id], ack), 400],
        ["nobody", await movePlayers(driver, u08Id, kl12Id, [], ack), 400],
      ];
      const foreignMove = await movePlayers(driver, u08Id, foreignId, [p.id], ack);
      const missing = await movePlayers(driver, u08Id, "does-not-exist", [p.id], ack);
      for (const [label, res, status] of cases) {
        expect(res.status, `${label}: ${excerpt(res)}`).toBe(status);
        expect(typeof (res.body as { error?: string }).error, `${label}: says why`).toBe("string");
      }
      expect([403, 404], `another arbiter's: ${excerpt(foreignMove)}`).toContain(foreignMove.status);
      expect(missing.status, excerpt(missing)).toBe(404);
      test.info().annotations.push({
        type: "move-refusals",
        description: JSON.stringify(Object.fromEntries([...cases, ["foreign", foreignMove], ["missing", missing]].map(([l, r]) => [l, excerpt(r as RawResponse, 160)]))),
      });
      await unchanged("refusals", 13, 19);
      expect((await playerRows(driver, otherId)).length + (await playerRows(driver, looseId)).length).toBe(8);
    });

    await test.step("into the WAM of the event: a copy without a group — what the WAM's round 1 makes of it", async () => {
      const p = await someone();
      const moved = expectMoved(await movePlayers(driver, u08Id, wamId, [p.id], ack));
      const row = (await playerRows(driver, wamId)).find((x) => x.id === moved.moves[0].targetPlayerId)!;
      expect(row.group ?? null).toBeNull();
      const ready = await readiness(driver, wamId);
      const gen = await driver.rawRequest("POST", `/api/tournaments/${wamId}/rounds?ack=PARTICIPANTS_NOT_SORTED`);
      test.info().annotations.push({
        type: "wam-groupless-copy",
        description: JSON.stringify({ ready: ready.ready, blocks: ready.blocks.map((b) => b.block.code), generation: excerpt(gen, 300) }),
      });
      expect(gen.status, excerpt(gen)).toBeLessThan(500);
      if (gen.status === 201) {
        const r1 = await driver.rawRequest("GET", `/api/tournaments/${wamId}/rounds/1`);
        const paired = rowsOf(r1.body as RoundData, row.id);
        test.info().annotations.push({ type: "wam-groupless-paired", description: String(paired.length) });
      }
    });

    await test.step("into the Swiss team tournament: a copy on no team", async () => {
      const p = await someone();
      const moved = expectMoved(await movePlayers(driver, u08Id, teamId, [p.id], ack));
      const teams = (await driver.rawRequest("GET", `/api/tournaments/${teamId}/teams`)).body as { members: { playerId: string }[] }[];
      expect(teams.flatMap((x) => x.members.map((m) => m.playerId))).not.toContain(moved.moves[0].targetPlayerId);
      const ready = await readiness(driver, teamId);
      test.info().annotations.push({ type: "team-copy-readiness", description: JSON.stringify(ready.blocks.map((b) => b.block.code)) });
    });

    await test.step("a withdrawn child moved after the start: the copy is active in SSGT 1-2", async () => {
      const p = await someone();
      await setActive(driver, u08Id, "players", p.id, false);
      const moved = expectMoved(await movePlayers(driver, u08Id, kl12Id, [p.id], ack));
      const copyRow = (await playerRows(driver, kl12Id)).find((x) => x.id === moved.moves[0].targetPlayerId)!;
      test.info().annotations.push({ type: "withdrawn-moved", description: JSON.stringify({ copyActive: copyRow.active }) });
      expect(copyRow.active).toBe(true);
    });

    await test.step("a late entrant of U08 moved on: its missed-round byes stay in U08", async () => {
      const added = await driver.rawRequest("POST", `/api/tournaments/${u08Id}/players`, {
        name: `Late Altbach ${uniqueId()}`,
        ratingNational: 0,
        ratingInternational: 0,
        email: `late-${uniqueId()}@altbach.e2e-test.local`,
        missedRounds: missedRounds("HALF_POINT_BYE", 1, 2),
      });
      expect(added.status, excerpt(added)).toBe(201);
      const late = (added.body as { id: string }).id;
      remapKey(u08, "LATE", late); // the TRF of the closing sweep counts every row
      const moved = expectMoved(await movePlayers(driver, u08Id, kl12Id, [late], ack));
      expect(moved.moves[0].mode).toBe("copied");
      for (const n of [1, 2]) expect(pairingOf(await getRound(driver, u08, n), late)?.result).toBe("HALF_POINT_BYE");
      // The rows stay and so do their points: two half-point byes before the move (S04-4, fixed).
      expect((await scoreById(driver, u08Id)).get(late)).toBe(1);
    });

    await test.step("deleting the moved-out U08 row: DELETE_PLAYER_WITH_GAMES; deleting the copy (SSGT 1-2 not started) is fine", async () => {
      const del = await driver.rawRequest("DELETE", `/api/tournaments/${u08Id}/players/${byePlayer}`);
      const block = expectBlocked(del, "DELETE_PLAYER_WITH_GAMES", false).block;
      expect(block.workarounds.map((w) => w.id)).toContain("withdrawPlayer");
      expect((await playerRows(driver, u08Id)).some((p) => p.id === byePlayer)).toBe(true);
      const link = (await moveAudits(driver, u08Id)).flatMap((m) => m.moves).find((m) => m.sourcePlayerId === byePlayer)!;
      const delCopy = await driver.rawRequest("DELETE", `/api/tournaments/${kl12Id}/players/${link.targetPlayerId}`);
      expect(delCopy.status, excerpt(delCopy)).toBe(200);
      // The person is now only the withdrawn U08 row: reinstating asks nothing.
      const back = await patchPlayer(driver, u08Id, byePlayer, { active: true });
      expect(back.status, excerpt(back)).toBe(200);
    });

    await test.step("event surfaces: every person once; standings and TRF agree", async () => {
      const expected = await expectedParticipants(driver, eventTids());
      const hub = await hubSummary(driver, day.event.publicSlug);
      expect(hub).toEqual({ sections: 5, players: expected });
      // The withdrawn U08 rows (moved, among them A096 with the round-1 forfeit
      // win) keep their points in the standings, as in the TRF (S04-4, fixed).
      for (const tid of [u08Id, kl12Id]) await expectStandingsMatchTrf(driver, tid, tid);
      const orphans = await sql<{ n: string }>(`SELECT count(*)::text AS n FROM "Registration" WHERE "tournamentId" = ANY($1) AND "playerId" IS NULL`, [eventTids()]);
      expect(orphans[0].n).toBe("0");
    });

    await test.step("closing sweep of U08", async () => {
      await sweepPlayed(driver, u08, day.event.publicSlug, [...u08.acceptedBlocks, "MOVE_SOURCE_STARTED"]);
    });
    t.expectNoServerErrors();
  });

  test("detaching the target from the event, then deleting it: the U08 row of the moved child", async ({ driver: raw }) => {
    test.setTimeout(900_000);
    const t = tracked(raw);
    const driver = t.driver;
    const day = await altbachEvent(driver);
    const { u08, kl12, u10 } = day;
    const a102 = pid(u08, "A102");
    let copy = "";

    await test.step("U08 round 1 as recorded, A102 moved to SSGT 1-2", async () => {
      await replayRound(driver, u08, 1, { mode: "forced" });
      const moved = expectMoved(
        await movePlayers(driver, u08.tournamentId, kl12.tournamentId, [a102], { acknowledge: ["MOVE_SOURCE_STARTED"] }),
      );
      copy = moved.moves[0].targetPlayerId;
      await expectEventCounts(driver, day, 50, "moved");
    });

    await test.step("SSGT 1-2 detached from the event: hub counts U08 + U10 (A102's U08 row counts again)", async () => {
      await attachToEvent(driver, kl12.tournamentId, null);
      const rest = { ...day, all: [u08.tournamentId, u10.tournamentId] };
      await expectEventCounts(driver, rest, 34, "detached");
      // Moving back is no longer possible: not in the same event.
      const back = await movePlayers(driver, kl12.tournamentId, u08.tournamentId, [copy], { acknowledge: ["MOVE_SOURCE_STARTED"] });
      expect(back.status, excerpt(back)).toBe(409);
      // Reinstating in U08 does not ask any more (SSGT 1-2 is outside the event).
      const reinstate = await patchPlayer(driver, u08.tournamentId, a102, { active: true });
      test.info().annotations.push({ type: "reinstate-after-detach", description: excerpt(reinstate, 200) });
      expect(reinstate.status, excerpt(reinstate)).toBe(200);
      await setActive(driver, u08.tournamentId, "players", a102, false);
    });

    await test.step("attached again: everything as before the detach", async () => {
      await attachToEvent(driver, kl12.tournamentId, day.event.id);
      await expectEventCounts(driver, day, 50, "re-attached");
      expectBlock(await patchPlayer(driver, u08.tournamentId, a102, { active: true }), "PLAYER_ACTIVE_ELSEWHERE", true);
    });

    await test.step("SSGT 1-2 deleted: U08 keeps A102 withdrawn with the forfeit; no rows or registrations of it remain", async () => {
      const slug = ((await driver.rawRequest("GET", `/api/tournaments/${kl12.tournamentId}`)).body as { publicSlug: string }).publicSlug;
      const del = await driver.rawRequest("DELETE", `/api/tournaments/${kl12.tournamentId}?confirmSlug=${encodeURIComponent(slug)}`);
      expect(del.status, excerpt(del)).toBe(200);
      const left = await sql<{ n: string }>(
        `SELECT (SELECT count(*) FROM "Player" WHERE "tournamentId" = $1) + (SELECT count(*) FROM "Registration" WHERE "tournamentId" = $1) AS n`,
        [kl12.tournamentId],
      );
      expect(Number(left[0].n)).toBe(0);
      const row = (await playerRows(driver, u08.tournamentId)).find((p) => p.id === a102)!;
      expect(row.active).toBe(false);
      expect(pairingOf(await getRound(driver, u08, 1), a102)?.result).toBe("BLACK_WIN_FORFEIT");
      const rest = { ...day, all: [u08.tournamentId, u10.tournamentId] };
      await expectEventCounts(driver, rest, 34, "target deleted");
      // The move link in U08's audit trail points at a deleted row; nothing trips over it.
      expect((await moveAudits(driver, u08.tournamentId))[0].moves[0].targetPlayerId).toBe(copy);
      const reinstate = await patchPlayer(driver, u08.tournamentId, a102, { active: true });
      expect(reinstate.status, excerpt(reinstate)).toBe(200);
      await expectEventCounts(driver, rest, 34, "reinstated in U08");
      await expectStandingsMatchTrf(driver, u08.tournamentId, "U08");
    });

    await test.step("closing sweep of U08", async () => {
      await sweepPlayed(driver, u08, day.event.publicSlug, [...u08.acceptedBlocks, "MOVE_SOURCE_STARTED"]);
    });
    t.expectNoServerErrors();
  });
});

// ─── Findings ────────────────────────────────────────────────────────────

/** Two small Swiss tournaments of one event (generated players with e-mails); the first has played round 1. */
async function smallPair(driver: TournamentDriver, opts: { completeB?: boolean } = {}) {
  const event = await createEvent(driver, { name: `Move finding ${uniqueId()}` });
  const make = async (prefix: string, rounds: number) => {
    const res = await driver.rawRequest("POST", "/api/tournaments", {
      ...new TournamentBuilder().swiss().withRounds(rounds).withName(`${prefix} ${uniqueId()}`).build(),
      eventId: event.id,
    });
    expect(res.status, excerpt(res)).toBe(201);
    const id = (res.body as { id: string }).id;
    const players = generatePlayers(6).map((p, i) => ({ ...p, name: `${prefix} Player ${i + 1}`, email: `${prefix.toLowerCase()}${i + 1}-${uniqueId()}@e2e-test.local` }));
    expect((await driver.rawRequest("POST", `/api/tournaments/${id}/players/bulk`, { players })).status).toBe(201);
    return id;
  };
  const a = await make("FA", 4);
  const b = await make("FB", 2);
  const play = async (tid: string) => {
    const res = await driver.rawRequest("POST", `/api/tournaments/${tid}/rounds`);
    expect(res.status, excerpt(res)).toBe(201);
    await finishRound(driver, tid, (res.body as RoundData).roundNumber, 7);
  };
  await play(a);
  if (opts.completeB) {
    await play(b);
    await play(b);
  }
  return { event, a, b };
}

// S04-1 (fixed, FINDING-20): repeating an accepted move (a double click on
// "Move", a retry after a timeout, two arbiters) must not enter the person a
// second time in the target. POST /api/tournaments/{A}/players/move
// {destinationTournamentId: B, playerIds: [p], acknowledge:
// ["MOVE_SOURCE_STARTED"]} twice: the first 200 "copied", the second 409
// MOVE_ALREADY_IN_TARGET (class ii; the person plays in B already — found
// through the move link, under the move's player lock), B holds one row.
test("S04-1 (fixed): repeating an accepted move after the start is refused, the person stays once in the target", async ({ driver }) => {
  const { a, b } = await smallPair(driver);
  const p = (await playerRows(driver, a)).find((x) => x.name === "FA Player 1")!;
  const body = { acknowledge: ["MOVE_SOURCE_STARTED"] };
  expectMoved(await movePlayers(driver, a, b, [p.id], body));
  const again = await movePlayers(driver, a, b, [p.id], body);
  test.info().annotations.push({ type: "repeat-move", description: excerpt(again, 300) });
  const rows = await personRows(driver, [a, b], "FA Player 1");
  test.info().annotations.push({ type: "repeat-move-rows", description: JSON.stringify(rows) });
  expect(rows.filter((r) => r.tid === b)).toHaveLength(1);
  const block = expectBlocked(again, "MOVE_ALREADY_IN_TARGET", false).block;
  expect(block.workarounds.map((w) => w.id)).toContain("openPlayers");
});

// S04-2 (fixed, FINDING-21): a player cannot be moved into a COMPLETED
// tournament. POST /api/tournaments/{A}/players/move {destinationTournamentId:
// B (status COMPLETED, 2 of 2 rounds played), playerIds: [p],
// acknowledge: ["MOVE_SOURCE_STARTED"], missedRounds: BYE in rounds 1, 2} →
// 409 MOVE_DEST_COMPLETED (class ii: a new participant would change B's final
// standings, prize list and rating report after the fact); the way out is to
// reopen B first (its overview). B's standings are unchanged.
test("S04-2 (fixed): a move into a completed tournament is refused (MOVE_DEST_COMPLETED), its standings unchanged", async ({ driver }) => {
  const { a, b } = await smallPair(driver, { completeB: true });
  expect(((await driver.rawRequest("GET", `/api/tournaments/${b}`)).body as { status: string }).status).toBe("COMPLETED");
  const p = (await playerRows(driver, a)).find((x) => x.name === "FA Player 2")!;
  const before = await scoreById(driver, b);
  const res = await movePlayers(driver, a, b, [p.id], { acknowledge: ["MOVE_SOURCE_STARTED"], missedRounds: missedRounds("BYE", 1, 2) });
  const scores = await scoreById(driver, b);
  test.info().annotations.push({
    type: "move-into-completed",
    description: JSON.stringify({ status: res.status, scores: [...scores.values()], tournament: ((await driver.rawRequest("GET", `/api/tournaments/${b}`)).body as { status: string }).status }),
  });
  expect(res.status, excerpt(res)).toBe(409);
  expect((res.body as BlockedBody).block?.reason ?? "").not.toBe("");
  const block = expectBlocked(res, "MOVE_DEST_COMPLETED", false).block;
  expect(block.workarounds.map((w) => w.id)).toContain("reopenTournament");
  // F-B8: the way out links to the TARGET's overview (the block is answered
  // on the source's route), where "Reopen" exists for a Swiss tournament.
  expect(block.workarounds.find((w) => w.id === "reopenTournament")?.href).toBe(`/tournaments/${b}`);
  expect(scores).toEqual(before);
  expect((await playerRows(driver, a)).find((x) => x.id === p.id)?.active, "the source row untouched").toBe(true);
});

// F-B8: a finished knockout of the event as the move target. Its overview has
// no "Reopen" (the bracket decides the end; TournamentStatusControl is hidden
// for KNOCKOUT and KNOCKOUT_TEAM), so MOVE_DEST_COMPLETED — and the add's
// ENTRY_TOURNAMENT_COMPLETED — offer only a copy of the target, linked to
// the target's overview ("Duplicate").
test("F-B8: a move into a finished knockout offers a copy of the target, not a Reopen it does not have", async ({ driver }) => {
  const { event, a } = await smallPair(driver);
  const ko = await driver.rawRequest("POST", "/api/tournaments", {
    ...new TournamentBuilder().knockout().withRounds(2).withName(`FK ${uniqueId()}`).build(),
    eventId: event.id,
    koTiebreakPolicy: "MANUAL",
  });
  expect(ko.status, excerpt(ko)).toBe(201);
  const k = (ko.body as { id: string }).id;
  expect((await driver.rawRequest("POST", `/api/tournaments/${k}/players/bulk`, { players: generatePlayers(4) })).status).toBe(201);
  for (const n of [1, 2]) {
    const res = await driver.rawRequest("POST", `/api/tournaments/${k}/rounds`);
    expect(res.status, excerpt(res)).toBe(201);
    const round = (await driver.rawRequest("GET", `/api/tournaments/${k}/rounds/${n}`)).body as RoundData;
    const results = (round.pairings ?? []).filter((g) => g.blackPlayerId).map((g) => ({ pairingId: g.id, result: "WHITE_WIN" }));
    expect((await driver.rawRequest("PATCH", `/api/tournaments/${k}/rounds/${n}`, { results })).status).toBe(200);
  }
  // The next generation finds the bracket decided and completes the tournament.
  await driver.rawRequest("POST", `/api/tournaments/${k}/rounds`);
  expect(((await driver.rawRequest("GET", `/api/tournaments/${k}`)).body as { status: string }).status).toBe("COMPLETED");

  const p = (await playerRows(driver, a)).find((x) => x.name === "FA Player 4")!;
  const res = await movePlayers(driver, a, k, [p.id], { acknowledge: ["MOVE_SOURCE_STARTED"] });
  const block = expectBlocked(res, "MOVE_DEST_COMPLETED", false).block;
  expect(block.workarounds.map((w) => [w.id, w.href])).toEqual([["copyTournament", `/tournaments/${k}`]]);

  const add = await driver.rawRequest("POST", `/api/tournaments/${k}/players`, { name: "Late KO", ratingNational: 1500 });
  const entry = expectBlocked(add, "ENTRY_TOURNAMENT_COMPLETED", false).block;
  expect(entry.workarounds.map((w) => [w.id, w.href])).toEqual([["copyTournament", `/tournaments/${k}`]]);
});

// S04-3 (fixed, FINDING-23): the 409 MOVE_SOURCE_STARTED / MOVE_DEST_STARTED
// carries the block's reason in `error` ("… has already started. A player who
// was entered there cannot simply be moved: …"), not the legacy "players can
// no longer be moved", which contradicted the acceptable block. Clients that
// show `error` (MCP, scripts) now say what the block says.
test("S04-3 (fixed): the MOVE_SOURCE_STARTED 409 carries the block's reason in `error`, not \"can no longer be moved\"", async ({ driver }) => {
  const { a, b } = await smallPair(driver);
  const p = (await playerRows(driver, a)).find((x) => x.name === "FA Player 3")!;
  const res = await movePlayers(driver, a, b, [p.id]);
  const body = expectBlocked(res, "MOVE_SOURCE_STARTED", true);
  test.info().annotations.push({ type: "legacy-error", description: body.error });
  expect(body.error).not.toMatch(/no longer be moved|nicht mehr verschoben/);
  expect(body.error).toBe(body.block.reason);
});

// S04-5 (fixed, FINDING-24): moving a player into a WAM of the event (not
// started) gives them no group (the move clears `group`); generating round 1
// answers 409 GROUPS_INCOMPLETE ("every participant needs a group"), and the
// WAM's readiness names the same block (it once answered `ready: true`).
// POST /api/tournaments/{A}/players/move {destinationTournamentId: WAM,
// playerIds: [p], acknowledge: ["MOVE_SOURCE_STARTED"]} → 200;
// GET …/rounds/next/readiness → GROUPS_INCOMPLETE; POST …/rounds → 409.
// Readiness runs the WAM planner in check mode behind the prelude
// (checkNextRoundGenerator, src/lib/pairing/round-generation/readiness.ts).
// The move can now name the group (`group`, F-A5 below); without it this
// explanation stands.
test("S04-5 (fixed): after a move into a WAM, readiness and round 1 both answer GROUPS_INCOMPLETE", async ({ driver }) => {
  const { event, a } = await smallPair(driver);
  const wam = await driver.rawRequest("POST", "/api/tournaments", {
    ...new TournamentBuilder().wam().withRounds(3).withName(`FW ${uniqueId()}`).build(),
    eventId: event.id,
  });
  expect(wam.status).toBe(201);
  const wamId = (wam.body as { id: string }).id;
  await driver.rawRequest("POST", `/api/tournaments/${wamId}/players/bulk`, {
    players: generatePlayers(8, { groupSplit: ["A", "A", "A", "A", "B", "B", "B", "B"] }),
  });
  const p = (await playerRows(driver, a)).find((x) => x.name === "FA Player 4")!;
  const moved = expectMoved(await movePlayers(driver, a, wamId, [p.id], { acknowledge: ["MOVE_SOURCE_STARTED"] }));
  test.info().annotations.push({ type: "move-into-wam", description: JSON.stringify(moved) });
  const ready = await readiness(driver, wamId);
  const gen = await driver.rawRequest("POST", `/api/tournaments/${wamId}/rounds?ack=PARTICIPANTS_NOT_SORTED`);
  test.info().annotations.push({ type: "wam-ready-vs-generation", description: JSON.stringify({ ready: ready.ready, gen: excerpt(gen, 160) }) });
  const genCode = (gen.body as { code?: string }).code;
  expect(genCode, "round 1 refused for the missing group").toBe("GROUPS_INCOMPLETE");
  expect(ready.blocks.map((b) => b.block.code), "readiness names the same refusal").toContain("GROUPS_INCOMPLETE");
});

// F-A5 (follow-up of FINDING-24): the move and the add into a WAM take the
// group the player joins. `GET …/late-entry` lists the WAM's groups
// (`wamGroups`, read by the move dialog and the add form); the move's
// `group` puts the moved row into it, so round 1 needs no repair; an add
// after the start takes its `group` as before. A group for a target that is
// not a WAM is a 400; without a group the S04-5 explanation stands.
test("F-A5: a move into a WAM joins the chosen group, round 1 pairs; a late entrant joins a group too", async ({ driver }) => {
  const { event, a, b } = await smallPair(driver);
  const wam = await driver.rawRequest("POST", "/api/tournaments", {
    ...new TournamentBuilder().wam().withRounds(3).withName(`FW ${uniqueId()}`).build(),
    eventId: event.id,
  });
  expect(wam.status).toBe(201);
  const wamId = (wam.body as { id: string }).id;
  await driver.rawRequest("POST", `/api/tournaments/${wamId}/players/bulk`, {
    players: generatePlayers(8, { groupSplit: ["A", "A", "A", "A", "B", "B", "B", "B"] }),
  });
  const info = await driver.rawRequest("GET", `/api/tournaments/${wamId}/late-entry`);
  expect((info.body as { wamGroups?: string[] }).wamGroups).toEqual(["A", "B"]);
  const [p, q] = (await playerRows(driver, a)).filter((x) => x.name === "FA Player 4" || x.name === "FA Player 5");

  // A group for a Swiss target: refused, nothing moved.
  const wrong = await movePlayers(driver, a, b, [p.id], { acknowledge: ["MOVE_SOURCE_STARTED"], group: "B" });
  expect(wrong.status, excerpt(wrong, 200)).toBe(400);
  expect((await playerRows(driver, a)).find((x) => x.id === p.id)?.active).toBe(true);

  expectMoved(await movePlayers(driver, a, wamId, [p.id, q.id], { acknowledge: ["MOVE_SOURCE_STARTED"], group: "B" }));
  const rows = await playerRows(driver, wamId);
  for (const name of ["FA Player 4", "FA Player 5"]) {
    expect((rows.find((r) => r.name === name) as { group?: string | null } | undefined)?.group, name).toBe("B");
  }
  expect((await readiness(driver, wamId)).blocks.map((x) => x.block.code)).not.toContain("GROUPS_INCOMPLETE");
  const gen = await driver.rawRequest("POST", `/api/tournaments/${wamId}/rounds?ack=PARTICIPANTS_NOT_SORTED`);
  expect(gen.status, excerpt(gen, 300)).toBe(201);

  // After the start: the add form's late entrant joins group A.
  const late = await driver.rawRequest("POST", `/api/tournaments/${wamId}/players`, { name: `Late WAM ${uniqueId()}`, group: "A" });
  expect(late.status, excerpt(late, 300)).toBe(201);
  expect((late.body as { group?: string }).group).toBe("A");
  expect((late.body as { notice?: { code?: string } }).notice?.code).toBe("LATE_ENTRY_NOT_PAIRED");
});

// F-A6 (follow-up of FINDING-08): a settings PUT that leaves a field out
// keeps it. A body with only the required fields (an API / MCP client
// changing one setting) once detached the tournament from its event, cleared
// both descriptions and published a draft. Now omitted = kept; an explicit
// `eventId: null` / `descriptionDe: ""` detaches / clears on purpose.
test("F-A6: a settings PUT without eventId, descriptions or visibility keeps them; null / empty clears on purpose", async ({ driver }) => {
  const event = await createEvent(driver, { name: `Settings PUT ${uniqueId()}` });
  const built = new TournamentBuilder().swiss().withRounds(5).withName(`FS ${uniqueId()}`).build() as Record<string, unknown>;
  const created = await driver.rawRequest("POST", "/api/tournaments", {
    ...built,
    eventId: event.id,
    visibility: "DRAFT",
    descriptionDe: "<p>Ausschreibung</p>",
    descriptionEn: "<p>Invitation</p>",
  });
  expect(created.status, excerpt(created, 300)).toBe(201);
  const tid = (created.body as { id: string }).id;
  const required = ["name", "type", "timeControlType", "rounds", "sortingDisplay", "colorForHome", "pairingsAccordingTo", "ratedFide", "ratedNational", "pointsForBye", "pointsForRequestedBye"];
  const current = (await driver.rawRequest("GET", `/api/tournaments/${tid}`)).body as Record<string, unknown>;
  const minimal = Object.fromEntries(required.map((k) => [k, current[k]]));

  const put = await driver.rawRequest("PUT", `/api/tournaments/${tid}`, { ...minimal, rounds: 6 });
  expect(put.status, excerpt(put, 300)).toBe(200);
  const kept = (await driver.rawRequest("GET", `/api/tournaments/${tid}`)).body as Record<string, unknown>;
  expect(kept).toMatchObject({
    rounds: 6,
    eventId: event.id,
    visibility: "DRAFT",
    descriptionDe: "<p>Ausschreibung</p>",
    descriptionEn: "<p>Invitation</p>",
    publicSlug: current.publicSlug,
  });

  const cleared = await driver.rawRequest("PUT", `/api/tournaments/${tid}`, { ...minimal, eventId: null, descriptionDe: "" });
  expect(cleared.status, excerpt(cleared, 300)).toBe(200);
  const after = (await driver.rawRequest("GET", `/api/tournaments/${tid}`)).body as Record<string, unknown>;
  expect(after).toMatchObject({ eventId: null, descriptionDe: null, descriptionEn: "<p>Invitation</p>", visibility: "DRAFT" });
});

// S04-4 (fixed, FINDING-22): a withdrawn row keeps the bye / forfeit points
// it scored before the withdrawal. Altbach U08: A096 won round 1 by forfeit
// (A102 did not show up), 1 point; the arbiter moves A096 to SSGT 1-2
// (POST …/players/move, acknowledge MOVE_SOURCE_STARTED → U08's row withdrawn
// "moved to …", the forfeit game kept). U08's standings and the TRF both keep
// the point. Only byes / forfeits of rounds after the withdrawal credit
// nothing (a round-robin / WAM schedule's later rows): src/lib/tiebreak/
// withdrawal.ts, applied by the standings, the progress table and the TRF.
test("S04-4 (fixed): a moved (withdrawn) player keeps an earlier forfeit win in the source's standings, as in the TRF", async ({ driver }) => {
  test.setTimeout(900_000);
  const day = await altbachEvent(driver);
  const { u08, kl12 } = day;
  await replayRound(driver, u08, 1, { mode: "forced" });
  const a096 = pid(u08, "A096");
  expect((await scoreById(driver, u08.tournamentId)).get(a096)).toBe(1);
  expectMoved(await movePlayers(driver, u08.tournamentId, kl12.tournamentId, [a096], { acknowledge: ["MOVE_SOURCE_STARTED"] }));
  expect(pairingOf(await getRound(driver, u08, 1), a096)?.result).toBe("BLACK_WIN_FORFEIT");
  const trf = String((await driver.rawRequest("GET", `/api/tournaments/${u08.tournamentId}/export/trf`)).body);
  const line = trf.split("\n").find((l) => l.startsWith("001") && l.includes("Player A096")) ?? "";
  const standings = (await scoreById(driver, u08.tournamentId)).get(a096);
  test.info().annotations.push({ type: "withdrawn-forfeit-win", description: JSON.stringify({ standings, trf: line.slice(80, 84).trim() }) });
  expect(standings, "standings keep the point scored before the move").toBe(1);
  expect(Number(line.slice(80, 84)), "TRF = standings").toBe(standings);
});

// F-A1 (follow-up of FINDING-11): the move read the destination's highest
// starting rank before it held the destination's Tournament row, so a move
// and an add into the same tournament at the same moment could hand out one
// number twice. The move now settles the ranks of the rows it brings in under
// that row (settleStartingRanks, src/lib/starting-rank.ts).
test("F-A1: a move and an add into the same tournament at the same moment get distinct starting ranks", async ({ driver }) => {
  test.setTimeout(300_000);
  const { a, b } = await smallPair(driver);
  const movers = (await playerRows(driver, a)).filter((x) => x.name.startsWith("FA Player")).slice(0, 5);
  const HEAD_START = [0, 30, 80, 150, 300];
  for (const [i, mover] of movers.entries()) {
    const add = () => driver.rawRequest("POST", `/api/tournaments/${b}/players`, { name: `FB Late ${i + 1}`, ratingNational: 1500 });
    const move = () => movePlayers(driver, a, b, [mover.id], { acknowledge: ["MOVE_SOURCE_STARTED"] });
    const [moved, added] = await Promise.all([move(), new Promise<void>((r) => setTimeout(r, HEAD_START[i])).then(add)]);
    expectMoved(moved);
    expect(added.status, excerpt(added)).toBe(201);
  }
  const ranks = (await playerRows(driver, b)).map((p) => p.startingRank).sort((x, y) => x - y);
  expect(ranks, "starting ranks of the target 1..n, each once").toEqual(ranks.map((_, i) => i + 1));
});

// F-A2 (follow-up of FINDING-21): adding a participant to a COMPLETED
// tournament had no block — the add, the bulk import and the registration
// approvals entered the player and changed the final standings after the
// fact. They now answer 409 ENTRY_TOURNAMENT_COMPLETED (class ii; refused under
// the Tournament row where the starting rank is read), way out: "Reopen" on
// the overview. The add form reads the same block from GET …/late-entry.
// After a reopen the add goes through.
test("F-A2: adding to a completed tournament is refused (ENTRY_TOURNAMENT_COMPLETED), reopening lets the add through", async ({ driver }) => {
  const { b } = await smallPair(driver, { completeB: true });
  expect(((await driver.rawRequest("GET", `/api/tournaments/${b}`)).body as { status: string }).status).toBe("COMPLETED");
  const before = await scoreById(driver, b);
  const add = await driver.rawRequest("POST", `/api/tournaments/${b}/players`, { name: "FB Too Late", ratingNational: 1400 });
  const block = expectBlocked(add, "ENTRY_TOURNAMENT_COMPLETED", false).block;
  expect(block.workarounds.map((w) => w.id)).toEqual(["reopenTournamentToAdd"]);
  expect(block.workarounds[0].href).toBe(`/tournaments/${b}`);
  const bulk = await driver.rawRequest("POST", `/api/tournaments/${b}/players/bulk`, { players: generatePlayers(2) });
  expectBlocked(bulk, "ENTRY_TOURNAMENT_COMPLETED", false);
  const info = (await driver.rawRequest("GET", `/api/tournaments/${b}/late-entry`)).body as { notice: { code: string } | null };
  expect(info.notice?.code, "the add form shows the block before the add").toBe("ENTRY_TOURNAMENT_COMPLETED");
  expect(await scoreById(driver, b)).toEqual(before);
  expect((await playerRows(driver, b)).some((p) => p.name === "FB Too Late")).toBe(false);

  const reopen = await driver.rawRequest("PUT", `/api/tournaments/${b}`, { action: "setStatus", status: "IN_PROGRESS" });
  expect(reopen.status, excerpt(reopen)).toBe(200);
  const again = await driver.rawRequest("POST", `/api/tournaments/${b}/players`, {
    name: "FB Too Late",
    ratingNational: 1400,
    missedRounds: missedRounds("ZERO_POINT_BYE", 1, 2),
  });
  expect(again.status, excerpt(again)).toBe(201);
});
