/**
 * `persistGeneratedRound` (persist-round.ts): the one order of the
 * round-creating transaction's steps (P S G R O T M W C, then the response
 * read, the notification and the audit) with each option value. The
 * generators' own write logs are pinned by persist-characterization/.
 */
import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 })),
  },
}));
vi.mock("@/lib/db", async () =>
  (await import("@/app/api/tournaments/[id]/__tests__/helpers/tx-recorder")).recordingDbModule(),
);
vi.mock("@/lib/pairing/round-generation/overrides", async () => {
  const { recorder } = await import("@/app/api/tournaments/[id]/__tests__/helpers/tx-recorder");
  return { writeAcceptedOverrides: vi.fn(async () => recorder.record("writeAcceptedOverrides")) };
});
vi.mock("@/lib/stages/stage-status", async () => {
  const { recorder } = await import("@/app/api/tournaments/[id]/__tests__/helpers/tx-recorder");
  return {
    markStageActive: vi.fn(async (_tx: unknown, _target: unknown, _stage: unknown, planned?: number) =>
      recorder.record("markStageActive", planned === undefined ? [] : [planned]),
    ),
  };
});
vi.mock("@/lib/chess960", async () => {
  const { recorder } = await import("@/app/api/tournaments/[id]/__tests__/helpers/tx-recorder");
  return { stampChess960Positions: vi.fn(async (_tx: unknown, _t: unknown, ids: string[]) => recorder.record("stamp", [ids])) };
});
vi.mock("@/lib/pairing/round-generation/notify", async () => {
  const { recorder } = await import("@/app/api/tournaments/[id]/__tests__/helpers/tx-recorder");
  return {
    fireRoundPublished: vi.fn((id: string) => recorder.record("fireRoundPublished", [id])),
    fireRoundPublishedForList: vi.fn((rounds: { id: string }[], options?: { schedule?: boolean }) =>
      recorder.record("fireRoundPublishedForList", options ? [rounds.map((r) => r.id), options] : [rounds.map((r) => r.id)]),
    ),
    auditRoundGenerated: vi.fn(async (...args: unknown[]) =>
      recorder.record(`auditRoundGenerated(${args.length} args)`, [args[2], args[3], args[4]]),
    ),
  };
});

import { recorder } from "@/app/api/tournaments/[id]/__tests__/helpers/tx-recorder";
import type { RoundGenerationContext } from "../context";
import { plannedRound, type PlannedRound } from "../plan";
import {
  persistGeneratedRound,
  placeholderGoneAnswer,
  type PersistRoundOptions,
} from "../persist-round";
import { RoundAlreadyCreatedError } from "../round-already-created";
import { ROUND_WRITE_TX } from "@/lib/tx-policy";

const OVERRIDE = { criterion: "NATIONAL_RATING" } as unknown as RoundGenerationContext["startingOrderOverride"];

function ctx(overrides: { status?: string; nextRoundNumber?: number } = {}): RoundGenerationContext {
  return {
    id: "t1",
    session: { user: { id: "u1" } },
    tournament: { id: "t1", type: "SWISS", status: overrides.status ?? "SETUP" },
    activeStage: { id: "s1", pairingSystem: "SWISS" },
    nextRoundNumber: overrides.nextRoundNumber ?? 1,
    startingOrderOverride: OVERRIDE,
    participantIds: null,
    withdrawnParticipantIds: [],
    predecessorRoundId: null,
    acceptedOverrides: [],
    t: { tApi: (key: string) => `tApi.${key}` },
  } as unknown as RoundGenerationContext;
}

const R = (n: number): PlannedRound =>
  plannedRound(n, {}, [{ boardNumber: 1, whitePlayerId: "p1", blackPlayerId: "p2", result: "NOT_PLAYED" }]);

const BASE: PersistRoundOptions<undefined> = {
  placeholder: { kind: "discardLeftover" },
  tournamentStep: { kind: "none" },
  recheckWithdrawn: "none",
  publish: "none",
  audit: "none",
};

/** Statement names only (arguments dropped), the transaction markers kept. */
function steps(): string[] {
  return recorder.log.map((line) => line.split(" ")[0]);
}

let roundSeq = 0;

beforeEach(() => {
  recorder.reset();
  roundSeq = 0;
  recorder.on("tx.round.create", (args) => ({ id: `r${++roundSeq}`, ...(args as { data: object }).data }));
  recorder.on("tx.round.update", (args) => ({
    id: (args as { where: { id: string } }).where.id,
    roundNumber: 2,
    ...(args as { data: object }).data,
  }));
  recorder.on("tx.$queryRaw", () => [{ status: "PENDING" }]);
});

describe("persistGeneratedRound: the canonical order", () => {
  test("every step present runs in the order P S G R O T M W C, then L Pub Aud", async () => {
    const result = await persistGeneratedRound(ctx(), [R(1)], {
      placeholder: { kind: "discardLeftover" },
      beforeRounds: async () => recorder.record("beforeRounds"),
      tournamentStep: { kind: "start" },
      stageRounds: 7,
      recheckWithdrawn: "players",
      load: async (rounds) => {
        recorder.record("load", [rounds.map((r) => r.id)]);
        return "loaded";
      },
      publish: "all",
      audit: { meta: { mode: "x" }, startingOrder: true },
    });
    expect(steps()).toEqual([
      "db.$transaction:begin",
      "tx.round.deleteMany",
      "tx.$executeRaw",
      "beforeRounds",
      "tx.round.create",
      "tx.pairing.createMany",
      "writeAcceptedOverrides",
      "tx.tournament.update",
      "markStageActive",
      "tx.pairing.count",
      "stamp",
      "db.$transaction:commit",
      "load",
      "fireRoundPublished",
      "auditRoundGenerated(5",
    ]);
    expect(recorder.log).toContain('markStageActive [7]');
    expect(result).toMatchObject({ status: "created", loaded: "loaded" });
  });

  test("the bare minimum: leftover discard, snapshot only on round 1, overrides, markStageActive, stamp", async () => {
    await persistGeneratedRound(ctx({ nextRoundNumber: 3, status: "IN_PROGRESS" }), [R(3)], BASE);
    expect(steps()).toEqual([
      "db.$transaction:begin",
      "tx.round.deleteMany",
      "tx.round.create",
      "tx.pairing.createMany",
      "writeAcceptedOverrides",
      "markStageActive",
      "stamp",
      "db.$transaction:commit",
    ]);
    expect(recorder.log).toContain("markStageActive");
  });

  test("one interactive transaction with the round-write limits (ROUND_WRITE_TX)", async () => {
    await persistGeneratedRound(ctx(), [R(1)], BASE);
    expect(recorder.transactionOptions).toEqual([ROUND_WRITE_TX]);
  });

  test("several planned rounds: created and written one after the other, all stamped", async () => {
    const result = await persistGeneratedRound(ctx({ nextRoundNumber: 2 }), [R(2), R(3)], BASE);
    expect(steps().filter((s) => s.startsWith("tx.round") || s.startsWith("tx.pairing"))).toEqual([
      "tx.round.deleteMany",
      "tx.round.create",
      "tx.pairing.createMany",
      "tx.round.create",
      "tx.pairing.createMany",
    ]);
    expect(recorder.log).toContain('stamp [["r1","r2"]]');
    expect(result.status === "created" && result.rounds.map((r) => r.id)).toEqual(["r1", "r2"]);
  });
});

describe("placeholder", () => {
  test("discardLeftover: deleteMany of the PENDING round of the planned number, first, before the snapshot", async () => {
    await persistGeneratedRound(ctx(), [R(1)], BASE);
    expect(recorder.log[1]).toBe(
      'tx.round.deleteMany {"where":{"roundNumber":1,"status":"PENDING","tournamentId":"t1"}}',
    );
    expect(steps()[2]).toBe("tx.$executeRaw");
  });

  test("discardLeftover over a schedule: the PENDING rounds of every planned number", async () => {
    await persistGeneratedRound(ctx({ nextRoundNumber: 4, status: "IN_PROGRESS" }), [R(4), R(5), R(6)], BASE);
    expect(recorder.log[1]).toBe(
      'tx.round.deleteMany {"where":{"roundNumber":{"in":[4,5,6]},"status":"PENDING","tournamentId":"t1"}}',
    );
    expect(steps()[2]).toBe("tx.round.create");
  });

  test("lockOrDiscard without a read placeholder: deleteMany, then a new round", async () => {
    await persistGeneratedRound(ctx(), [R(1)], {
      ...BASE,
      placeholder: { kind: "lockOrDiscard", id: null, clear: "pairings" },
    });
    expect(steps().slice(1, 4)).toEqual(["tx.round.deleteMany", "tx.$executeRaw", "tx.round.create"]);
    expect(recorder.log[1]).toBe(
      'tx.round.deleteMany {"where":{"roundNumber":1,"status":"PENDING","tournamentId":"t1"}}',
    );
  });

  test("lockOrDiscard, clear pairings: lock first, then the reused row (pairings dropped)", async () => {
    await persistGeneratedRound(ctx({ nextRoundNumber: 2 }), [R(2)], {
      ...BASE,
      placeholder: { kind: "lockOrDiscard", id: "ph", clear: "pairings" },
    });
    expect(steps().slice(0, 5)).toEqual([
      "db.$transaction:begin",
      "tx.$queryRaw",
      "tx.pairing.deleteMany",
      "tx.round.update",
      "tx.pairing.createMany",
    ]);
    expect(recorder.log).toContain(
      'tx.round.update {"data":{"pairingSystem":"SWISS","stageId":"s1","status":"PAIRED"},"where":{"id":"ph"}}',
    );
  });

  test("lockOrDiscard, clear pairings and team pairings: both deleted, the plan's columns set", async () => {
    await persistGeneratedRound(
      ctx({ nextRoundNumber: 2 }),
      [plannedRound(2, { koBracketType: "WINNER", koRoundIndex: 1 })],
      { ...BASE, placeholder: { kind: "lockOrDiscard", id: "ph", clear: "pairingsAndTeamPairings" } },
    );
    expect(steps().slice(1, 5)).toEqual([
      "tx.$queryRaw",
      "tx.pairing.deleteMany",
      "tx.teamPairing.deleteMany",
      "tx.round.update",
    ]);
    expect(recorder.log).toContain(
      'tx.round.update {"data":{"koBracketType":"WINNER","koRoundIndex":1,"pairingSystem":"SWISS","stageId":"s1","status":"PAIRED"},"where":{"id":"ph"}}',
    );
  });

  test("a vanished placeholder: nothing written, placeholderGone (409 roundNotFound)", async () => {
    recorder.on("tx.$queryRaw", () => []);
    const result = await persistGeneratedRound(ctx({ nextRoundNumber: 2 }), [R(2)], {
      ...BASE,
      placeholder: { kind: "lockOrDiscard", id: "ph", clear: "pairings" },
      publish: "all",
    });
    expect(result).toEqual({ status: "placeholderGone" });
    expect(steps()).toEqual(["db.$transaction:begin", "tx.$queryRaw", "db.$transaction:commit"]);
    expect(placeholderGoneAnswer(ctx())).toEqual({ body: { error: "tApi.roundNotFound" }, status: 409 });
  });

  test("a placeholder a concurrent generation already paired: RoundAlreadyCreatedError, rolled back", async () => {
    recorder.on("tx.$queryRaw", () => [{ status: "PAIRED" }]);
    await expect(
      persistGeneratedRound(ctx({ nextRoundNumber: 2 }), [R(2)], {
        ...BASE,
        placeholder: { kind: "lockOrDiscard", id: "ph", clear: "pairings" },
      }),
    ).rejects.toBeInstanceOf(RoundAlreadyCreatedError);
    expect(steps().at(-1)).toBe("db.$transaction:rollback");
  });
});

describe("tournament step", () => {
  const update = () => recorder.log.filter((l) => l.startsWith("tx.tournament.update"));

  test("start from SETUP: status only", async () => {
    await persistGeneratedRound(ctx(), [R(1)], { ...BASE, tournamentStep: { kind: "start" } });
    expect(update()).toEqual(['tx.tournament.update {"data":{"status":"IN_PROGRESS"},"where":{"id":"t1"}}']);
  });

  test("start after SETUP without alsoSet: no statement", async () => {
    await persistGeneratedRound(ctx({ status: "IN_PROGRESS", nextRoundNumber: 2 }), [R(2)], {
      ...BASE,
      tournamentStep: { kind: "start" },
    });
    expect(update()).toEqual([]);
  });

  test("start with alsoSet: with the status from SETUP, alone afterwards", async () => {
    const step = { kind: "start", alsoSet: { koTotalRounds: 3 } } as const;
    await persistGeneratedRound(ctx(), [R(1)], { ...BASE, tournamentStep: step });
    expect(update()).toEqual([
      'tx.tournament.update {"data":{"koTotalRounds":3,"status":"IN_PROGRESS"},"where":{"id":"t1"}}',
    ]);
    recorder.log.length = 0;
    await persistGeneratedRound(ctx({ status: "IN_PROGRESS", nextRoundNumber: 2 }), [R(2)], {
      ...BASE,
      tournamentStep: step,
    });
    expect(update()).toEqual(['tx.tournament.update {"data":{"koTotalRounds":3},"where":{"id":"t1"}}']);
  });

  test("schedule: always, with the status, whatever the status was", async () => {
    await persistGeneratedRound(ctx({ status: "IN_PROGRESS", nextRoundNumber: 4 }), [R(4)], {
      ...BASE,
      tournamentStep: { kind: "schedule", set: { rounds: 6 } },
    });
    expect(update()).toEqual([
      'tx.tournament.update {"data":{"rounds":6,"status":"IN_PROGRESS"},"where":{"id":"t1"}}',
    ]);
  });
});

describe("withdrawn re-check", () => {
  test("players: one count per created round, right after markStageActive", async () => {
    await persistGeneratedRound(ctx({ nextRoundNumber: 2 }), [R(2), R(3)], { ...BASE, recheckWithdrawn: "players" });
    const s = steps();
    const m = s.indexOf("markStageActive");
    expect(s.slice(m, m + 4)).toEqual(["markStageActive", "tx.pairing.count", "tx.pairing.count", "stamp"]);
  });

  test("teams: one count over every created round", async () => {
    await persistGeneratedRound(ctx({ nextRoundNumber: 2 }), [R(2), R(3)], { ...BASE, recheckWithdrawn: "teams" });
    const s = steps();
    const m = s.indexOf("markStageActive");
    expect(s.slice(m, m + 3)).toEqual(["markStageActive", "tx.teamPairing.count", "stamp"]);
    expect(recorder.log.find((l) => l.startsWith("tx.teamPairing.count"))).toContain('"roundId":{"in":["r1","r2"]}');
  });

  test("a withdrawn entrant found: the transaction rolls back", async () => {
    recorder.on("tx.pairing.count", () => 1);
    await expect(
      persistGeneratedRound(ctx({ nextRoundNumber: 2 }), [R(2)], { ...BASE, recheckWithdrawn: "players" }),
    ).rejects.toMatchObject({ status: 409 });
    expect(steps().at(-1)).toBe("db.$transaction:rollback");
  });
});

describe("after the commit", () => {
  test("publish all: one notification per round; open: the list helper", async () => {
    await persistGeneratedRound(ctx({ nextRoundNumber: 2 }), [R(2), R(3)], { ...BASE, publish: "all" });
    expect(recorder.log.filter((l) => l.startsWith("fireRound"))).toEqual([
      'fireRoundPublished ["r1"]',
      'fireRoundPublished ["r2"]',
    ]);
    recorder.log.length = 0;
    await persistGeneratedRound(ctx({ nextRoundNumber: 2 }), [R(2), R(3)], { ...BASE, publish: "open" });
    expect(recorder.log.filter((l) => l.startsWith("fireRound"))).toEqual([
      'fireRoundPublishedForList [["r3","r4"]]',
    ]);
  });

  test("publish schedule: the list helper, marked as a schedule (one push, every mail)", async () => {
    await persistGeneratedRound(ctx({ nextRoundNumber: 2 }), [R(2), R(3)], { ...BASE, publish: "schedule" });
    expect(recorder.log.filter((l) => l.startsWith("fireRound"))).toEqual([
      'fireRoundPublishedForList [["r1","r2"],{"schedule":true}]',
    ]);
  });

  test("audit with or without the forced-start record", async () => {
    await persistGeneratedRound(ctx(), [R(1)], { ...BASE, audit: { meta: { mode: "m" }, startingOrder: true } });
    await persistGeneratedRound(ctx({ nextRoundNumber: 2 }), [R(2)], {
      ...BASE,
      audit: { meta: undefined, startingOrder: false },
    });
    expect(recorder.log.filter((l) => l.startsWith("auditRoundGenerated"))).toEqual([
      'auditRoundGenerated(5 args) [[{"id":"r1","roundNumber":1}],{"mode":"m"},{"criterion":"NATIONAL_RATING"}]',
      'auditRoundGenerated(4 args) [[{"id":"r2","roundNumber":2}],null,null]',
    ]);
  });

  test("announceOnlyIfLoaded: nothing announced when the read found no round", async () => {
    const result = await persistGeneratedRound(ctx(), [R(1)], {
      ...BASE,
      load: async () => null,
      announceOnlyIfLoaded: true,
      publish: "all",
      audit: { meta: {}, startingOrder: true },
    });
    expect(steps().at(-1)).toBe("db.$transaction:commit");
    expect(result).toMatchObject({ status: "created", loaded: null });
  });

  test("without announceOnlyIfLoaded the effects run even when the read found nothing", async () => {
    await persistGeneratedRound(ctx(), [R(1)], {
      ...BASE,
      load: async () => null,
      publish: "all",
      audit: { meta: {}, startingOrder: true },
    });
    expect(steps().slice(-2)).toEqual(["fireRoundPublished", "auditRoundGenerated(5"]);
  });
});
