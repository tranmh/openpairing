/**
 * The `tx` steps of the full regenerate (`../regenerate-full.ts`) against a
 * recording transaction: `hasHandMadePairing` (the hand-made decision under
 * the round lock), `persistFullRegenerate` (statement order, the Chess960
 * GAME re-draw only), and `loadRegeneratedRound` (the answer's query).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Prisma, Tournament } from "@/generated/prisma/client";

vi.mock("@/lib/db", async () =>
  (await import("@/app/api/tournaments/[id]/__tests__/helpers/tx-recorder")).recordingDbModule(),
);
vi.mock("@/lib/chess960", async (orig) => ({
  ...(await orig<typeof import("@/lib/chess960")>()),
  stampChess960Positions: vi.fn(async (_tx: unknown, _t: unknown, roundIds: string[]) => {
    const { recorder } = await import("@/app/api/tournaments/[id]/__tests__/helpers/tx-recorder");
    recorder.record("stampChess960Positions", [roundIds]);
  }),
}));

import { recorder } from "@/app/api/tournaments/[id]/__tests__/helpers/tx-recorder";
import { db } from "@/lib/db";
import { hasHandMadePairing, loadRegeneratedRound, persistFullRegenerate } from "../regenerate-full";
import { makePlan, plannedRound } from "../round-generation/plan";

type Tx = Prisma.TransactionClient;

function inTx<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  return (db as unknown as { $transaction: <R>(f: (tx: Tx) => Promise<R>) => Promise<R> }).$transaction(fn);
}

const ROWS = [
  { boardNumber: 1, whitePlayerId: "p1", blackPlayerId: "p2", result: "NOT_PLAYED" },
  { boardNumber: 2, whitePlayerId: "p3", blackPlayerId: null, result: "BYE_FULL" },
];

const made = makePlan("swiss-regenerate", "full", 2, [plannedRound(2, {}, ROWS as never)], { roundId: "r2" });
if (!made.ok) throw new Error("plan");
const plan = made.plan;

function persist(chess960Mode: string) {
  return inTx((tx) =>
    persistFullRegenerate(tx, {
      tournament: { id: "t1", chess960: true, chess960Mode } as unknown as Tournament,
      round: { id: "r2", roundNumber: 2, pairingSystem: null },
      plan,
    }),
  );
}

beforeEach(() => {
  recorder.reset();
});

describe("hasHandMadePairing", () => {
  it("one isManual row of the round as read under the lock", async () => {
    recorder.on("tx.pairing.findFirst", () => ({ id: "g1" }));
    expect(await inTx((tx) => hasHandMadePairing(tx, "r2"))).toBe(true);
    expect(recorder.log).toContain('tx.pairing.findFirst {"select":["id"],"where":{"isManual":true,"roundId":"r2"}}');
  });

  it("none: false", async () => {
    recorder.on("tx.pairing.findFirst", () => null);
    expect(await inTx((tx) => hasHandMadePairing(tx, "r2"))).toBe(false);
  });
});

describe("persistFullRegenerate", () => {
  it("snapshot, delete, the plan's rows, the exclusions approved, the new rows read — in that order", async () => {
    const before = [{ boardNumber: 1, whitePlayerId: "p2", blackPlayerId: "p1", result: "NOT_PLAYED" }];
    const reads = [before, ROWS];
    recorder.on("tx.pairing.findMany", () => reads.shift());
    const out = await persist("ROUND");
    expect(recorder.log.filter((l) => !l.startsWith("db.$transaction"))).toEqual([
      'tx.pairing.findMany {"orderBy":{"boardNumber":"asc"},"select":["blackPlayerId","boardNumber","result","whitePlayerId"],"where":{"roundId":"r2"}}',
      'tx.pairing.deleteMany {"where":{"roundId":"r2"}}',
      'tx.broadcastGame.deleteMany {"where":{"boardPairingId":null,"pairingId":null,"roundId":{"in":["r2"]},"source":{"kind":"ONLINE"}}}',
      'tx.pairing.createMany {"data":[{"blackPlayerId":"p2","boardNumber":1,"result":"NOT_PLAYED","roundId":"r2","whitePlayerId":"p1"},{"blackPlayerId":null,"boardNumber":2,"result":"BYE_FULL","roundId":"r2","whitePlayerId":"p3"}]}',
      'tx.excludedRound.updateMany {"data":{"status":"APPROVED"},"where":{"roundId":"r2","status":"PENDING"}}',
      'tx.pairing.findMany {"orderBy":{"boardNumber":"asc"},"select":["blackPlayerId","boardNumber","result","whitePlayerId"],"where":{"roundId":"r2"}}',
    ]);
    expect(out).toEqual({ previousPairings: before, newPairings: ROWS });
  });

  it("Chess960 GAME mode: fresh positions for the new games, before the read-back", async () => {
    recorder.on("tx.pairing.findMany", () => []);
    await persist("GAME");
    const steps = recorder.log.map((l) => l.split(" ")[0]).filter((s) => !s.startsWith("db.$transaction"));
    expect(steps).toEqual([
      "tx.pairing.findMany",
      "tx.pairing.deleteMany",
      "tx.broadcastGame.deleteMany",
      "tx.pairing.createMany",
      "tx.excludedRound.updateMany",
      "stampChess960Positions",
      "tx.pairing.findMany",
    ]);
  });

  it.each(["ROUND", "TOURNAMENT"])("Chess960 %s mode: the stored position survives, no draw", async (mode) => {
    recorder.on("tx.pairing.findMany", () => []);
    await persist(mode);
    expect(recorder.log.some((l) => l.startsWith("stampChess960Positions"))).toBe(false);
  });
});

describe("loadRegeneratedRound", () => {
  it("the round by id with its games on board order and both players", async () => {
    let args: unknown;
    recorder.on("db.round.findUnique", (a) => ((args = a), { id: "r2" }));
    expect(await loadRegeneratedRound("r2")).toEqual({ id: "r2" });
    const player = { select: { id: true, name: true, ratingNational: true, ratingInternational: true, startingRank: true } };
    // No broadcast game: the regenerate replaced every game, so none is matched yet.
    expect(args).toEqual({
      where: { id: "r2" },
      include: { pairings: { orderBy: { boardNumber: "asc" }, include: { whitePlayer: player, blackPlayer: player } } },
    });
  });
});
