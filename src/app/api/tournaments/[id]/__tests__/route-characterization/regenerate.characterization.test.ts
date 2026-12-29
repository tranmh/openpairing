/**
 * Characterization of POST /api/tournaments/[id]/rounds/[roundNumber]/regenerate
 * (Issue 3 step 0, docs/plans/entropy-refactoring-round-2.md), before the
 * system gate and its two blocks move to src/lib/pairing/regenerate-*.ts.
 *
 * The pairing engine is the only stub (`@/lib/pairing/engine`): it pairs the
 * active input players in input order (1–2, 3–4, …, the odd one out gets the
 * bye) and records its call. Everything else — the planners, the preview hash
 * and token, the keep-paired persist — runs for real against the world.
 *
 * Type variants: the system gate (RISK-027) is pinned for all seven types
 * (only SWISS and a manual ROUND_ROBIN pass) and for the round's stage system
 * winning over the type (a knockout stage of a Swiss tournament refused, a
 * Swiss stage of a round-robin tournament allowed). The writes are pinned for
 * SWISS (full and keep-paired) and the manual round robin (full, no Swiss
 * round-1 rating preflight).
 */
import { describe, test, expect, vi, beforeEach } from "vitest";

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
vi.mock("@/lib/pairing/engine", async () => {
  const { recorder } = await import("./harness");
  type Input = { players: { id: string; withdrawn?: boolean }[] };
  return {
    getPairingEngine: (name: string) => ({
      generatePairings: async (input: Input) => {
        const ids = input.players.filter((p) => !p.withdrawn).map((p) => p.id);
        recorder.record("engine.generatePairings", [{ engine: name, players: ids }]);
        const pairings = [];
        for (let i = 0; i + 1 < ids.length; i += 2) pairings.push({ white: ids[i], black: ids[i + 1] });
        return { pairings, byes: ids.length % 2 ? [{ player: ids[ids.length - 1] }] : [] };
      },
    }),
  };
});

import { characterize, linesOf, recorder, resetWorld, world } from "./harness";
import { seedPlayers, seedRound, seedTeamRound, seedTeams, seedTournament } from "./round-fixtures";
import { POST } from "../../rounds/[roundNumber]/regenerate/route";

const LOCK_ROUND = /^SELECT "status" FROM "Round" WHERE "id" = \? FOR NO KEY UPDATE$/;

function regenerate(body?: unknown, query = "", roundNumber = 2) {
  return characterize(POST, {
    method: "POST",
    url: `/api/tournaments/t1/rounds/${roundNumber}/regenerate${query}`,
    body,
    params: { id: "t1", roundNumber: String(roundNumber) },
  });
}

/** Mask the preview's hash and signed token (they change with any world default). */
function masked<T>(res: T): T {
  return JSON.parse(
    JSON.stringify(res)
      .replace(/"previewHash":"[^"]+"/g, '"previewHash":"<hash>"')
      .replace(/"previewToken":"[^"]+"/g, '"previewToken":"<token>"'),
  ) as T;
}

/** SWISS, round 1 played, round 2 PAIRED as p1–p3, p2–p4, p5 bye (to be re-paired p1–p2, p3–p4, p5 bye). */
function swissRound2(type = "SWISS", extra: Record<string, unknown> = {}) {
  seedTournament(type, { rounds: 5, ...extra });
  seedPlayers(5);
  seedRound({ id: "r1", roundNumber: 1, status: "COMPLETED" }, [
    ["g11", "p1", "p4", "WHITE_WIN"],
    ["g12", "p2", "p5", "DRAW"],
    ["bye1", "p3", null, "BYE"],
  ]);
  seedRound({ id: "r2", roundNumber: 2, status: "PAIRED" }, [
    ["g21", "p1", "p3"],
    ["g22", "p2", "p4"],
    ["bye2", "p5", null, "BYE"],
  ]);
}

beforeEach(() => {
  resetWorld();
  vi.stubEnv("AUTH_SECRET", "characterization-secret");
});

describe("full regenerate (SWISS)", () => {
  test("backup PAIRING_REGENERATED before the transaction; rows replaced under the round lock; ROUND_REGENERATED with both snapshots", async () => {
    swissRound2();
    world.seed("excludedRound", [{ id: "x1", playerId: "p5", roundId: "r2", status: "PENDING" }]);
    const res = await regenerate();
    expect(res.status).toBe(200);
    const backup = res.log.indexOf('createAutoBackup ["t1","PAIRING_REGENERATED",2]');
    expect(backup).toBeGreaterThanOrEqual(0);
    expect(backup).toBeLessThan(res.log.indexOf("db.$transaction:begin"));
    const audit = res.log.findIndex((l) => l.startsWith("logAudit (tx)") && l.includes('"ROUND_REGENERATED"'));
    expect(audit).toBeGreaterThan(res.log.indexOf("db.$transaction:begin"));
    expect(audit).toBeLessThan(res.log.indexOf("db.$transaction:commit"));
    expect(res.log[audit]).toContain('"before":{"pairingCount":3,"pairings":[');
    expect(res.log[audit]).toContain('"after":{"pairingCount":');
    expect(world.get("excludedRound", "x1")?.status).toBe("APPROVED");
    expect(res).toMatchSnapshot();
  });

  test("decision 2026-12-13: the full regenerate publishes the round and audits mode swiss-full", async () => {
    swissRound2();
    const res = await regenerate();
    expect(res.status).toBe(200);
    const audit = res.log.find((l) => l.startsWith("logAudit (tx)") && l.includes('"ROUND_REGENERATED"'));
    expect(audit).toContain('"meta":{"mode":"swiss-full","roundNumber":2}');
    const publish = res.log.findIndex((l) => l.startsWith("notifyRoundPublished"));
    expect(publish).toBeGreaterThan(res.log.indexOf("db.$transaction:commit"));
    expect(linesOf(res.log, "notifyRoundPublished")).toEqual(['notifyRoundPublished ["r2"]']);
  });

  test("Chess960 GAME mode: the new games get their positions inside the transaction", async () => {
    swissRound2("SWISS", { chess960: true, chess960Mode: "GAME" });
    const res = await regenerate();
    expect(res.status).toBe(200);
    expect(linesOf(res.log, "stampChess960Positions (tx)")).toHaveLength(1);
    expect(res).toMatchSnapshot();
  });

  test("a round no longer PAIRED: 400 before planning; under the lock: 400, rolled back", async () => {
    swissRound2();
    world.get("round", "r2")!.status = "IN_PROGRESS";
    const early = await regenerate();
    world.get("round", "r2")!.status = "PAIRED";
    world.onSql(LOCK_ROUND, () => [{ status: "IN_PROGRESS" }]);
    const locked = await regenerate();
    expect([early.status, locked.status]).toEqual([400, 400]);
    expect({ early, locked }).toMatchSnapshot();
  });

  test("the round deleted while waiting for the lock: 404 roundNotFound", async () => {
    swissRound2();
    world.onSql(LOCK_ROUND, () => []);
    const res = await regenerate();
    expect(res.status).toBe(404);
    expect(res).toMatchSnapshot();
  });
});

describe("the hand-made round block (REGENERATE_HAND_MADE_ROUND)", () => {
  function handMade() {
    swissRound2();
    world.get("pairing", "g21")!.isManual = true;
  }

  test("without acknowledgement: 409 before the engine runs, no backup", async () => {
    handMade();
    const res = await regenerate();
    expect(res.status).toBe(409);
    expect(res.log).toEqual([]);
    expect(res).toMatchSnapshot();
  });

  test("acknowledged (?ack=): BLOCK_OVERRIDDEN in the transaction before the rebuild", async () => {
    handMade();
    const res = await regenerate(undefined, "?ack=REGENERATE_HAND_MADE_ROUND");
    expect(res.status).toBe(200);
    expect(res).toMatchSnapshot();
  });

  test("a pairing placed by hand while waiting for the lock: 409 under the lock, rolled back", async () => {
    swissRound2();
    world.onSql(LOCK_ROUND, ([id], w) => {
      w.committedMeanwhile((get) => (get("pairing", "g22")!.isManual = true));
      return [{ status: w.get("round", id as string)!.status }];
    });
    const res = await regenerate();
    expect(res.status).toBe(409);
    expect(world.get("pairing", "g21")).toBeDefined();
    expect(res).toMatchSnapshot();
  });
});

describe("keepPaired (pair the rest)", () => {
  /** Round 2 holds the board paired by hand (p1–p3) and p5's engine bye; p2 and p4 are unpaired. */
  function partlyPaired() {
    swissRound2();
    world.get("pairing", "g21")!.isManual = true;
    world.rows("pairing").splice(world.rows("pairing").findIndex((p) => p.id === "g22"), 1);
  }

  test("SWISS: hand-paired board kept, the rest re-paired; backup, lock, ROUND_REGENERATED (swiss-keep-paired), publish", async () => {
    partlyPaired();
    const res = await regenerate({ keepPaired: true });
    expect(res.status).toBe(200);
    expect(linesOf(res.log, "notifyRoundPublished")).toHaveLength(1);
    expect(res).toMatchSnapshot();
  });

  test("not SWISS: 400 keepPairedSwissOnly before the round is read", async () => {
    seedTournament("ROUND_ROBIN", { rrMode: "manual" });
    seedPlayers(2);
    seedRound({ id: "r2", roundNumber: 2, status: "PAIRED" }, [["g", "p1", "p2"]]);
    const res = await regenerate({ keepPaired: true });
    expect(res.status).toBe(400);
    expect(res).toMatchSnapshot();
  });

  test("the round's pairings changed while waiting for the lock: 409, rolled back", async () => {
    partlyPaired();
    world.onSql(LOCK_ROUND, ([id], w) => {
      w.committedMeanwhile((get) => (get("pairing", "g21")!.blackPlayerId = "p4"));
      return [{ status: w.get("round", id as string)!.status }];
    });
    const res = await regenerate({ keepPaired: true });
    expect(res.status).toBe(409);
    expect(res).toMatchSnapshot();
  });
});

describe("the system gate (RISK-027) — all seven types", () => {
  test("only SWISS and a manual round robin pass; every other system answers 400 REGENERATE_SWISS_ONLY", async () => {
    const out: Record<string, unknown> = {};
    const cases: [string, string, Record<string, unknown>][] = [
      ["SWISS", "SWISS", {}],
      ["ROUND_ROBIN standard", "ROUND_ROBIN", { rrMode: "standard" }],
      ["ROUND_ROBIN manual", "ROUND_ROBIN", { rrMode: "manual" }],
      ["WAM", "WAM", {}],
      ["KNOCKOUT", "KNOCKOUT", { koGamesPerMatch: 1 }],
      ["SWISS_TEAM", "SWISS_TEAM", {}],
      ["RR_TEAM", "RR_TEAM", {}],
      ["KNOCKOUT_TEAM", "KNOCKOUT_TEAM", { koGamesPerMatch: 1 }],
    ];
    for (const [label, type, extra] of cases) {
      resetWorld();
      seedTournament(type, extra);
      if (type.endsWith("_TEAM")) {
        seedTeams(2, 1);
        seedTeamRound({ id: "r2", roundNumber: 2, status: "PAIRED" }, [{ id: "m", home: "T1", away: "T2", boards: 1 }]);
      } else {
        seedPlayers(4);
        seedRound({ id: "r2", roundNumber: 2, status: "PAIRED" }, [["g1", "p1", "p3"], ["g2", "p2", "p4"]]);
      }
      const res = await regenerate();
      out[label] = { status: res.status, body: res.status === 200 ? "<round>" : res.body };
    }
    expect(out).toMatchSnapshot();
  });

  test("the stage system wins: a knockout stage of a Swiss tournament refused, a Swiss stage of a round robin allowed", async () => {
    const out: Record<string, unknown> = {};
    for (const [type, stageSystem] of [
      ["SWISS", "KNOCKOUT"],
      ["ROUND_ROBIN", "SWISS"],
    ]) {
      resetWorld();
      seedTournament(type, { rrMode: "standard", koGamesPerMatch: 1 });
      world.seed("stage", [{ id: "s0", tournamentId: "t1", index: 0, name: "S", pairingSystem: stageSystem, status: "ACTIVE" }]);
      seedPlayers(4);
      seedRound({ id: "r2", roundNumber: 2, status: "PAIRED", stageId: "s0" }, [["g1", "p1", "p3"], ["g2", "p2", "p4"]]);
      const res = await regenerate();
      out[`${type} tournament, ${stageSystem} stage`] = { status: res.status, body: res.status === 200 ? "<round>" : res.body };
    }
    expect(out).toMatchSnapshot();
  });

  test("ROUND_ROBIN manual: a full regenerate pairs the field with the engine (no Swiss round-1 preflight)", async () => {
    seedTournament("ROUND_ROBIN", { rrMode: "manual" });
    seedPlayers(4, () => ({ ratingNational: null }));
    seedRound({ id: "r1", roundNumber: 1, status: "PAIRED" }, [["g1", "p1", "p3"], ["g2", "p2", "p4"]]);
    const res = await regenerate(undefined, "", 1);
    expect(res.status).toBe(200);
    // Decision 2026-12-13: published, audited as the manual round robin's full regenerate.
    expect(linesOf(res.log, "notifyRoundPublished")).toEqual(['notifyRoundPublished ["r1"]']);
    const audit = res.log.find((l) => l.startsWith("logAudit (tx)") && l.includes('"ROUND_REGENERATED"'));
    expect(audit).toContain('"meta":{"mode":"round-robin-manual-full","roundNumber":1}');
    expect(res).toMatchSnapshot();
  });
});

describe("the cut-seeded stage block (STAGE_SYSTEM_NOT_WIRED)", () => {
  function cutSeeded() {
    seedTournament("SWISS");
    world.seed("stage", [
      { id: "s0", tournamentId: "t1", index: 0, name: "Prelim", pairingSystem: "SWISS", status: "COMPLETED" },
      { id: "s1", tournamentId: "t1", index: 1, name: "Final", pairingSystem: "SWISS", status: "ACTIVE" },
    ]);
    seedPlayers(4);
    world.seed("stageSlot", [
      { id: "sl1", stageId: "s1", seed: 1, entryRank: 1, playerId: "p1" },
      { id: "sl2", stageId: "s1", seed: 2, entryRank: 2, playerId: "p2" },
    ]);
    seedRound({ id: "r2", roundNumber: 2, status: "PAIRED", stageId: "s1" }, [["g1", "p1", "p2"]]);
  }

  test("a round of a cut-seeded stage: 409 block, nothing planned", async () => {
    cutSeeded();
    const res = await regenerate();
    expect(res.status).toBe(409);
    expect(res.log).toEqual([]);
    expect(res).toMatchSnapshot();
  });

  test("its preview: 200 with the block, no plan", async () => {
    cutSeeded();
    const res = await regenerate(undefined, "?preview=1");
    expect(res.status).toBe(200);
    expect(masked(res)).toMatchSnapshot();
  });

  test("a cut-seeded first stage is not checked (index 0)", async () => {
    cutSeeded();
    world.get("round", "r2")!.stageId = "s0";
    world.rows("stageSlot").forEach((s) => (s.stageId = "s0"));
    const res = await regenerate();
    expect(res.status).toBe(200);
  });
});

describe("preview and commit (the digest path)", () => {
  test("?preview=1 writes nothing and runs the engine; committing its hash and token writes exactly that plan without a second engine run", async () => {
    swissRound2();
    const preview = await regenerate(undefined, "?preview=1");
    expect(preview.status).toBe(200);
    expect(linesOf(preview.log, "db.$transaction", "createAutoBackup", "tx.")).toEqual([]);
    expect(linesOf(preview.log, "engine.generatePairings")).toHaveLength(1);
    const { previewHash, previewToken } = preview.body as { previewHash: string; previewToken: string };
    expect(typeof previewHash).toBe("string");

    resetWorldKeepingData();
    const commit = await regenerate({ previewHash, previewToken });
    expect(commit.status).toBe(200);
    expect(linesOf(commit.log, "engine.generatePairings")).toEqual([]);
    expect(masked({ preview, commit })).toMatchSnapshot();
  });

  test("a commit after the inputs changed: 409 PREVIEW_STALE, nothing written", async () => {
    swissRound2();
    const preview = await regenerate(undefined, "?preview=1");
    const { previewHash, previewToken } = preview.body as { previewHash: string; previewToken: string };
    world.get("player", "p3")!.ratingNational = 1234;
    resetWorldKeepingData();
    const commit = await regenerate({ previewHash, previewToken });
    expect(commit.status).toBe(409);
    expect((commit.body as { code?: string }).code).toBe("PREVIEW_STALE");
    expect(commit.log).toEqual([]);
    expect(commit).toMatchSnapshot();
  });

  test("a forged token: 409 PREVIEW_STALE", async () => {
    swissRound2();
    const commit = await regenerate({ previewHash: "x", previewToken: "v1.abc.def" });
    expect(commit.status).toBe(409);
    expect(commit).toMatchSnapshot();
  });

  test("the preview of an unaccepted hand-made round reports the block and plans nothing", async () => {
    swissRound2();
    world.get("pairing", "g21")!.isManual = true;
    const res = await regenerate(undefined, "?preview=1");
    expect(res.status).toBe(200);
    expect(linesOf(res.log, "engine.generatePairings")).toEqual([]);
    expect(masked(res)).toMatchSnapshot();
  });
});

/** Clear the log between two requests of one test, keeping the world's rows. */
function resetWorldKeepingData() {
  recorder.log.length = 0;
}
