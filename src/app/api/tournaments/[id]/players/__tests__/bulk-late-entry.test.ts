/// <reference types="vitest/globals" />
import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * POST …/players/bulk after the start (docs/plans/arbiter-flexibility.md,
 * Phase 4): every imported late entrant gets the same missed rounds as bye
 * rows, in the import's transaction.
 */

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 })),
  },
}));
vi.mock("@/lib/auth-helpers", () => ({ requireTournamentAccess: vi.fn() }));
vi.mock("@/lib/backup", () => ({ createAutoBackup: vi.fn().mockResolvedValue("b") }));
// The starting rank is read under the Tournament row (FINDING-11,
// src/lib/starting-rank.ts; the lock is pinned in its own test): here it
// answers the mocked maximum + 1.
vi.mock("@/lib/starting-rank", async () => {
  const { db } = await import("@/lib/db");
  return {
    nextStartingRank: vi.fn(async (tx: { player?: { aggregate?: unknown } }, tournamentId: string) => {
      const client = (tx?.player?.aggregate ? tx : db) as typeof db;
      const max = (await client.player.aggregate({ where: { tournamentId }, _max: { startingRank: true } } as never)) as
        | { _max?: { startingRank?: number | null } }
        | undefined;
      return (max?._max?.startingRank ?? 0) + 1;
    }),
  };
});

vi.mock("@/lib/db", () => ({ db: { round: { count: vi.fn() }, $transaction: vi.fn() } }));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async (ns: string) => (key: string) => `${ns}.${key}`),
}));
vi.mock("@/lib/audit", () => ({ logAudit: vi.fn(), userActor: vi.fn(() => ({ kind: "USER", id: "u1" })) }));
vi.mock("@/lib/fide-mode", () => ({ revokeFideMode: vi.fn() }));
vi.mock("@/lib/late-entry/context", () => ({ loadLateEntryContext: vi.fn() }));
vi.mock("@/lib/late-entry/apply", async (orig) => ({
  ...(await orig<typeof import("@/lib/late-entry/apply")>()),
  insertLateEntryByes: vi.fn(),
  // The first statement of the transaction (src/lib/late-entry/apply.ts); the rounds lock is a no-op here.
  lockMissedRounds: vi.fn(async () => undefined),
}));

import { db } from "@/lib/db";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { logAudit } from "@/lib/audit";
import { loadLateEntryContext } from "@/lib/late-entry/context";
import { insertLateEntryByes } from "@/lib/late-entry/apply";
import { lateEntrySituation } from "@/lib/late-entry/missed-rounds";

const ROUNDS = [{ roundNumber: 1, status: "COMPLETED" as const }];
const tx = {
  player: {
    aggregate: vi.fn(async () => ({ _max: { startingRank: 4 } })),
    createMany: vi.fn(async ({ data }: { data: unknown[] }) => ({ count: data.length })),
    findMany: vi.fn(async () => [{ id: "n1" }, { id: "n2" }]),
  },
  round: { count: vi.fn(async () => 1) },
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireTournamentAccess).mockResolvedValue({ permission: "OWNER", session: { user: { id: "u1" } } } as never);
  vi.mocked(db.round.count).mockResolvedValue(1 as never);
  vi.mocked(db.$transaction).mockImplementation((async (cb: (t: unknown) => unknown) => cb(tx)) as never);
  vi.mocked(loadLateEntryContext).mockResolvedValue({
    system: "SWISS",
    situation: lateEntrySituation({ entity: "player", system: "SWISS", rounds: ROUNDS }),
    rounds: ROUNDS,
    koFirstRoundPaired: false,
    fideMode: "NONE",
    pointsForBye: 1,
    pointsForRequestedBye: 0.5,
    boardCount: 1,
  });
  vi.mocked(insertLateEntryByes).mockImplementation(async (_tx, { missedRounds }) =>
    missedRounds.map((m) => ({ roundNumber: m.roundNumber, before: null, after: m.result })),
  );
});

async function bulk(body: unknown) {
  const { POST } = await import("../bulk/route");
  return POST({ json: () => Promise.resolve(body) } as Request, { params: Promise.resolve({ id: "t1" }) }) as unknown as Promise<{
    body: Record<string, unknown>;
    status: number;
  }>;
}

describe("bulk import after the start", () => {
  test("each imported player gets the missed rounds; the new players are found by their ranks", async () => {
    const res = await bulk({
      players: [{ name: "A" }, { name: "B" }],
      missedRounds: [{ roundNumber: 1, result: "HALF_POINT_BYE" }],
    });
    expect(res.status).toBe(201);
    expect(tx.player.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { tournamentId: "t1", startingRank: { gte: 5 } } }),
    );
    expect(vi.mocked(insertLateEntryByes).mock.calls.map((c) => c[1].playerId)).toEqual(["n1", "n2"]);
    expect(res.body).toMatchObject({ imported: 2, missedRounds: [{ roundNumber: 1, result: "HALF_POINT_BYE" }] });
    expect(vi.mocked(logAudit).mock.calls[0]![0]).toMatchObject({ meta: { lateEntry: true, byeRows: 2 } });
  });

  test("a round robin: imported, the not-paired notice; missed rounds refused", async () => {
    vi.mocked(loadLateEntryContext).mockResolvedValue({
      system: "ROUND_ROBIN",
      situation: lateEntrySituation({ entity: "player", system: "ROUND_ROBIN", rounds: ROUNDS }),
      rounds: ROUNDS,
      koFirstRoundPaired: false,
      fideMode: "NONE",
      pointsForBye: 1,
      pointsForRequestedBye: 0.5,
      boardCount: 1,
    });
    const ok = await bulk({ players: [{ name: "A" }] });
    expect(ok.body.notice).toMatchObject({ code: "LATE_ENTRY_NOT_PAIRED" });
    const refused = await bulk({ players: [{ name: "A" }], missedRounds: [{ roundNumber: 1, result: "BYE" }] });
    expect(refused.status).toBe(400);
  });

  test("before round 1 the answer is unchanged", async () => {
    vi.mocked(db.round.count).mockResolvedValue(0 as never);
    const res = await bulk({ players: [{ name: "A" }] });
    expect(res.body).toEqual({ imported: 1 });
  });
});
