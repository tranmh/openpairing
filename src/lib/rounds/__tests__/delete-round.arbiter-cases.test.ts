/**
 * Arbiter cases: deleting a round, in all seven tournament types — which
 * deletion a type performs (`roundDeletionPolicy`), which round may go
 * (`checkRoundDeletable`), the facts and the plan (`describeRoundsForDeletion`,
 * `planRoundDeletion`) and the transaction (`runRoundDeletionTx`) on an
 * in-memory tournament. Expectations follow the policy table documented in
 * src/lib/rounds/delete-round.ts and docs/plans/arbiter-flexibility.md
 * (Phase 2: the round made by hand after a schedule; Phase 3: mixed rounds).
 */
import { describe, expect, it, vi } from "vitest";
import type { GameResult, RoundStatus, TournamentType } from "@/generated/prisma/client";
import { ApiError } from "@/lib/api-error";
import {
  checkRoundDeletable,
  countRecordedResults,
  describeRoundsForDeletion,
  planRoundDeletion,
  roundDeletionPolicy,
  runRoundDeletionTx,
  type RoundDeletionContext,
  type RoundDeletionPolicy,
  type RoundForDeletion,
} from "../delete-round";
import { addGame, addMatch, addRound, fakeTx, statusOf, world, type FWorld } from "@/lib/results/__tests__/arbiter-fake-tx";

const SINGLE_LATEST: RoundDeletionPolicy = { scope: "single", latestOnly: true, revokesFideMode: false };
const SINGLE_LATEST_FIDE: RoundDeletionPolicy = { scope: "single", latestOnly: true, revokesFideMode: true };
const SINGLE_ANY: RoundDeletionPolicy = { scope: "single", latestOnly: false, revokesFideMode: false };
const PACKAGE: RoundDeletionPolicy = { scope: "package", latestOnly: false, revokesFideMode: false };

describe("roundDeletionPolicy — what each type deletes", () => {
  it.each<[TournamentType | null, string | null, RoundDeletionContext, RoundDeletionPolicy]>([
    ["SWISS", null, {}, SINGLE_LATEST_FIDE],
    ["KNOCKOUT", null, {}, SINGLE_LATEST_FIDE],
    ["KNOCKOUT_TEAM", null, {}, SINGLE_LATEST_FIDE],
    ["SWISS_TEAM", null, {}, SINGLE_LATEST],
    ["ROUND_ROBIN", null, {}, PACKAGE], // rrMode unset = standard
    ["ROUND_ROBIN", "standard", {}, PACKAGE],
    ["ROUND_ROBIN", "manual", {}, SINGLE_ANY],
    ["RR_TEAM", "standard", {}, PACKAGE],
    ["RR_TEAM", "manual", {}, SINGLE_ANY],
    ["WAM", null, {}, PACKAGE],
    ["WAM", "manual", {}, PACKAGE], // WAM ignores rrMode
    [null, null, {}, SINGLE_LATEST_FIDE], // tournament row missing
    // the round made by hand after the schedule goes on its own, latest first
    ["ROUND_ROBIN", "standard", { handMade: true }, SINGLE_LATEST],
    ["RR_TEAM", null, { handMade: true }, SINGLE_LATEST],
    ["WAM", null, { handMade: true }, SINGLE_LATEST],
    ["ROUND_ROBIN", "manual", { handMade: true }, SINGLE_ANY], // already single, any round
    // a mixed tournament (stages, or a conversion): one round, latest first
    ["ROUND_ROBIN", "standard", { mixed: true }, SINGLE_LATEST],
    ["ROUND_ROBIN", "manual", { mixed: true }, SINGLE_LATEST],
    ["RR_TEAM", "manual", { mixed: true }, SINGLE_LATEST],
    ["WAM", null, { mixed: true, handMade: true }, SINGLE_LATEST],
    // the context never changes the other types
    ["SWISS", null, { mixed: true, handMade: true }, SINGLE_LATEST_FIDE],
    ["KNOCKOUT", null, { handMade: true }, SINGLE_LATEST_FIDE],
    ["SWISS_TEAM", null, { mixed: true }, SINGLE_LATEST],
  ])("%s rrMode=%s context=%j", (type, rrMode, context, expected) => {
    expect(roundDeletionPolicy(type, rrMode, context)).toEqual(expected);
  });
});

describe("checkRoundDeletable — which round the arbiter may delete", () => {
  // Round 3 of 4 is "earlier", round 4 is the latest non-PENDING round.
  it.each<[TournamentType | null, RoundStatus, number, boolean, string | null]>([
    ["SWISS", "PAIRED", 4, true, null],
    ["SWISS", "IN_PROGRESS", 4, true, null],
    ["SWISS", "COMPLETED", 4, true, "cannotDeleteCompletedRound"],
    ["SWISS", "PAIRED", 3, true, "canOnlyDeleteLatestRound"],
    ["SWISS", "COMPLETED", 3, true, "cannotDeleteCompletedRound"], // completed answers first
    ["KNOCKOUT", "IN_PROGRESS", 3, true, "canOnlyDeleteLatestRound"],
    ["KNOCKOUT", "COMPLETED", 4, true, "cannotDeleteCompletedRound"],
    ["KNOCKOUT_TEAM", "COMPLETED", 4, true, "cannotDeleteCompletedRound"],
    ["KNOCKOUT_TEAM", "PAIRED", 4, true, null],
    ["SWISS_TEAM", "COMPLETED", 4, true, "cannotDeleteCompletedRound"],
    ["SWISS_TEAM", "COMPLETED", 3, true, "canOnlyDeleteLatestRound"], // latest-round check first for team Swiss
    ["SWISS_TEAM", "IN_PROGRESS", 4, true, null],
    ["ROUND_ROBIN", "COMPLETED", 4, false, null],
    ["ROUND_ROBIN", "COMPLETED", 1, false, null], // manual round robin: a round in the middle
    ["RR_TEAM", "COMPLETED", 2, false, null],
    ["WAM", "COMPLETED", 3, false, null],
    ["ROUND_ROBIN", "COMPLETED", 3, true, "canOnlyDeleteLatestRound"], // mixed: latest first
    [null, "COMPLETED", 4, true, "cannotDeleteCompletedRound"],
  ])("%s %s round %i (latestOnly %s) → %s", async (type, status, roundNumber, latestOnly, expected) => {
    const loadLatest = vi.fn(async () => ({ roundNumber: 4 }));
    const out = await checkRoundDeletable({ type, status, roundNumber, latestOnly }, loadLatest);
    expect(out).toEqual(expected ? { code: expected } : null);
  });

  it("a completed knockout round is refused before the latest round is even looked up", async () => {
    const loadLatest = vi.fn(async () => ({ roundNumber: 9 }));
    await checkRoundDeletable({ type: "KNOCKOUT", status: "COMPLETED", roundNumber: 2, latestOnly: true }, loadLatest);
    expect(loadLatest).not.toHaveBeenCalled();
  });

  it("a type that may delete any round never looks the latest round up", async () => {
    const loadLatest = vi.fn(async () => ({ roundNumber: 9 }));
    await checkRoundDeletable({ type: "ROUND_ROBIN", status: "PAIRED", roundNumber: 2, latestOnly: false }, loadLatest);
    expect(loadLatest).not.toHaveBeenCalled();
  });

  it("no non-PENDING round found (only placeholders): nothing to compare, allowed", async () => {
    expect(
      await checkRoundDeletable({ type: "SWISS", status: "PAIRED", roundNumber: 1, latestOnly: true }, async () => null),
    ).toBeNull();
  });
});

const rfd = (id: string, status: RoundStatus, over: Partial<RoundForDeletion> = {}): RoundForDeletion => ({
  id,
  status,
  stageId: "s0",
  pairingSystem: null,
  pairings: [{ isManual: false }],
  teamPairings: [],
  ...over,
});

describe("describeRoundsForDeletion — the facts behind the policy", () => {
  it.each<[string, RoundForDeletion[], string, string | null, Partial<ReturnType<typeof describeRoundsForDeletion>>]>([
    ["a schedule round", [rfd("r1", "COMPLETED"), rfd("r2", "PAIRED")], "r2", "ROUND_ROBIN", { handMade: false, mixed: false, rounds: 2, roundsWithResults: 1 }],
    ["an extra round without games yet", [rfd("r1", "COMPLETED"), rfd("r2", "PAIRED", { pairings: [] })], "r2", "ROUND_ROBIN", { handMade: true }],
    ["an extra round placed fully by hand", [rfd("r2", "PAIRED", { pairings: [{ isManual: true }, { isManual: true }] })], "r2", "ROUND_ROBIN", { handMade: true }],
    ["one game edited by hand in a schedule round", [rfd("r2", "PAIRED", { pairings: [{ isManual: true }, { isManual: false }] })], "r2", "ROUND_ROBIN", { handMade: false }],
    ["team matches all by hand", [rfd("r2", "PAIRED", { pairings: [], teamPairings: [{ isManual: true }] })], "r2", "RR_TEAM", { handMade: true }],
    ["an unknown round id", [rfd("r1", "COMPLETED")], "zz", "ROUND_ROBIN", { handMade: false }],
    ["rounds of two stages", [rfd("r1", "COMPLETED"), rfd("r2", "PAIRED", { stageId: "s1" })], "r2", "WAM", { mixed: true }],
    ["a round stamped with another system", [rfd("r1", "COMPLETED", { pairingSystem: "SWISS" }), rfd("r2", "PAIRED", { pairingSystem: "ROUND_ROBIN" })], "r2", "ROUND_ROBIN", { mixed: true }],
    ["unstamped rounds never count as another system", [rfd("r1", "COMPLETED"), rfd("r2", "PAIRED", { pairingSystem: "ROUND_ROBIN" })], "r2", "ROUND_ROBIN", { mixed: false }],
    ["placeholders are not played rounds", [rfd("r1", "COMPLETED"), rfd("r2", "PENDING", { pairings: [] }), rfd("r3", "PENDING", { pairings: [] })], "r1", "ROUND_ROBIN", { rounds: 1, roundsWithResults: 1 }],
    ["no rounds at all", [], "r1", "ROUND_ROBIN", { handMade: false, mixed: false, rounds: 0, roundsWithResults: 0 }],
  ])("%s", (_l, rounds, id, system, expected) => {
    expect(describeRoundsForDeletion(rounds, id, system)).toMatchObject(expected);
  });
});

describe("planRoundDeletion", () => {
  const rr = { type: "ROUND_ROBIN" as TournamentType, rrMode: "standard" };

  it("a 5-round schedule with 3 rounds played: the whole package, the arbiter must accept the loss of 3 rounds", () => {
    const rounds = [1, 2, 3, 4, 5].map((n) => rfd(`r${n}`, n <= 3 ? "COMPLETED" : "PAIRED"));
    const plan = planRoundDeletion(rr, { id: "r5" }, rounds);
    expect(plan.policy).toEqual(PACKAGE);
    expect(plan.scheduleBlock).toMatchObject({ code: "DELETE_SCHEDULE_WITH_RESULTS", params: { played: 3, laterStage: "no" } });
  });

  it("a schedule paired but not started: the package goes without a block", () => {
    const rounds = [1, 2, 3].map((n) => rfd(`r${n}`, "PAIRED"));
    expect(planRoundDeletion(rr, { id: "r1" }, rounds).scheduleBlock).toBeNull();
  });

  it("the stage after the schedule is named in the block", () => {
    const plan = planRoundDeletion(rr, { id: "r1" }, [rfd("r1", "IN_PROGRESS")], { laterStage: true });
    expect(plan.scheduleBlock?.params).toEqual({ played: 1, laterStage: "yes" });
  });

  it("the extra round made by hand after a played schedule goes alone: no block", () => {
    const rounds = [rfd("r1", "COMPLETED"), rfd("r2", "COMPLETED"), rfd("r3", "PAIRED", { pairings: [{ isManual: true }] })];
    const plan = planRoundDeletion(rr, { id: "r3" }, rounds);
    expect(plan.policy).toEqual(SINGLE_LATEST);
    expect(plan.scheduleBlock).toBeNull();
    expect(plan.roundsWithResults).toBe(2);
  });

  it("a knockout stage after a WAM: its round is guarded as a knockout round", () => {
    const rounds = [rfd("r1", "COMPLETED"), rfd("r2", "COMPLETED", { stageId: "s1", pairingSystem: "KNOCKOUT" })];
    const plan = planRoundDeletion({ type: "WAM", rrMode: null }, { id: "r2", pairingSystem: "KNOCKOUT" }, rounds);
    expect(plan.guardType).toBe("KNOCKOUT");
    expect(plan.policy).toEqual(SINGLE_LATEST);
  });

  it("a placement bracket after a round robin: its completed round stays guarded as a bracket round", async () => {
    const rounds = [rfd("r1", "COMPLETED"), rfd("r2", "COMPLETED", { stageId: "s1", pairingSystem: "PLACEMENT_BRACKET" })];
    const plan = planRoundDeletion(rr, { id: "r2", pairingSystem: "PLACEMENT_BRACKET" }, rounds);
    const err = await checkRoundDeletable(
      { type: plan.guardType, status: "COMPLETED", roundNumber: 2, latestOnly: plan.policy.latestOnly },
      async () => ({ roundNumber: 2 }),
    );
    expect(err).toEqual({ code: "cannotDeleteCompletedRound" });
  });

  it("an unmixed tournament keeps its own type as the guard type, whatever the round is stamped", () => {
    const plan = planRoundDeletion(rr, { id: "r1", pairingSystem: "ROUND_ROBIN" }, [rfd("r1", "PAIRED", { pairingSystem: "ROUND_ROBIN" })]);
    expect(plan.guardType).toBe("ROUND_ROBIN");
  });

  it.each<TournamentType>(["SWISS", "SWISS_TEAM", "KNOCKOUT", "KNOCKOUT_TEAM"])(
    "%s reads no rounds: single, no schedule block",
    (type) => {
      const plan = planRoundDeletion({ type, rrMode: null }, { id: "r1" }, null);
      expect(plan.policy.scope).toBe("single");
      expect(plan.scheduleBlock).toBeNull();
      expect(plan.roundsWithResults).toBe(0);
    },
  );
});

// ── The transaction on an in-memory tournament ──────────────────────────────

function swiss(rounds: { status: RoundStatus; results?: GameResult[] }[], type: TournamentType = "SWISS"): FWorld {
  const w = world(type);
  rounds.forEach((spec, i) => {
    const r = addRound(w, i + 1, { status: spec.status });
    (spec.results ?? ["NOT_PLAYED"]).forEach((res, j) =>
      addGame(w, r, `r${i + 1}g${j}`, `W${j}`, res === "BYE" || res === "HALF_POINT_BYE" || res === "ZERO_POINT_BYE" ? null : `B${j}`, { result: res }),
    );
  });
  return w;
}

async function del(
  w: FWorld,
  roundNumber: number,
  opts: { fide?: boolean; revoke?: boolean; rrMode?: string | null; accept?: boolean; laterStage?: boolean } = {},
) {
  const round = w.rounds.find((r) => r.roundNumber === roundNumber) ?? { id: "gone", pairingSystem: null };
  const plan = planRoundDeletion({ type: w.tournament.type, rrMode: opts.rrMode ?? null }, round, null, { laterStage: opts.laterStage });
  const planWithAck = opts.accept ? { ...plan, scheduleBlock: plan.scheduleBlock ?? { code: "DELETE_SCHEDULE_WITH_RESULTS" } as never } : plan;
  return runRoundDeletionTx(fakeTx(w), {
    tournamentId: w.tournament.id,
    roundId: round.id,
    roundNumber,
    plan: planWithAck,
    tournament: { fideMode: opts.fide ? "ACTIVE" : "INACTIVE" } as never,
    fideModeRevoke: opts.revoke ?? false,
  });
}

describe("runRoundDeletionTx — Swiss, knockout, team Swiss (one round, latest first)", () => {
  it("the latest round under way goes with its games; the earlier round stays", async () => {
    const w = swiss([{ status: "COMPLETED", results: ["DRAW"] }, { status: "IN_PROGRESS", results: ["WHITE_WIN", "NOT_PLAYED"] }]);
    expect(await del(w, 2)).toEqual({ ok: true, lockedStatus: "IN_PROGRESS" });
    expect(w.rounds.map((r) => r.roundNumber)).toEqual([1]);
    expect(w.games.map((g) => g.id)).toEqual(["r1g0"]);
    expect(w.tournament.status).toBe("IN_PROGRESS");
  });

  it("deleting the only round puts the tournament back to SETUP and clears its completion stamp", async () => {
    const w = swiss([{ status: "PAIRED" }]);
    w.tournament.completedAt = new Date(0);
    expect(await del(w, 1)).toMatchObject({ ok: true });
    expect(w.rounds).toEqual([]);
    expect(w.tournament).toMatchObject({ status: "SETUP", completedAt: null });
  });

  it("an earlier round is refused; nothing deleted", async () => {
    const w = swiss([{ status: "IN_PROGRESS" }, { status: "PAIRED" }]);
    expect(await del(w, 1)).toEqual({ ok: false, code: "NOT_DELETABLE", error: { code: "canOnlyDeleteLatestRound" } });
    expect(w.rounds).toHaveLength(2);
  });

  // Decision D7-6: no paired round left = SETUP, as after deleting the only
  // round; the placeholder (with the arbiter's exclusions) is kept.
  it("the latest real round is deletable while a PENDING placeholder follows it; the tournament goes back to SETUP", async () => {
    const w = swiss([{ status: "PAIRED" }, { status: "PENDING" }]);
    expect(await del(w, 1)).toMatchObject({ ok: true });
    expect(w.rounds.map((r) => r.status)).toEqual(["PENDING"]);
    expect(w.tournament.status).toBe("SETUP");
    expect(w.tournament.completedAt).toBeNull();
  });

  it("deleting round 2 with round 1 still paired and a round-3 placeholder keeps the tournament as it is", async () => {
    const w = swiss([{ status: "COMPLETED", results: ["DRAW"] }, { status: "PAIRED" }, { status: "PENDING" }]);
    expect(await del(w, 2)).toMatchObject({ ok: true });
    expect(w.tournament.status).toBe("IN_PROGRESS");
    expect(w.log).not.toContain("tournament.update:SETUP");
  });

  it.each<TournamentType>(["SWISS", "KNOCKOUT", "KNOCKOUT_TEAM", "SWISS_TEAM"])(
    "%s: a COMPLETED latest round must be reopened before it can be deleted",
    async (type) => {
      const w = swiss([{ status: "COMPLETED", results: ["DRAW"] }], type);
      expect(await del(w, 1)).toEqual({ ok: false, code: "NOT_DELETABLE", error: { code: "cannotDeleteCompletedRound" } });
      expect(w.rounds).toHaveLength(1);
    },
  );

  it("a round deleted by someone else meanwhile answers ROUND_GONE and writes nothing", async () => {
    const w = swiss([{ status: "PAIRED" }]);
    expect(await del(w, 7)).toEqual({ ok: false, code: "ROUND_GONE" });
    expect(w.log).not.toContain("lock:Tournament");
  });

  it("lock order: the round first, then the Tournament row", async () => {
    const w = swiss([{ status: "PAIRED" }]);
    await del(w, 1);
    expect(w.log.slice(0, 2)).toEqual(["lock:Round", "lock:Tournament"]);
  });
});

describe("runRoundDeletionTx — FIDE mode", () => {
  it("a recorded result locks the deletion (409 FIDE mode)", async () => {
    const w = swiss([{ status: "IN_PROGRESS", results: ["DRAW", "NOT_PLAYED"] }]);
    await expect(del(w, 1, { fide: true })).rejects.toBeInstanceOf(ApiError);
    expect(w.rounds).toHaveLength(1);
  });

  it.each<GameResult[]>([["NOT_PLAYED"], ["BYE", "NOT_PLAYED"], ["HALF_POINT_BYE", "ZERO_POINT_BYE", "NOT_PLAYED"]])(
    "only byes and open games (%j) are not recorded results: deleted",
    async (...results) => {
      const w = swiss([{ status: "PAIRED", results }]);
      expect(await del(w, 1, { fide: true })).toMatchObject({ ok: true });
    },
  );

  it.each<GameResult>(["WHITE_WIN", "DOUBLE_FORFEIT", "DRAW_FORFEIT", "BLACK_WIN_FORFEIT"])(
    "a %s counts as a recorded result",
    async (res) => {
      const w = swiss([{ status: "IN_PROGRESS", results: [res] }]);
      expect(await countRecordedResults(fakeTx(w), "r1")).toBe(1);
    },
  );

  it("with the break-glass accepted the round goes", async () => {
    const w = swiss([{ status: "IN_PROGRESS", results: ["DRAW"] }]);
    expect(await del(w, 1, { fide: true, revoke: true })).toMatchObject({ ok: true });
  });
});

describe("runRoundDeletionTx — round robin / WAM schedules", () => {
  function rrWorld(type: TournamentType, statuses: RoundStatus[]) {
    const w = world(type);
    statuses.forEach((s, i) => {
      const r = addRound(w, i + 1, { status: s });
      if (type === "RR_TEAM") addMatch(w, r, `m${i + 1}`, "T1", "T2", 2);
      else addGame(w, r, `g${i + 1}`, "P1", "P2", { result: s === "PAIRED" ? "NOT_PLAYED" : "DRAW" });
    });
    return w;
  }

  it.each<TournamentType>(["ROUND_ROBIN", "RR_TEAM", "WAM"])(
    "%s: deleting any round of an unplayed schedule removes the whole schedule",
    async (type) => {
      const w = rrWorld(type, ["PAIRED", "PAIRED", "PAIRED"]);
      expect(await del(w, 2)).toMatchObject({ ok: true });
      expect(w.rounds).toEqual([]);
      expect(w.teamPairings).toEqual([]);
      expect(w.tournament.status).toBe("SETUP");
    },
  );

  it("results entered after the plan was made: blocked under the lock, nothing deleted", async () => {
    const w = rrWorld("ROUND_ROBIN", ["PAIRED", "PAIRED"]);
    const plan = planRoundDeletion({ type: "ROUND_ROBIN", rrMode: null }, w.rounds[0], null);
    w.rounds[0].status = "COMPLETED";
    w.rounds[1].status = "IN_PROGRESS";
    const out = await runRoundDeletionTx(fakeTx(w), {
      tournamentId: "t1",
      roundId: "r1",
      roundNumber: 1,
      plan,
      tournament: null,
      fideModeRevoke: false,
    });
    expect(out).toMatchObject({ ok: false, code: "BLOCKED", block: { code: "DELETE_SCHEDULE_WITH_RESULTS", params: { played: 2 } } });
    expect(w.rounds).toHaveLength(2);
  });

  it("a played schedule whose loss the arbiter accepted goes, completed rounds included", async () => {
    const w = rrWorld("WAM", ["COMPLETED", "COMPLETED", "IN_PROGRESS"]);
    expect(await del(w, 1, { accept: true })).toMatchObject({ ok: true, lockedStatus: "COMPLETED" });
    expect(w.rounds).toEqual([]);
    expect(w.log.filter((s) => s.startsWith("lock:"))).toEqual(["lock:Rounds", "lock:Tournament"]);
  });

  it("a manual round robin deletes a completed round in the middle; the others stay", async () => {
    const w = rrWorld("RR_TEAM", ["COMPLETED", "COMPLETED", "PAIRED"]);
    expect(await del(w, 2, { rrMode: "manual" })).toMatchObject({ ok: true });
    expect(w.rounds.map((r) => r.roundNumber)).toEqual([1, 3]);
    expect(w.teamPairings.map((tp) => tp.id)).toEqual(["m1", "m3"]);
    expect(statusOf(w, 1)).toBe("COMPLETED");
    expect(w.tournament.status).toBe("IN_PROGRESS");
  });
});
