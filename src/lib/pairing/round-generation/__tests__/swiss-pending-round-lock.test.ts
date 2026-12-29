/**
 * Swiss generation reusing a PENDING placeholder round — global lock order
 * (src/lib/rounds/lock.ts).
 *
 * The reuse path deleted the placeholder's pairings, updated the round row
 * and then the Tournament row (SETUP → IN_PROGRESS), while a type conversion
 * updated the Tournament row and then deleted the PENDING rounds: a cycle
 * Postgres resolves by aborting one side (a 500). The placeholder is an
 * EXISTING round, so its row lock comes first — before the placeholder's
 * pairings, the Player rating snapshot and the Tournament row. When the
 * placeholder is gone once the lock is granted (the conversion discarded
 * it), nothing is written: 409, the arbiter generates again on the current
 * tournament.
 */
import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 })),
  },
}));

const calls: string[] = [];
let placeholderUnderLock: { status: string } | null = { status: "PENDING" };

const op = (name: string, answer?: unknown) =>
  vi.fn(async (arg?: unknown) => {
    calls.push(arg === undefined ? name : `${name} ${JSON.stringify(arg)}`);
    return answer;
  });

const tx = withCreateMany({
  $queryRaw: vi.fn(async (strings: TemplateStringsArray, ...values: unknown[]) => {
    calls.push(`$queryRaw ${strings.join("?").replace(/\s+/g, " ").trim()} ${JSON.stringify(values)}`);
    return placeholderUnderLock ? [placeholderUnderLock] : [];
  }),
  $executeRaw: vi.fn(async () => {
    calls.push("$executeRaw (rating snapshot)");
    return 0;
  }),
  pairing: { deleteMany: op("pairing.deleteMany", { count: 0 }), create: op("pairing.create", {}), count: op("pairing.count", 0) },
  round: {
    update: op("round.update", { id: "round-pending", roundNumber: 1 }),
    deleteMany: op("round.deleteMany", { count: 0 }),
    create: op("round.create", { id: "round-new", roundNumber: 1 }),
  },
  tournament: { update: op("tournament.update", {}) },
});

vi.mock("@/lib/db", () => ({
  db: {
    player: {
      findMany: vi.fn(async () =>
        ["p1", "p2", "p3", "p4"].map((id) => ({
          id,
          name: id,
          active: true,
          ratingNational: 2000,
          ratingInternational: 0,
          ratingNationalAtStart: null,
          ratingInternationalAtStart: null,
          clubNumber: null,
          subgroupId: null,
        })),
      ),
    },
    round: {
      findFirst: vi.fn(async () => ({ id: "round-pending" })),
      findMany: vi.fn(async () => []),
      findUnique: vi.fn(async () => ({ id: "round-pending", roundNumber: 1, pairings: [] })),
    },
    excludedRound: { findMany: vi.fn(async () => []) },
    forbiddenPair: { findMany: vi.fn(async () => []) },
    $transaction: vi.fn(async (fn: (t: unknown) => unknown) => fn(tx)),
  },
}));
// The module mocks keep every other export of the real module: a shared
// persist helper may import more of them than the generator does today.
vi.mock("@/lib/stages/stage-status", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/stages/stage-status")>()),
  markStageActive: vi.fn(async () => {
    calls.push("markStageActive");
  }),
}));
vi.mock("@/lib/chess960", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/chess960")>()),
  stampChess960Positions: vi.fn(async () => undefined),
}));
vi.mock("../notify", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../notify")>()),
  auditRoundGenerated: vi.fn(),
  fireRoundPublished: vi.fn(),
  fireRoundPublishedForList: vi.fn(),
}));
vi.mock("../swiss-engine-run", () => ({
  SWISS_ENGINE_PLAYER_SELECT: {},
  runSwissEngine: vi.fn(async () => ({
    ok: true,
    output: { pairings: [{ white: "p1", black: "p2" }, { white: "p3", black: "p4" }], byes: [] },
  })),
}));

import type { RoundGenerationContext } from "../context";
import { generateSwissRound } from "../swiss";
import { withCreateMany } from "@/test/create-many-adapter";

function ctx(manual: boolean): RoundGenerationContext {
  return {
    id: "t1",
    session: { user: { id: "u1" } },
    tournament: { id: "t1", status: "SETUP", pointsForBye: 1, pointsForRequestedBye: 0.5 },
    manual,
    activeStage: { id: "stage-0" },
    stageSwissOverrides: {},
    nextRoundNumber: 1,
    byeResult: "BYE",
    startingOrderOverride: null,
    t: { tp: (k: string) => k, tsd: (k: string) => k, tApi: (k: string) => k },
  } as unknown as RoundGenerationContext;
}

beforeEach(() => {
  calls.length = 0;
  placeholderUnderLock = { status: "PENDING" };
});

const LOCK = '$queryRaw SELECT "status" FROM "Round" WHERE "id" = ? FOR NO KEY UPDATE ["round-pending"]';

describe.each([
  ["engine", false],
  ["manual", true],
] as const)("generateSwissRound (%s) reusing a PENDING placeholder (G3 i)", (_label, manual) => {
  test("locks the placeholder round first: before its pairings, the rating snapshot and the tournament row", async () => {
    const res = (await generateSwissRound(ctx(manual))) as unknown as { status: number };

    expect(res.status).toBe(201);
    expect(calls[0]).toBe(LOCK);
    const after = (label: string) => calls.findIndex((c) => c.startsWith(label));
    expect(after("$executeRaw")).toBeGreaterThan(0);
    expect(after("pairing.deleteMany")).toBeGreaterThan(0);
    expect(after("tournament.update")).toBeGreaterThan(after("round.update"));
  });

  test("placeholder gone when the lock is granted (type change discarded it) → 409, nothing written", async () => {
    placeholderUnderLock = null;

    const res = (await generateSwissRound(ctx(manual))) as unknown as { status: number; body: unknown };

    expect(res).toEqual({ status: 409, body: { error: "roundNotFound" } });
    expect(calls).toEqual([LOCK]);
  });
});

// R3 (global lock order, src/lib/rounds/lock.ts: Round rows before Player
// rows). Without a placeholder at read time the transaction still discards a
// PENDING round with this number that appeared since (a bye-request
// placeholder): an existing round, so it is deleted before the Player rating
// snapshot, never after it — a player move locks the rounds first and then
// updates players.
describe.each([
  ["engine", false],
  ["manual", true],
] as const)("generateSwissRound (%s) without a placeholder at read time (R3)", (_label, manual) => {
  test("discards a late PENDING round before the Player rating snapshot", async () => {
    const { db } = await import("@/lib/db");
    vi.mocked(db.round.findFirst).mockResolvedValueOnce(null as never);

    const res = (await generateSwissRound(ctx(manual))) as unknown as { status: number };

    expect(res.status).toBe(201);
    const at = (label: string) => calls.findIndex((c) => c.startsWith(label));
    expect(calls[0]).toBe(
      'round.deleteMany {"where":{"tournamentId":"t1","roundNumber":1,"status":"PENDING"}}',
    );
    expect(at("$executeRaw")).toBeGreaterThan(at("round.deleteMany"));
    expect(at("round.create")).toBeGreaterThan(at("$executeRaw"));
    expect(calls.some((c) => c.startsWith("$queryRaw"))).toBe(false);
  });
});
