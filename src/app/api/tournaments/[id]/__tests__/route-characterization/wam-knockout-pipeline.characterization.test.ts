/**
 * A WAM → knockout pipeline over the real routes and the real WAM stage
 * engine (review finding 11 of the WAM knockout on stages): the group tables
 * are computed from the world's rows (no mocked calculator), the conversion
 * appends the knockout stage and closes the WAM stage, the knockout rounds
 * come from the rounds POST, the Endstand from `loadFinalRanking`.
 *
 * Covered: three groups of unequal sizes; one group; a withdrawn top-K group
 * player; a tie at the cut no tiebreak separates, resolved by the arbiter
 * with `confirmedQualifierIds`; a player withdrawn during the bracket.
 */
import { describe, test, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("next/server", async () => (await import("./harness")).nextServerModule());
vi.mock("@/lib/db", async () => (await import("./harness")).dbModule());
vi.mock("@/lib/api-token/session", async () => (await import("./harness")).sessionModule());
vi.mock("@/lib/audit", async (orig) => (await import("./harness")).auditModule(await orig()));
vi.mock("@/lib/backup", async (orig) => (await import("./harness")).backupModule(await orig()));
vi.mock("@/lib/notify/notify-admin", async () => (await import("./harness")).notifyAdminModule());
vi.mock("next/cache", async () => (await import("./harness")).nextCacheModule());
vi.mock("@/lib/notify/round-published", async (orig) =>
  (await import("./harness")).recordedModule(await orig(), ["notifyRoundPublished"]),
);
vi.mock("@/lib/chess960", async (orig) =>
  (await import("./harness")).recordedModule(await orig(), ["stampChess960Positions"]),
);

import { characterize, resetWorld, world, type Row } from "./harness";
import { PARAMS, PUT_URL, seedTournament } from "./tournament-fixtures";
import { PUT } from "../../route";
import { POST as generateRound } from "../../rounds/route";
import { GET as previewQualifiers } from "../../stages/[stageId]/qualifiers/route";
import { POST as closeStage } from "../../stages/[stageId]/close/route";
import { PATCH as patchPlayer } from "../../players/[playerId]/route";
import { POST as restore } from "../../restore/route";
import { POST as copy } from "../../copy/route";
import { buildBackupJson } from "@/lib/backup";
import { db } from "@/lib/db";
import { getStageEngine } from "@/lib/stages/registry";
import { loadStageContext } from "@/lib/stages/active-stage";
import { loadFinalRanking } from "@/lib/stages/final-ranking";

const ACK = { acknowledge: ["CONVERT_AFTER_ROUNDS"] };

const convert = (body: Record<string, unknown>) =>
  characterize(PUT, { method: "PUT", url: PUT_URL, body: { action: "convertType", ...body, ...ACK }, params: PARAMS });

const nextRound = () =>
  characterize(generateRound, { method: "POST", url: "/api/tournaments/t1/rounds", body: {}, params: PARAMS });

beforeEach(() => {
  resetWorld();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-06-01T10:00:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
});

/**
 * The round-robin schedule of one group (circle method; null = the bye),
 * players in starting-rank order.
 */
function schedule(ids: string[]): [string, string | null][][] {
  const field: (string | null)[] = ids.length % 2 === 0 ? [...ids] : [...ids, null];
  const n = field.length;
  const rounds: [string, string | null][][] = [];
  for (let r = 0; r < n - 1; r++) {
    const games: [string, string | null][] = [];
    for (let i = 0; i < n / 2; i++) {
      const a = field[i];
      const b = field[n - 1 - i];
      if (a === null) games.push([b as string, null]);
      else games.push([a, b]);
    }
    rounds.push(games);
    field.splice(1, 0, field.pop()!);
  }
  return rounds;
}

/**
 * A WAM of `groups` (label → player ids p1..pN in starting-rank order), every
 * group round played: the better starting rank wins, except the games of
 * `draws` (both directions), which are drawn. Stage s0 is the WAM stage.
 */
function playedWam(groups: Record<string, string[]>, draws: [string, string][] = []) {
  const all = Object.values(groups).flat();
  const perGroup = Object.values(groups).map(schedule);
  const total = Math.max(...perGroup.map((s) => s.length));
  seedTournament({ type: "WAM", rounds: total, players: all.length });
  world.get("stage", "s0")!.rounds = total;
  for (const [label, ids] of Object.entries(groups)) for (const id of ids) world.get("player", id)!.group = label;
  const rank = (id: string) => Number(id.slice(1));
  const drawn = (a: string, b: string) => draws.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
  for (let r = 0; r < total; r++) {
    const roundId = `r${r + 1}`;
    world.seed("round", [
      { id: roundId, tournamentId: "t1", stageId: "s0", roundNumber: r + 1, status: "COMPLETED", pairingSystem: "WAM", wamPhase: "GROUP" },
    ]);
    const games = perGroup.flatMap((s) => s[r] ?? []);
    world.seed(
      "pairing",
      games.map(([white, black], k) => ({
        id: `${roundId}-g${k + 1}`,
        roundId,
        boardNumber: k + 1,
        whitePlayerId: white,
        blackPlayerId: black,
        result:
          black === null ? "BYE" : drawn(white, black) ? "DRAW" : rank(white) < rank(black) ? "WHITE_WIN" : "BLACK_WIN",
      })),
    );
  }
}

/** The knockout stage's slots in seed order. */
const koSlots = () =>
  (world.rows("stageSlot") as Row[])
    .filter((slot) => slot.stageId !== "s0")
    .sort((a, b) => (a.seed as number) - (b.seed as number))
    .map((slot) => slot.playerId);

/** The games of round `n` as `white–black` pairs, board order (a bye: `white–`). */
const games = (n: number) => {
  const round = (world.rows("round") as Row[]).find((r) => r.roundNumber === n)!;
  return (world.rows("pairing") as Row[])
    .filter((p) => p.roundId === round.id)
    .sort((a, b) => (a.boardNumber as number) - (b.boardNumber as number))
    .map((p) => [p.whitePlayerId, p.blackPlayerId ?? ""].filter(Boolean).sort().join("–") + (p.blackPlayerId ? "" : "–"));
};

/** Every open game of round `n` decided for the better starting rank. */
function playRound(n: number) {
  const round = (world.rows("round") as Row[]).find((r) => r.roundNumber === n)!;
  for (const p of world.rows("pairing") as Row[]) {
    if (p.roundId !== round.id || p.blackPlayerId === null) continue;
    if (p.result !== "NOT_PLAYED") continue;
    p.result = Number(String(p.whitePlayerId).slice(1)) < Number(String(p.blackPlayerId).slice(1)) ? "WHITE_WIN" : "BLACK_WIN";
  }
  round.status = "COMPLETED";
}

async function wamRanking() {
  const tournament = await db.tournament.findUniqueOrThrow({ where: { id: "t1" } });
  const stage = await db.stage.findFirstOrThrow({ where: { tournamentId: "t1", index: 0 } });
  const ctx = await loadStageContext(tournament, stage);
  return getStageEngine("WAM").rankStage(ctx);
}

describe("the WAM stage engine on real rows (unmocked calculator)", () => {
  test("three groups of unequal sizes: group label, index, rank per group; byes counted", async () => {
    playedWam({ A: ["p1", "p2", "p3", "p4"], B: ["p5", "p6", "p7"], C: ["p8", "p9", "p10"] });
    const ranking = await wamRanking();
    expect(ranking.map((e) => [e.playerId, e.groupLabel, e.groupIndex, e.groupRank, e.score])).toEqual([
      ["p1", "A", 0, 1, 3],
      ["p2", "A", 0, 2, 2],
      ["p3", "A", 0, 3, 1],
      ["p4", "A", 0, 4, 0],
      ["p5", "B", 1, 1, 3],
      ["p6", "B", 1, 2, 2],
      ["p7", "B", 1, 3, 1],
      ["p8", "C", 2, 1, 3],
      ["p9", "C", 2, 2, 2],
      ["p10", "C", 2, 3, 1],
    ]);
  });
});

/** Generate and play the knockout rounds until the bracket is decided; the statuses answered. */
async function playBracket(max = 8) {
  const statuses: number[] = [];
  for (let i = 0; i < max; i++) {
    const res = await nextRound();
    statuses.push(res.status);
    if (res.status !== 201) break;
    const latest = Math.max(...(world.rows("round") as Row[]).map((r) => r.roundNumber as number));
    playRound(latest);
  }
  return statuses;
}

async function endstand() {
  const tournament = await db.tournament.findUniqueOrThrow({ where: { id: "t1" } });
  const ranking = await loadFinalRanking(tournament);
  return ranking.entries.map((e) => `${e.rank}:${e.entrantId}`);
}

describe("three groups of unequal sizes → knockout, end to end", () => {
  test("cut 6 (2 per group): seeds A1 B1 C1 A2 B2 C2, the bracket with byes, decided, Endstand", async () => {
    playedWam({ A: ["p1", "p2", "p3", "p4"], B: ["p5", "p6", "p7"], C: ["p8", "p9", "p10"] });
    const res = await convert({ targetType: "KNOCKOUT", cutSize: 6 });
    expect(res.status).toBe(200);
    expect(koSlots()).toEqual(["p1", "p5", "p8", "p2", "p6", "p9"]);

    const first = await nextRound();
    expect(first.status).toBe(201);
    // 6 into a bracket of 8: the two best seeds get byes; with three groups
    // two players of group C meet in round 1 (review finding 6, characterized).
    // (The byes are listed after the games.)
    expect(games(4)).toEqual(["p2–p6", "p8–p9", "p1–", "p5–"]);
    playRound(4);
    expect(await playBracket()).toEqual([201, 201, 200]);

    // The semi-finals are p1–p2 (two players of group A) and p5–p8; p1 beats
    // p5 in the final, p2 and p8 share 3. Then p6 and p9, out in round 1;
    // then the non-qualifiers by group place: p3 / p7 / p10 (3rd), p4 (4th).
    expect(await endstand()).toEqual([
      "1:p1",
      "2:p5",
      "3:p2",
      "3:p8",
      "5:p6",
      "5:p9",
      "7:p3",
      "7:p7",
      "7:p10",
      "10:p4",
    ]);
  });
});

const withdraw = (playerId: string) =>
  characterize(patchPlayer, {
    method: "PATCH",
    url: `/api/tournaments/t1/players/${playerId}`,
    body: { active: false },
    params: { id: "t1", playerId },
  });

describe("one group → knockout", () => {
  test("a WAM of one group is one table: cut 4 takes its best four, seeded by group rank", async () => {
    playedWam({ A: ["p1", "p2", "p3", "p4", "p5", "p6"] });
    const res = await convert({ targetType: "KNOCKOUT", cutSize: 4 });
    expect(res.status).toBe(200);
    expect((res.body as { conversion: { transitionPending: boolean } }).conversion.transitionPending).toBe(false);
    expect(koSlots()).toEqual(["p1", "p2", "p3", "p4"]);
    expect((await nextRound()).status).toBe(201);
    expect(games(6)).toEqual(["p1–p4", "p2–p3"]);
    playRound(6);
    expect(await playBracket()).toEqual([201, 200]);
    expect(await endstand()).toEqual(["1:p1", "2:p2", "3:p3", "3:p4", "5:p5", "6:p6"]);
  });
});

describe("withdrawals", () => {
  const twoGroups = () => playedWam({ A: ["p1", "p2", "p3", "p4"], B: ["p5", "p6", "p7", "p8"] });

  test("a group winner withdrawn after the group rounds: the next of the group takes the seat", async () => {
    twoGroups();
    expect((await withdraw("p1")).status).toBe(200);
    const res = await convert({ targetType: "KNOCKOUT", cutSize: 4 });
    expect(res.status).toBe(200);
    expect(koSlots()).toEqual(["p2", "p5", "p3", "p6"]);
    expect((await nextRound()).status).toBe(201);
    expect(games(4)).toEqual(["p2–p6", "p3–p5"]);
  });

  test("a finalist withdrawn during the bracket: the bracket ends, the other finalist wins (as in a plain knockout)", async () => {
    twoGroups();
    expect((await convert({ targetType: "KNOCKOUT", cutSize: 4 })).status).toBe(200);
    expect((await nextRound()).status).toBe(201);
    expect(games(4)).toEqual(["p1–p6", "p2–p5"]);
    playRound(4);
    expect((await withdraw("p2")).status).toBe(200);
    const final = await nextRound();
    // One active entrant left in the winner bracket: no final is paired, the
    // generation answers that the tournament is complete.
    expect([final.status, final.body]).toEqual([200, { message: "Tournament completed" }]);
    expect((world.rows("round") as Row[]).map((r) => r.roundNumber)).toEqual([1, 2, 3, 4]);
    expect((await endstand()).slice(0, 2)).toEqual(["1:p1", "2:p2"]);
  });
});

describe("a tie at the cut no tiebreak separates", () => {
  test("the conversion leaves the close to the arbiter; confirmedQualifierIds closes it", async () => {
    // Group A: p2 and p3 draw, both beat p4 and lose to p1 — level on points,
    // no tiebreak configured: nothing separates them.
    playedWam({ A: ["p1", "p2", "p3", "p4"], B: ["p5", "p6", "p7", "p8"] }, [["p2", "p3"]]);
    const res = await convert({ targetType: "KNOCKOUT", cutSize: 4 });
    expect(res.status).toBe(200);
    expect((res.body as { conversion: { transitionPending: boolean } }).conversion.transitionPending).toBe(true);
    expect(koSlots()).toEqual([]);

    const koStageId = (world.rows("stage") as Row[]).find((s) => s.index === 1)!.id as string;
    const preview = await characterize(previewQualifiers, {
      method: "GET",
      url: "/api/tournaments/t1/stages/s0/qualifiers",
      params: { id: "t1", stageId: "s0" },
    });
    expect(preview.status).toBe(409);
    const body = preview.body as { code: string; details: { previewHash: string } };
    expect(body.code).toBe("STAGE_ARBITER_MUST_RESOLVE");

    const closed = await characterize(closeStage, {
      method: "POST",
      url: "/api/tournaments/t1/stages/s0/close",
      body: { previewHash: body.details.previewHash, confirmedQualifierIds: ["p1", "p3", "p5", "p6"] },
      params: { id: "t1", stageId: "s0" },
    });
    expect(closed.status).toBe(200);
    expect(closed.body).toMatchObject({ ok: true, qualifierIds: ["p1", "p3", "p5", "p6"], stage: { id: "s0", status: "COMPLETED" } });
    expect(world.get("stage", koStageId)!.status).toBe("PENDING");
    expect(koSlots()).toEqual(["p1", "p5", "p3", "p6"]);
    expect((await nextRound()).status).toBe(201);
    expect(games(4)).toEqual(["p1–p6", "p3–p5"]);
  });
});

/**
 * What a converted tournament is, by player starting rank (ids change on a
 * restore or a copy): its stages, the knockout seeds, its rounds and games,
 * the players' groups and withdrawals.
 */
function fingerprint(tournamentId: string) {
  const rankOf = (playerId: unknown) =>
    playerId === null ? null : (world.get("player", playerId as string)!.startingRank as number);
  const stages = (world.rows("stage") as Row[])
    .filter((s) => s.tournamentId === tournamentId)
    .sort((a, b) => (a.index as number) - (b.index as number));
  const stageIndex = new Map(stages.map((s) => [s.id, s.index]));
  const rounds = (world.rows("round") as Row[])
    .filter((r) => r.tournamentId === tournamentId)
    .sort((a, b) => (a.roundNumber as number) - (b.roundNumber as number));
  return {
    stages: stages.map((s) => [s.index, s.pairingSystem, s.status, JSON.stringify(s.transitionRule ?? null)]),
    slots: (world.rows("stageSlot") as Row[])
      .filter((slot) => stageIndex.get(slot.stageId) === 1)
      .sort((a, b) => (a.seed as number) - (b.seed as number))
      .map((slot) => [slot.seed, rankOf(slot.playerId), slot.entryRank]),
    rounds: rounds.map((r) => [
      r.roundNumber,
      stageIndex.get(r.stageId),
      r.pairingSystem ?? null,
      r.wamPhase ?? null,
      r.status,
      (world.rows("pairing") as Row[])
        .filter((g) => g.roundId === r.id)
        .sort((a, b) => (a.boardNumber as number) - (b.boardNumber as number))
        .map((g) => `${rankOf(g.whitePlayerId)}-${rankOf(g.blackPlayerId)}:${g.result}`)
        .join(" "),
    ]),
    players: (world.rows("player") as Row[])
      .filter((pl) => pl.tournamentId === tournamentId)
      .sort((a, b) => (a.startingRank as number) - (b.startingRank as number))
      .map((pl) => [pl.startingRank, pl.group ?? null, pl.active]),
  };
}

/** Two groups of four converted to a knockout of four, its first round played, p6 withdrawn meanwhile. */
async function convertedWithBracketRound() {
  playedWam({ A: ["p1", "p2", "p3", "p4"], B: ["p5", "p6", "p7", "p8"] });
  expect((await convert({ targetType: "KNOCKOUT", cutSize: 4 })).status).toBe(200);
  expect((await nextRound()).status).toBe(201);
  playRound(4);
  expect((await withdraw("p7")).status).toBe(200);
}

describe("a converted tournament through backup → restore and a test copy with rounds", () => {
  test("restoring its own backup gives back the WAM stage, the knockout stage, its seeds and rounds; the final pairs as before", async () => {
    await convertedWithBracketRound();
    const before = fingerprint("t1");
    const backup = JSON.parse(JSON.stringify(await buildBackupJson("t1")));
    const res = await characterize(restore, { method: "POST", url: "/api/tournaments/t1/restore", body: backup, params: PARAMS });
    expect(res.status).toBe(200);
    expect(fingerprint("t1")).toEqual(before);
    expect(before.stages.map((s) => s.slice(0, 2))).toEqual([[0, "WAM"], [1, "KNOCKOUT"]]);
    // The group tables and the Endstand come from the restored rows.
    // (A restore gives the players new ids: compared by starting rank.)
    const rankOf = (id: unknown) => world.get("player", id as string)!.startingRank;
    expect((await wamRanking()).filter((e) => e.groupRank === 1).map((e) => rankOf(e.playerId))).toEqual([1, 5]);
    expect((await nextRound()).status).toBe(201);
    expect(fingerprint("t1").rounds.at(-1)).toEqual([5, 1, "KNOCKOUT", null, "PAIRED", "1-2:NOT_PLAYED"]);
  });

  test("a test copy with rounds holds the same pipeline and pairs the same final", async () => {
    await convertedWithBracketRound();
    const res = await characterize(copy, {
      method: "POST",
      url: "/api/tournaments/t1/copy",
      body: { test: true, withRounds: true },
      params: PARAMS,
    });
    expect(res.status).toBe(201);
    const copyId = (res.body as { id: string }).id;
    expect(copyId).not.toBe("t1");
    expect(fingerprint(copyId)).toEqual(fingerprint("t1"));
    const inCopy = await characterize(generateRound, {
      method: "POST",
      url: `/api/tournaments/${copyId}/rounds`,
      body: {},
      params: { id: copyId },
    });
    expect(inCopy.status).toBe(201);
    expect((await nextRound()).status).toBe(201);
    expect(fingerprint(copyId).rounds.at(-1)).toEqual(fingerprint("t1").rounds.at(-1));
    expect(fingerprint("t1").rounds.at(-1)).toEqual([5, 1, "KNOCKOUT", null, "PAIRED", "1-2:NOT_PLAYED"]);
  });
});
