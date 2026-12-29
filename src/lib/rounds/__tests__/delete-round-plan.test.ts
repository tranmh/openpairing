import { describe, it, expect } from "vitest";
import { createTranslator } from "use-intl/core";
import en from "../../../../messages/en.json";
import de from "../../../../messages/de.json";
import type { Prisma, RoundStatus, TournamentType } from "@/generated/prisma/client";
import { TOURNAMENT_TYPES } from "@/lib/tournament-types";
import {
  deleteScheduleBlock,
  deletionReadsRounds,
  onlineGamesRunningBlock,
  planRoundDeletion,
  roundDeletionPolicy,
  runRoundDeletionTx,
  type RoundDeletionPlan,
  type RoundForDeletion,
} from "../delete-round";

const RR_FAMILY = new Set<TournamentType>(["ROUND_ROBIN", "RR_TEAM", "WAM"]);

describe("deletionReadsRounds", () => {
  for (const type of TOURNAMENT_TYPES) {
    it(`${type}: ${RR_FAMILY.has(type) ? "reads" : "does not read"} the rounds`, () => {
      expect(deletionReadsRounds(type)).toBe(RR_FAMILY.has(type));
    });
  }
  it("a missing tournament reads nothing", () => {
    expect(deletionReadsRounds(null)).toBe(false);
    expect(deletionReadsRounds(undefined)).toBe(false);
  });
});

describe("deleteScheduleBlock", () => {
  it("names the played rounds", () => {
    expect(deleteScheduleBlock(3)).toEqual({
      code: "DELETE_SCHEDULE_WITH_RESULTS",
      error: { ns: "tournamentApi", key: "deleteScheduleWithResults", params: { played: 3 } },
      params: { played: 3, laterStage: "no" },
    });
  });
});

const r = (
  id: string,
  status: RoundStatus,
  extra: Partial<RoundForDeletion> = {},
): RoundForDeletion => ({
  id,
  status,
  stageId: null,
  pairingSystem: null,
  pairings: [{ isManual: false }],
  teamPairings: [],
  ...extra,
});

// Review finding 3 (WAM knockout on stages): a package deletion in a
// pipeline whose later stage has no round resets that stage too, and the
// block the arbiter accepts says so.
describe("the schedule block of a pipeline with a later stage", () => {
  const rounds: RoundForDeletion[] = [1, 2].map((n) => ({
    id: `r${n}`,
    status: "COMPLETED" as RoundStatus,
    stageId: "s0",
    pairingSystem: "WAM",
    pairings: [{ isManual: false }],
    teamPairings: [],
  }));
  it("planRoundDeletion passes laterStage to the block", () => {
    const plan = planRoundDeletion({ type: "WAM", rrMode: null }, { id: "r2", pairingSystem: "WAM" }, rounds, { laterStage: true });
    expect(plan.scheduleBlock?.params).toEqual({ played: 2, laterStage: "yes" });
    const alone = planRoundDeletion({ type: "WAM", rrMode: null }, { id: "r2", pairingSystem: "WAM" }, rounds);
    expect(alone.scheduleBlock?.params).toEqual({ played: 2, laterStage: "no" });
  });

  it("the consequence names the reset of the later stage (en, de)", () => {
    for (const [locale, messages, word] of [["en", en, "knockout"], ["de", de, "K.-o."]] as const) {
      const t = createTranslator({ locale, messages, namespace: "blocks.consequence" });
      expect(t("DELETE_SCHEDULE_WITH_RESULTS", { played: 2, laterStage: "yes" })).toContain(word);
      expect(t("DELETE_SCHEDULE_WITH_RESULTS", { played: 2, laterStage: "no" })).not.toContain(word);
    }
  });
});

describe("onlineGamesRunningBlock", () => {
  it("class ii, the Online tab as the way out, the count in both texts", () => {
    expect(onlineGamesRunningBlock(3)).toEqual({
      code: "ONLINE_GAMES_RUNNING",
      error: { ns: "tournamentApi", key: "deleteRoundOnlineGamesRunning", params: { count: 3 } },
      params: { count: 3 },
    });
    for (const messages of [en, de]) {
      const reason = createTranslator({ locale: "en", messages, namespace: "blocks.reason" });
      const error = createTranslator({ locale: "en", messages, namespace: "tournamentApi" });
      expect(reason("ONLINE_GAMES_RUNNING", { count: 3 })).toContain("3");
      expect(error("deleteRoundOnlineGamesRunning", { count: 1 })).toContain("1");
    }
  });
});

describe("planRoundDeletion", () => {
  // The schedule of every type: rounds 1 (COMPLETED) and 2 (PAIRED, addressed).
  const schedule = [r("r1", "COMPLETED"), r("r2", "PAIRED")];

  for (const type of TOURNAMENT_TYPES) {
    it(`${type}: the type's policy, the type as guard type, the schedule block of a package`, () => {
      const rounds = deletionReadsRounds(type) ? schedule : null;
      const plan = planRoundDeletion({ type, rrMode: "standard" }, { id: "r2" }, rounds);
      const policy = roundDeletionPolicy(type, "standard");
      expect(plan).toEqual({
        policy,
        roundsWithResults: rounds ? 1 : 0,
        guardType: type,
        laterStage: false,
        scheduleBlock: policy.scope === "package" ? deleteScheduleBlock(1) : null,
      } satisfies RoundDeletionPlan);
    });
  }

  it("a package without results: no block", () => {
    const plan = planRoundDeletion({ type: "WAM", rrMode: null }, { id: "r1" }, [r("r1", "PAIRED")]);
    expect(plan.policy.scope).toBe("package");
    expect(plan.scheduleBlock).toBeNull();
  });

  it("a round made by hand after a round-robin schedule: that round alone, latest first", () => {
    const rounds = [...schedule, r("r3", "PAIRED", { pairings: [{ isManual: true }] })];
    const plan = planRoundDeletion({ type: "ROUND_ROBIN", rrMode: "standard" }, { id: "r3" }, rounds);
    expect(plan.policy).toEqual({ scope: "single", latestOnly: true, revokesFideMode: false });
    expect(plan.scheduleBlock).toBeNull();
    expect(plan.roundsWithResults).toBe(1);
  });

  it("a mixed tournament: the round's own system judges it", () => {
    const rounds = [r("r1", "COMPLETED", { stageId: "s1" }), r("r2", "COMPLETED", { stageId: "s2", pairingSystem: "KNOCKOUT" })];
    const plan = planRoundDeletion(
      { type: "ROUND_ROBIN", rrMode: "standard" },
      { id: "r2", pairingSystem: "KNOCKOUT" },
      rounds,
    );
    expect(plan.guardType).toBe("KNOCKOUT");
    expect(plan.policy).toEqual({ scope: "single", latestOnly: true, revokesFideMode: false });
  });

  it("a mixed tournament, a round system that is no tournament type: the tournament's type", () => {
    const rounds = [r("r1", "COMPLETED", { stageId: "s1" }), r("r2", "PAIRED", { stageId: "s2" })];
    const plan = planRoundDeletion({ type: "WAM", rrMode: null }, { id: "r2", pairingSystem: "WAM_GROUP" }, rounds);
    expect(plan.guardType).toBe("WAM");
  });

  it("not mixed: the round's system is ignored", () => {
    const plan = planRoundDeletion({ type: "SWISS", rrMode: null }, { id: "r2", pairingSystem: "KNOCKOUT" }, null);
    expect(plan.guardType).toBe("SWISS");
  });

  it("a missing tournament: the Swiss / knockout branch, no guard type", () => {
    expect(planRoundDeletion(null, { id: "r1" }, null)).toEqual({
      policy: roundDeletionPolicy(null, null),
      roundsWithResults: 0,
      guardType: undefined,
      laterStage: false,
      scheduleBlock: null,
    });
  });
});

describe("runRoundDeletionTx", () => {
  /**
   * A transaction double. `$queryRaw` answers the round lock with `locked`
   * (single: its status; package: the locked ids), the Tournament lock with
   * a row; `answers` the model reads. Every statement is logged.
   */
  function mockTx(
    locked: { status: RoundStatus } | { ids: string[] } | null,
    answers: Record<string, (arg: unknown) => unknown> = {},
  ) {
    const calls: string[] = [];
    const tx = new Proxy(
      {},
      {
        get: (_t, model: string) =>
          model === "$queryRaw"
            ? async (strings: TemplateStringsArray) => {
                const sql = strings.join("?").replace(/\s+/g, " ").trim();
                calls.push(sql);
                if (sql.includes('FROM "Tournament"')) return [{ type: "SWISS" }];
                if (locked === null) return [];
                return "ids" in locked ? locked.ids.map((id) => ({ id })) : [locked];
              }
            : new Proxy(
                {},
                {
                  get: (_m, method: string) => async (arg: unknown) => {
                    calls.push(`${model}.${method} ${JSON.stringify(arg)}`);
                    return answers[`${model}.${method}`]?.(arg);
                  },
                },
              ),
      },
    ) as unknown as Prisma.TransactionClient;
    return { tx, calls };
  }

  const ROUND_LOCK = 'SELECT "status" FROM "Round" WHERE "id" = ? FOR UPDATE';
  const ROUNDS_LOCK = 'SELECT "id" FROM "Round" WHERE "tournamentId" = ? ORDER BY "roundNumber" FOR UPDATE';
  const TOURNAMENT_LOCK = 'SELECT "type" FROM "Tournament" WHERE "id" = ? FOR NO KEY UPDATE';
  const LATEST = 'round.findFirst {"where":{"tournamentId":"t1","status":{"not":"PENDING"}},"orderBy":{"roundNumber":"desc"}}';

  const ONLINE_SINGLE = 'onlineGame.count {"where":{"roundId":"r2","status":{"in":["ACTIVE","PAUSED"]}}}';
  const ONLINE_PACKAGE = 'onlineGame.count {"where":{"tournamentId":"t1","status":{"in":["ACTIVE","PAUSED"]}}}';

  const single = planRoundDeletion({ type: "SWISS", rrMode: null }, { id: "r2" }, null);
  const pkg = planRoundDeletion({ type: "ROUND_ROBIN", rrMode: "standard" }, { id: "r2" }, [r("r1", "PAIRED"), r("r2", "PAIRED")]);
  const input = (plan: RoundDeletionPlan, over: Partial<Parameters<typeof runRoundDeletionTx>[1]> = {}) => ({
    tournamentId: "t1",
    roundId: "r2",
    roundNumber: 2,
    plan,
    tournament: { fideMode: "NONE" as const },
    fideModeRevoke: false,
    ...over,
  });

  it("single: locks, the latest-round re-read, the deletion", async () => {
    const m = mockTx({ status: "PAIRED" }, { "round.findFirst": () => ({ roundNumber: 2 }), "round.count": () => 1 });
    expect(await runRoundDeletionTx(m.tx, input(single))).toEqual({ ok: true, lockedStatus: "PAIRED" });
    expect(m.calls).toEqual([
      ROUND_LOCK,
      TOURNAMENT_LOCK,
      LATEST,
      ONLINE_SINGLE,
      'round.delete {"where":{"id":"r2"}}',
      'round.count {"where":{"tournamentId":"t1","status":{"not":"PENDING"}}}',
    ]);
  });

  it("the round deleted meanwhile: ROUND_GONE, nothing else", async () => {
    const m = mockTx(null);
    expect(await runRoundDeletionTx(m.tx, input(single))).toEqual({ ok: false, code: "ROUND_GONE" });
    expect(m.calls).toEqual([ROUND_LOCK]);
  });

  it("a newer round committed meanwhile: NOT_DELETABLE, nothing deleted", async () => {
    const m = mockTx({ status: "PAIRED" }, { "round.findFirst": () => ({ roundNumber: 3 }) });
    expect(await runRoundDeletionTx(m.tx, input(single))).toEqual({
      ok: false,
      code: "NOT_DELETABLE",
      error: { code: "canOnlyDeleteLatestRound" },
    });
    expect(m.calls).toEqual([ROUND_LOCK, TOURNAMENT_LOCK, LATEST]);
  });

  it("the round completed meanwhile: NOT_DELETABLE before the latest-round read", async () => {
    const m = mockTx({ status: "COMPLETED" });
    expect(await runRoundDeletionTx(m.tx, input(single))).toEqual({
      ok: false,
      code: "NOT_DELETABLE",
      error: { code: "cannotDeleteCompletedRound" },
    });
    expect(m.calls).toEqual([ROUND_LOCK, TOURNAMENT_LOCK]);
  });

  it("FIDE mode, a result recorded meanwhile: the 409 FIDE_MODE_LOCKED is thrown, nothing deleted", async () => {
    const m = mockTx({ status: "IN_PROGRESS" }, { "round.findFirst": () => ({ roundNumber: 2 }), "pairing.count": () => 1 });
    await expect(
      runRoundDeletionTx(m.tx, input(single, { tournament: { fideMode: "ACTIVE" } })),
    ).rejects.toMatchObject({ status: 409, code: "FIDE_MODE_LOCKED" });
    expect(m.calls.at(-1)).toMatch(/^pairing\.count /);
  });

  it("FIDE mode with the break-glass accepted: no re-count", async () => {
    const m = mockTx({ status: "IN_PROGRESS" }, { "round.findFirst": () => ({ roundNumber: 2 }), "round.count": () => 0 });
    const out = await runRoundDeletionTx(m.tx, input(single, { tournament: { fideMode: "ACTIVE" }, fideModeRevoke: true }));
    expect(out).toEqual({ ok: true, lockedStatus: "IN_PROGRESS" });
    expect(m.calls.some((c) => c.startsWith("pairing.count"))).toBe(false);
    expect(m.calls.at(-1)).toBe('tournament.update {"where":{"id":"t1"},"data":{"status":"SETUP","completedAt":null}}');
  });

  it("package: every round locked, results entered meanwhile → the schedule block, nothing deleted", async () => {
    const m = mockTx({ ids: ["r1", "r2"] }, {
      "round.findUnique": () => ({ status: "PAIRED" }),
      "round.findMany": () => [{ id: "r1" }, { id: "r2" }],
    });
    expect(await runRoundDeletionTx(m.tx, input(pkg))).toEqual({
      ok: false,
      code: "BLOCKED",
      block: deleteScheduleBlock(2),
    });
    expect(m.calls).toEqual([
      ROUNDS_LOCK,
      TOURNAMENT_LOCK,
      'round.findUnique {"where":{"id":"r2"},"select":{"status":true}}',
      ONLINE_PACKAGE,
      'round.findMany {"where":{"tournamentId":"t1","status":{"in":["IN_PROGRESS","COMPLETED"]}},"select":{"id":true}}',
    ]);
  });

  it("package, no results: deletes every round", async () => {
    const m = mockTx({ ids: ["r1", "r2"] }, { "round.findUnique": () => ({ status: "PAIRED" }), "round.findMany": () => [] });
    expect(await runRoundDeletionTx(m.tx, input(pkg))).toEqual({ ok: true, lockedStatus: "PAIRED" });
    expect(m.calls.slice(-2)).toEqual([
      'round.deleteMany {"where":{"tournamentId":"t1"}}',
      'tournament.update {"where":{"id":"t1"},"data":{"status":"SETUP","completedAt":null}}',
    ]);
  });

  it("online play: a game running or paused under the lock → ONLINE_GAMES_RUNNING, nothing deleted", async () => {
    const m = mockTx({ status: "PAIRED" }, { "round.findFirst": () => ({ roundNumber: 2 }), "onlineGame.count": () => 2 });
    expect(await runRoundDeletionTx(m.tx, input(single))).toEqual({
      ok: false,
      code: "BLOCKED",
      block: onlineGamesRunningBlock(2),
    });
    expect(m.calls).toEqual([ROUND_LOCK, TOURNAMENT_LOCK, LATEST, ONLINE_SINGLE]);

    const p = mockTx({ ids: ["r1", "r2"] }, { "round.findUnique": () => ({ status: "PAIRED" }), "onlineGame.count": () => 1 });
    expect(await runRoundDeletionTx(p.tx, input(pkg))).toMatchObject({ ok: false, code: "BLOCKED", block: { code: "ONLINE_GAMES_RUNNING" } });
    expect(p.calls.at(-1)).toBe(ONLINE_PACKAGE);
  });

  it("package, the schedule block already accepted: no re-check", async () => {
    const accepted = { ...pkg, scheduleBlock: deleteScheduleBlock(1) };
    const m = mockTx({ ids: ["r1", "r2"] }, { "round.findUnique": () => ({ status: "COMPLETED" }) });
    expect(await runRoundDeletionTx(m.tx, input(accepted))).toEqual({ ok: true, lockedStatus: "COMPLETED" });
    expect(m.calls.some((c) => c.startsWith("round.findMany"))).toBe(false);
  });
});
