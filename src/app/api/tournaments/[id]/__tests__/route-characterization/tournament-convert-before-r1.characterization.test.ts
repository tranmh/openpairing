/**
 * Characterization of PUT /api/tournaments/[id] { action: "convertType" }
 * before round 1 (no non-PENDING round), before Issue 3 moves it out of the
 * route (docs/plans/entropy-refactoring-round-2.md).
 *
 * Type variants: every allowed pair of the two families is converted once
 * (all seven types appear as a target: SWISS from ROUND_ROBIN, the others
 * from SWISS / SWISS_TEAM); the planner decides per pair, the route's
 * transaction is the same. `discardPendingRounds` differs by target family
 * (Swiss systems keep the PENDING placeholders): SWISS → ROUND_ROBIN and
 * ROUND_ROBIN → SWISS pin both.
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

import { characterize, linesOf, recorder, resetWorld, world } from "./harness";
import { PARAMS, PUT_URL, seedTournament, type TournamentSeed } from "./tournament-fixtures";
import { PUT } from "../../route";

const convert = (body: Record<string, unknown>, query = "") =>
  characterize(PUT, { method: "PUT", url: `${PUT_URL}${query}`, body: { action: "convertType", ...body }, params: PARAMS });

beforeEach(() => {
  resetWorld();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-06-01T10:00:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
});

function setup(seed: TournamentSeed = {}) {
  return seedTournament({ status: "SETUP", rounds: 7, ...seed });
}

const LOCK_ROUNDS = /^SELECT "id" FROM "Round" WHERE "tournamentId" = \? ORDER BY "roundNumber" FOR UPDATE$/;

describe("convertType before round 1 — every target type", () => {
  test.each([
    ["ROUND_ROBIN", "SWISS", 0],
    ["SWISS", "ROUND_ROBIN", 0],
    ["SWISS", "WAM", 0],
    ["SWISS", "KNOCKOUT", 0],
    ["RR_TEAM", "SWISS_TEAM", 4],
    ["SWISS_TEAM", "RR_TEAM", 4],
    ["SWISS_TEAM", "KNOCKOUT_TEAM", 4],
  ])("%s → %s: backup, one transaction (rounds lock, re-check, update, stage sync, re-check, audit)", async (from, to, teams) => {
    setup({ type: from, teams });
    const res = await convert({ targetType: to });
    expect(res.status).toBe(200);
    expect(world.get("tournament", "t1")!.type).toBe(to);
    expect(res.log[0]).toBe('createAutoBackup ["t1","TYPE_CONVERSION"]');
    expect(res).toMatchSnapshot();
  });

  test("without targetType the legacy toggle applies (SWISS → ROUND_ROBIN)", async () => {
    setup({ type: "SWISS" });
    const res = await convert({});
    expect(world.get("tournament", "t1")!.type).toBe("ROUND_ROBIN");
    expect(res).toMatchSnapshot();
  });

  test("without targetType and no legacy toggle (WAM): 400 invalidTournamentType, no backup", async () => {
    setup({ type: "WAM" });
    const res = await convert({});
    expect(res.status).toBe(400);
    expect(res.log).toEqual([]);
    expect(res).toMatchSnapshot();
  });
});

describe("convertType before round 1 — PENDING placeholders", () => {
  test("only PENDING rounds count as 'before round 1'; a non-Swiss target discards them", async () => {
    setup({ type: "SWISS", roundsList: [{ n: 1, status: "PENDING", pairingSystem: null }] });
    const res = await convert({ targetType: "ROUND_ROBIN" });
    expect(res.status).toBe(200);
    expect(world.rows("round")).toEqual([]);
    expect(linesOf(res.log, "tx.round.deleteMany")).toEqual([
      'tx.round.deleteMany {"where":{"status":"PENDING","tournamentId":"t1"}}',
    ]);
    expect(res).toMatchSnapshot();
  });

  test("a Swiss target keeps them", async () => {
    setup({ type: "ROUND_ROBIN", roundsList: [{ n: 1, status: "PENDING", pairingSystem: null }] });
    const res = await convert({ targetType: "SWISS" });
    expect(res.status).toBe(200);
    expect(world.rows("round")).toHaveLength(1);
    expect(linesOf(res.log, "tx.round.deleteMany")).toEqual([]);
    expect(res).toMatchSnapshot();
  });
});

describe("convertType before round 1 — refusals", () => {
  test.each([
    ["SWISS", "SWISS", "cannotConvertSameType"],
    ["SWISS", "SWISS_TEAM", "cannotConvertAcrossFamilies"],
    ["RR_TEAM", "KNOCKOUT", "cannotConvertAcrossFamilies"],
  ])("%s → %s: 400 %s, no backup, nothing written", async (from, to, key) => {
    setup({ type: from, teams: from === "RR_TEAM" ? 4 : 0 });
    const res = await convert({ targetType: to });
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: `tournamentApi.${key}` });
    expect(res.log).toEqual([]);
  });

  test("an invalid body: 400 validationFailed with details, no backup", async () => {
    setup();
    const res = await convert({ targetType: "CHESS_BOXING" });
    expect(res.status).toBe(400);
    expect(res.log).toEqual([]);
    expect(res).toMatchSnapshot();
  });
});

describe("convertType before round 1 — explained blocks", () => {
  const twoStages = {
    stages: [
      { id: "s0", index: 0, name: "Prelim", pairingSystem: "SWISS", status: "PENDING", rounds: 5 },
      { id: "s1", index: 1, name: "Final", pairingSystem: "KNOCKOUT", status: "PENDING", rounds: 2, transitionRule: { kind: "TOP_K", k: 4 } },
    ],
  };

  test("a stage plan: 409 CONVERT_REPLACES_STAGE_PLAN (count), no backup, nothing written", async () => {
    setup(twoStages);
    const res = await convert({ targetType: "ROUND_ROBIN" });
    expect(res.status).toBe(409);
    expect(res.log).toEqual([]);
    expect(res).toMatchSnapshot();
  });

  test("the stage plan accepted: collapsed to the first stage, stagesRemoved in the audit, BLOCK_OVERRIDDEN", async () => {
    setup(twoStages);
    const res = await convert({ targetType: "ROUND_ROBIN", acknowledge: ["CONVERT_REPLACES_STAGE_PLAN"] });
    expect(res.status).toBe(200);
    expect(world.rows("stage").map((s) => s.id)).toEqual(["s0"]);
    expect(res).toMatchSnapshot();
  });

  test("FIDE mode: 409 CONVERT_FIDE_MODE; accepted (ack FIDE_MODE_LOCKED as ?ack=): revoked in the transaction", async () => {
    setup({ extra: { fideMode: "ACTIVE" } });
    const asked = await convert({ targetType: "ROUND_ROBIN" });
    expect(asked.status).toBe(409);
    expect(asked).toMatchSnapshot();
    recorder.log.length = 0;
    const res = await convert({ targetType: "ROUND_ROBIN" }, "?ack=FIDE_MODE_LOCKED");
    expect(res.status).toBe(200);
    expect(world.get("tournament", "t1")!.fideMode).toBe("REVOKED");
    // The response shows the tournament after the revoke.
    expect(res.body).toMatchObject({ fideMode: "REVOKED", fideModeRevokedAt: "<Date>" });
    expect(res).toMatchSnapshot();
  });

  test("both blocks: the stage plan is asked first, then FIDE mode", async () => {
    setup({ ...twoStages, extra: { fideMode: "ACTIVE" } });
    const first = await convert({ targetType: "ROUND_ROBIN" });
    expect((first.body as { code: string }).code).toBe("CONVERT_REPLACES_STAGE_PLAN");
    recorder.log.length = 0;
    const second = await convert({ targetType: "ROUND_ROBIN", acknowledge: ["CONVERT_REPLACES_STAGE_PLAN"] });
    expect((second.body as { code: string }).code).toBe("CONVERT_FIDE_MODE");
    recorder.log.length = 0;
    const done = await convert({ targetType: "ROUND_ROBIN", acknowledge: ["CONVERT_REPLACES_STAGE_PLAN", "FIDE_MODE_LOCKED"] });
    expect(done.status).toBe(200);
    expect(done.body).toMatchObject({ fideMode: "REVOKED", fideModeRevokedAt: "<Date>" });
    expect(done).toMatchSnapshot();
  });
});

describe("convertType before round 1 — recommended tiebreaks", () => {
  test("applyRecommendedTiebreaks: the configured tiebreaks replaced (audited in the transaction)", async () => {
    setup({ type: "SWISS" });
    world.seed("tiebreakConfig", [{ id: "tb1", tournamentId: "t1", tiebreakType: "BUCHHOLZ", priority: 1 }]);
    const res = await convert({ targetType: "ROUND_ROBIN", applyRecommendedTiebreaks: true });
    expect(res.status).toBe(200);
    expect(world.rows("tiebreakConfig").map((t) => t.tiebreakType)).not.toContain("BUCHHOLZ");
    expect(res).toMatchSnapshot();
  });
});

describe("convertType before round 1 — re-checks under the lock", () => {
  test("a round generated while the conversion waited for the rounds: 400 cannotConvertWithRounds, rolled back", async () => {
    setup({ type: "SWISS" });
    world.onSql(LOCK_ROUNDS, (_v, w) => {
      w.seed("round", [{ id: "rx", tournamentId: "t1", roundNumber: 1, status: "PAIRED" }]);
      return [{ id: "rx" }];
    });
    const res = await convert({ targetType: "ROUND_ROBIN" });
    expect(res.status).toBe(400);
    expect(world.get("tournament", "t1")!.type).toBe("SWISS");
    expect(res).toMatchSnapshot();
  });

  test("a round created at the Tournament step after the writes: 400, everything rolled back", async () => {
    setup({ type: "SWISS" });
    recorder.on("tx.stageGroup.deleteMany", () => {
      world.seed("round", [{ id: "rx", tournamentId: "t1", roundNumber: 1, status: "PAIRED" }]);
      return { count: 0 };
    });
    const res = await convert({ targetType: "ROUND_ROBIN" });
    expect(res.status).toBe(400);
    expect(world.get("tournament", "t1")!.type).toBe("SWISS");
    expect(res).toMatchSnapshot();
  });

  test("a stage added while it waited (not accepted): 409 CONVERT_REPLACES_STAGE_PLAN, rolled back", async () => {
    setup({ type: "SWISS" });
    world.onSql(LOCK_ROUNDS, (_v, w) => {
      w.seed("stage", [{ id: "s1", tournamentId: "t1", index: 1, name: "KO", pairingSystem: "KNOCKOUT" }]);
      return [];
    });
    const res = await convert({ targetType: "ROUND_ROBIN" });
    expect(res.status).toBe(409);
    expect(world.get("tournament", "t1")!.type).toBe("SWISS");
    expect(res).toMatchSnapshot();
  });
});
