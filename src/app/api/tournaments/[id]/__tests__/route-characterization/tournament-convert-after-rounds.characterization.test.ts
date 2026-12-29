/**
 * Characterization of PUT /api/tournaments/[id] { action: "convertType" }
 * once rounds were played (`convertAfterRounds` + `closeAppendedStage`),
 * before Issue 3 moves them to src/lib/tournament-settings/
 * (docs/plans/entropy-refactoring-round-2.md).
 *
 * Type variants: the three modes of the planner — in place (ROUND_ROBIN →
 * SWISS, SWISS → ROUND_ROBIN, SWISS_TEAM → RR_TEAM, WAM → SWISS which also
 * reads the WAM group sizes), an appended knockout stage (SWISS → KNOCKOUT
 * with the automatic stage close, SWISS_TEAM → KNOCKOUT_TEAM, WAM → KNOCKOUT
 * cut per group — A9, 2026-12-13) and adopting the stage's system (type
 * SWISS, stage paired ROUND_ROBIN) — and every explained refusal the planner
 * gives after rounds (from KNOCKOUT, to WAM, a round in progress, a stage
 * plan, FIDE mode, the 400s).
 * KNOCKOUT_TEAM as a source is refused like KNOCKOUT (the same planner rule
 * on the knockout family). The route code after the planner does not branch
 * on the type, only on the mode.
 */
import { describe, test, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("next/server", async () => (await import("./harness")).nextServerModule());
vi.mock("@/lib/db", async () => (await import("./harness")).dbModule());
vi.mock("@/lib/api-token/session", async () => (await import("./harness")).sessionModule());
vi.mock("@/lib/audit", async (orig) => (await import("./harness")).auditModule(await orig()));
vi.mock("@/lib/backup", async (orig) => (await import("./harness")).backupModule(await orig()));
vi.mock("@/lib/notify/notify-admin", async () => (await import("./harness")).notifyAdminModule());
vi.mock("next/cache", async () => (await import("./harness")).nextCacheModule());
vi.mock("@/lib/images/service", async (orig) =>
  (await import("./harness")).recordedModule(await orig(), ["deleteAllTournamentImages"]),
);

import { characterize, linesOf, recorder, resetWorld, world, type Row } from "./harness";
import { PARAMS, PUT_URL, seedTournament, type TournamentSeed } from "./tournament-fixtures";
import { PUT } from "../../route";

const convert = (body: Record<string, unknown>, query = "") =>
  characterize(PUT, { method: "PUT", url: `${PUT_URL}${query}`, body: { action: "convertType", ...body }, params: PARAMS });

const ACK = { acknowledge: ["CONVERT_AFTER_ROUNDS"] };
const LOCK_ROUNDS = /^SELECT "id" FROM "Round" WHERE "tournamentId" = \? ORDER BY "roundNumber" FOR UPDATE$/;

beforeEach(() => {
  resetWorld();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-06-01T10:00:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
});

/**
 * t1 of `type` with rounds 1..total: the first `played` COMPLETED (white wins
 * on every board: p1, p3, p5, p7 lead), the rest PAIRED (or IN_PROGRESS for
 * `inProgress`), each with engine-made pairings.
 */
function arrange(opts: {
  type: string;
  played: number;
  total: number;
  rounds?: number;
  inProgress?: number;
  players?: number;
  teams?: number;
  seed?: TournamentSeed;
  wamPhase?: string;
}) {
  const players = opts.players ?? 8;
  seedTournament({
    type: opts.type,
    rounds: opts.rounds ?? 7,
    players,
    teams: opts.teams,
    roundsList: Array.from({ length: opts.total }, (_, i) => ({
      n: i + 1,
      status: i < opts.played ? "COMPLETED" : i + 1 === opts.inProgress ? "IN_PROGRESS" : "PAIRED",
    })),
    ...opts.seed,
  });
  for (const round of world.rows("round") as Row[]) {
    const done = round.status === "COMPLETED";
    if (opts.wamPhase) round.wamPhase = opts.wamPhase;
    if (opts.teams) {
      world.seed(
        "teamPairing",
        Array.from({ length: opts.teams / 2 }, (_, k) => ({
          id: `${round.id}-m${k + 1}`,
          roundId: round.id,
          matchNumber: k + 1,
          homeTeamId: `tm${2 * k + 1}`,
          awayTeamId: `tm${2 * k + 2}`,
          homeScore: done ? 3 : 0,
          awayScore: done ? 1 : 0,
        })),
      );
      continue;
    }
    world.seed(
      "pairing",
      Array.from({ length: players / 2 }, (_, k) => ({
        id: `${round.id}-g${k + 1}`,
        roundId: round.id,
        boardNumber: k + 1,
        whitePlayerId: `p${2 * k + 1}`,
        blackPlayerId: `p${2 * k + 2}`,
        result: done ? "WHITE_WIN" : "NOT_PLAYED",
      })),
    );
  }
}

describe("after rounds — in place", () => {
  test("ROUND_ROBIN → SWISS without acknowledgement: 409 CONVERT_AFTER_ROUNDS with the summary; no backup, nothing written", async () => {
    arrange({ type: "ROUND_ROBIN", played: 2, total: 7 });
    const res = await convert({ targetType: "SWISS", totalRounds: 5 });
    expect(res.status).toBe(409);
    expect(res.log).toEqual([]);
    expect(res).toMatchSnapshot();
  });

  test("ROUND_ROBIN → SWISS acknowledged: backup, rounds locked, re-planned, unplayed deleted, kept stamped, re-checked, audited", async () => {
    arrange({ type: "ROUND_ROBIN", played: 2, total: 7 });
    const res = await convert({ targetType: "SWISS", totalRounds: 5, ...ACK });
    expect(res.status).toBe(200);
    expect(res.log[0]).toBe('createAutoBackup ["t1","TYPE_CONVERSION"]');
    expect(world.rows("round").map((r) => r.roundNumber)).toEqual([1, 2]);
    expect(res).toMatchSnapshot();
  });

  test("the acknowledgement as ?ack= works the same", async () => {
    arrange({ type: "ROUND_ROBIN", played: 2, total: 7 });
    const res = await convert({ targetType: "SWISS", totalRounds: 5 }, "?ack=CONVERT_AFTER_ROUNDS");
    expect(res.status).toBe(200);
  });

  test("SWISS → ROUND_ROBIN: continued by hand (rrMode manual), the remaining length", async () => {
    arrange({ type: "SWISS", played: 2, total: 2, players: 6 });
    const res = await convert({ targetType: "ROUND_ROBIN", ...ACK });
    expect(res.status).toBe(200);
    expect(res).toMatchSnapshot();
  });

  test("SWISS_TEAM → RR_TEAM", async () => {
    arrange({ type: "SWISS_TEAM", played: 1, total: 1, teams: 4 });
    const res = await convert({ targetType: "RR_TEAM", ...ACK });
    expect(res).toMatchSnapshot();
  });

  test("WAM (group phase played) → SWISS: the group sizes are read first", async () => {
    arrange({ type: "WAM", played: 2, total: 2, wamPhase: "GROUP" });
    world.rows("player").forEach((p, i) => (p.group = i < 4 ? "A" : "B"));
    const res = await convert({ targetType: "SWISS", ...ACK });
    expect(res).toMatchSnapshot();
  });

  test("applyRecommendedTiebreaks: the tiebreaks replaced in the transaction", async () => {
    arrange({ type: "ROUND_ROBIN", played: 2, total: 7 });
    const res = await convert({ targetType: "SWISS", totalRounds: 5, applyRecommendedTiebreaks: true, ...ACK });
    expect(linesOf(res.log, "tx.tiebreakConfig")).toHaveLength(2);
    expect(res).toMatchSnapshot();
  });
});

describe("after rounds — appended knockout stage", () => {
  test("SWISS → KNOCKOUT, cut 4 decided: stage 0 closed at once (STAGE_CLOSED via convertType), transitionPending false", async () => {
    arrange({ type: "SWISS", played: 2, total: 2 });
    const res = await convert({ targetType: "KNOCKOUT", cutSize: 4, applyRecommendedTiebreaks: true, ...ACK });
    expect(res.status).toBe(200);
    expect(linesOf(res.log, "tx.tiebreakConfig")).toEqual([]);
    expect(res).toMatchSnapshot();
  });

  test("SWISS → KNOCKOUT, a tie at the cut: the stage stays open (transitionPending true)", async () => {
    arrange({ type: "SWISS", played: 1, total: 1 });
    // Round 1: p1, p3, p5, p7 win; cut 3 falls inside the four leaders.
    const res = await convert({ targetType: "KNOCKOUT", cutSize: 3, ...ACK });
    expect(res.status).toBe(200);
    expect(res).toMatchSnapshot();
  });

  test("SWISS_TEAM → KNOCKOUT_TEAM", async () => {
    arrange({ type: "SWISS_TEAM", played: 2, total: 2, teams: 4 });
    const res = await convert({ targetType: "KNOCKOUT_TEAM", cutSize: 2, ...ACK });
    expect(res).toMatchSnapshot();
  });

  test("WAM (groups A, B played) → KNOCKOUT, cut 4: the best two of each group, crossed A1–B2 / B1–A2, stage 0 closed at once", async () => {
    arrange({ type: "WAM", played: 3, total: 3, wamPhase: "GROUP" });
    // Group A = p1..p4, group B = p5..p8; every round p1, p3, p5, p7 win —
    // in group A p1 then p3 lead, in group B p5 then p7.
    world.rows("player").forEach((p, i) => (p.group = i < 4 ? "A" : "B"));
    world.get("stage", "s0")!.pairingSystem = "WAM";
    const res = await convert({ targetType: "KNOCKOUT", cutSize: 4, ...ACK });
    expect(res.status).toBe(200);
    expect((res.body as { conversion: { transitionPending: boolean } }).conversion.transitionPending).toBe(false);
    expect(world.get("stage", "s0")!.transitionRule).toEqual({
      kind: "TOP_K_PER_GROUP",
      k: 2,
      seeding: "CROSS_GROUP_SNAKE",
      tieAtCut: "TIEBREAK",
    });
    const slots = (world.rows("stageSlot") as Row[])
      .filter((slot) => slot.stageId !== "s0")
      .sort((a, b) => (a.seed as number) - (b.seed as number))
      .map((slot) => slot.playerId);
    // Seeds A1, B1, A2, B2: the bracket pairs seed 1–4 (A1–B2) and 2–3 (B1–A2).
    expect(slots).toEqual(["p1", "p5", "p3", "p7"]);
    expect(res).toMatchSnapshot();
  });

  test("the automatic close failing is logged, the conversion stands", async () => {
    arrange({ type: "SWISS", played: 2, total: 2 });
    world.failOn("tx.stageSlot.createMany", () => new Error("slot write failed"));
    world.failOn("tx.stageSlot.create", () => new Error("slot write failed"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const res = await convert({ targetType: "KNOCKOUT", cutSize: 4, ...ACK });
    warn.mockRestore();
    expect(res.status).toBe(200);
    expect(res).toMatchSnapshot();
  });
});

// Review finding 1 (WAM knockout on stages): the conversion bounds the cut by
// the same groups and the same eligible players as the close that follows it
// (one function, src/lib/wam/cut-groups.ts): a cut it accepts closes, a cut
// the close would refuse is refused up front with the explained 400.
describe("after rounds — WAM → KNOCKOUT: the conversion and the close agree on the groups", () => {
  function wam(players = 8) {
    arrange({ type: "WAM", played: 3, total: 3, wamPhase: "GROUP", players });
    world.rows("player").forEach((p, i) => (p.group = i < 4 ? "A" : "B"));
    world.get("stage", "s0")!.pairingSystem = "WAM";
  }
  const koSlots = () =>
    (world.rows("stageSlot") as Row[])
      .filter((slot) => slot.stageId !== "s0")
      .sort((a, b) => (a.seed as number) - (b.seed as number))
      .map((slot) => slot.playerId);

  test("a group player withdrawn after playing: four from each group of four is refused (400), nothing written", async () => {
    wam();
    world.get("player", "p2")!.active = false;
    const res = await convert({ targetType: "KNOCKOUT", cutSize: 8, ...ACK });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: "CUT_SIZE_INVALID" });
    expect((world.rows("stage") as Row[]).map((s) => s.id)).toEqual(["s0"]);
  });

  test("a group label held only by a player withdrawn before playing is no group of the cut: cut 4 closes", async () => {
    wam(9);
    const p9 = world.get("player", "p9")!;
    p9.group = "C";
    p9.active = false;
    const res = await convert({ targetType: "KNOCKOUT", cutSize: 4, ...ACK });
    expect(res.status).toBe(200);
    expect((res.body as { conversion: { transitionPending: boolean } }).conversion.transitionPending).toBe(false);
    expect(koSlots()).toEqual(["p1", "p5", "p3", "p7"]);
  });
});

describe("after rounds — adopting the stage's system (type and stage disagree)", () => {
  function mismatch() {
    arrange({ type: "SWISS", played: 2, total: 7 });
    world.get("stage", "s0")!.pairingSystem = "ROUND_ROBIN";
  }

  test("convert to the stage's system: 409 CONVERT_KEEP_PAIRING_SYSTEM; accepted: only the type changes", async () => {
    mismatch();
    const asked = await convert({ targetType: "ROUND_ROBIN" });
    expect(asked.status).toBe(409);
    expect(asked).toMatchSnapshot();
    recorder.log.length = 0;
    const res = await convert({ targetType: "ROUND_ROBIN", acknowledge: ["CONVERT_KEEP_PAIRING_SYSTEM"] });
    expect(res.status).toBe(200);
    expect(res).toMatchSnapshot();
  });

  test("convert to the type: planned from the stage's system (pairedAs in the audit)", async () => {
    mismatch();
    const res = await convert({ targetType: "SWISS", totalRounds: 5, ...ACK });
    expect(res.status).toBe(200);
    expect(res).toMatchSnapshot();
  });
});

describe("after rounds — refusals and explained blocks (no backup, nothing written)", () => {
  test.each<[string, string, Record<string, unknown>, Partial<Parameters<typeof arrange>[0]>]>([
    ["CUT_SIZE_REQUIRED", "KNOCKOUT", {}, {}],
    ["CUT_SIZE_INVALID", "KNOCKOUT", { cutSize: 20 }, {}],
    ["TOTAL_ROUNDS_TOO_SMALL", "SWISS", { totalRounds: 2 }, { type: "ROUND_ROBIN", total: 7 }],
  ])("400 %s", async (code, to, body, over) => {
    arrange({ type: "SWISS", played: 2, total: 2, ...over });
    const res = await convert({ targetType: to, ...body, ...ACK });
    expect(res.status).toBe(400);
    expect((res.body as { code: string }).code).toBe(code);
    expect(res.log).toEqual([]);
    expect(res).toMatchSnapshot();
  });

  test.each<[string, string, string]>([
    ["CONVERT_FROM_KNOCKOUT", "KNOCKOUT", "SWISS"],
    ["CONVERT_FROM_KNOCKOUT", "KNOCKOUT_TEAM", "SWISS_TEAM"],
    ["CONVERT_TO_WAM", "SWISS", "WAM"],
  ])("409 %s (%s → %s), an acknowledgement changes nothing", async (code, from, to) => {
    arrange({ type: from, played: 1, total: 1, teams: from === "KNOCKOUT_TEAM" ? 4 : undefined });
    const res = await convert({ targetType: to, cutSize: 4, acknowledge: ["CONVERT_AFTER_ROUNDS", code] });
    expect(res.status).toBe(409);
    expect((res.body as { code: string }).code).toBe(code);
    expect(res.log).toEqual([]);
    expect(res).toMatchSnapshot();
  });

  test("409 CONVERT_ROUND_IN_PROGRESS with its ways out", async () => {
    arrange({ type: "ROUND_ROBIN", played: 2, total: 7, inProgress: 3 });
    const res = await convert({ targetType: "SWISS", ...ACK });
    expect(res.log).toEqual([]);
    expect(res).toMatchSnapshot();
  });

  test("409 CONVERT_MULTI_STAGE", async () => {
    arrange({
      type: "SWISS",
      played: 1,
      total: 1,
      seed: {
        stages: [
          { id: "s0", index: 0, name: "Prelim", pairingSystem: "SWISS", status: "ACTIVE", rounds: 5 },
          { id: "s1", index: 1, name: "Final", pairingSystem: "KNOCKOUT", status: "PENDING", rounds: 2 },
        ],
      },
    });
    const res = await convert({ targetType: "ROUND_ROBIN", ...ACK });
    expect(res).toMatchSnapshot();
  });

  test("online play: a running or paused game refuses with 409 ONLINE_GAMES_RUNNING, an acknowledgement changes nothing", async () => {
    arrange({ type: "ROUND_ROBIN", played: 2, total: 7 });
    world.seed("onlineGame", [
      { id: "og1", tournamentId: "t1", roundId: "r3", pairingId: "r3-g1", status: "ACTIVE" },
      { id: "og2", tournamentId: "t1", roundId: "r3", pairingId: "r3-g2", status: "PAUSED" },
      { id: "og3", tournamentId: "t1", roundId: "r1", pairingId: "r1-g1", status: "FINISHED" },
    ]);
    const res = await convert({ targetType: "SWISS", totalRounds: 5, acknowledge: ["CONVERT_AFTER_ROUNDS", "ONLINE_GAMES_RUNNING"] });
    expect(res.status).toBe(409);
    expect((res.body as { code: string }).code).toBe("ONLINE_GAMES_RUNNING");
    expect(res.log).toEqual([]);
    expect(world.rows("round")).toHaveLength(7);
    expect(res).toMatchSnapshot();
  });

  test("FIDE mode: 409 CONVERT_FIDE_MODE; accepted: converted and revoked in the transaction, two BLOCK_OVERRIDDEN", async () => {
    arrange({ type: "SWISS", played: 1, total: 1, seed: { extra: { fideMode: "ACTIVE" } } });
    const asked = await convert({ targetType: "ROUND_ROBIN", ...ACK });
    expect(asked.status).toBe(409);
    expect(asked).toMatchSnapshot();
    recorder.log.length = 0;
    const res = await convert({ targetType: "ROUND_ROBIN", acknowledge: ["CONVERT_AFTER_ROUNDS", "FIDE_MODE_LOCKED"] });
    expect(res.status).toBe(200);
    expect(world.get("tournament", "t1")!.fideMode).toBe("REVOKED");
    // The response shows the tournament after the revoke.
    expect(res.body).toMatchObject({ fideMode: "REVOKED", fideModeRevokedAt: "<Date>" });
    expect(res).toMatchSnapshot();
  });
});

describe("after rounds — re-checks under the lock", () => {
  test("a result entered while it waited (the plan changes): 409 CONVERSION_STATE_CHANGED before any write", async () => {
    arrange({ type: "ROUND_ROBIN", played: 2, total: 7 });
    world.onSql(LOCK_ROUNDS, (_v, w) => {
      w.get("round", "r3")!.status = "COMPLETED";
      return w.rows("round").map((r) => ({ id: r.id }));
    });
    const res = await convert({ targetType: "SWISS", totalRounds: 5, ...ACK });
    expect(res.status).toBe(409);
    expect(res).toMatchSnapshot();
  });

  test("a round generated at the Tournament step during the writes: 409 CONVERSION_STATE_CHANGED, rolled back", async () => {
    arrange({ type: "ROUND_ROBIN", played: 2, total: 7 });
    recorder.on("tx.round.findMany", (args) => {
      const a = args as { orderBy?: unknown };
      if (!a.orderBy) world.seed("round", [{ id: "rx", tournamentId: "t1", roundNumber: 3, status: "PAIRED" }]);
      return world.handle("tx", "round", "findMany", [args]);
    });
    const res = await convert({ targetType: "SWISS", totalRounds: 5, ...ACK });
    expect(res.status).toBe(409);
    expect(world.get("tournament", "t1")!.type).toBe("ROUND_ROBIN");
    expect(world.rows("round")).toHaveLength(7);
    expect(res).toMatchSnapshot();
  });

  test("an online game started while it waited: 409 ONLINE_GAMES_RUNNING before any write", async () => {
    arrange({ type: "ROUND_ROBIN", played: 2, total: 7 });
    world.onSql(LOCK_ROUNDS, (_v, w) => {
      w.seed("onlineGame", [{ id: "og1", tournamentId: "t1", roundId: "r3", pairingId: "r3-g1", status: "ACTIVE" }]);
      return w.rows("round").map((r) => ({ id: r.id }));
    });
    const res = await convert({ targetType: "SWISS", totalRounds: 5, ...ACK });
    expect(res.status).toBe(409);
    expect((res.body as { code: string }).code).toBe("ONLINE_GAMES_RUNNING");
    expect(world.get("tournament", "t1")!.type).toBe("ROUND_ROBIN");
    expect(world.rows("round")).toHaveLength(7);
    expect(res).toMatchSnapshot();
  });

  test("a stage added while it waited: the stage sync throws, onError answers 409 CONVERT_MULTI_STAGE, rolled back", async () => {
    arrange({ type: "ROUND_ROBIN", played: 2, total: 7 });
    world.onSql(LOCK_ROUNDS, (_v, w) => {
      w.seed("stage", [{ id: "s1", tournamentId: "t1", index: 1, name: "KO", pairingSystem: "KNOCKOUT" }]);
      return w.rows("round").map((r) => ({ id: r.id }));
    });
    const res = await convert({ targetType: "SWISS", totalRounds: 5, ...ACK });
    expect(res.status).toBe(409);
    expect(world.get("tournament", "t1")!.type).toBe("ROUND_ROBIN");
    expect(res).toMatchSnapshot();
  });
});
