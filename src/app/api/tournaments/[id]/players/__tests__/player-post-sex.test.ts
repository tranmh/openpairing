/// <reference types="vitest/globals" />
import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * Rating-list → Player import: sex auto-fill.
 *
 * `PlayerSearchModal.mapEntryToFormData()` maps `RatingListEntry.sex` into
 * the `playerFormSchema` payload that POSTs to this route. This test locks
 * down the route's contract: `validated.sex` must reach the Prisma create.
 * Without this guarantee, the rating-list import path discards the sex
 * column that FIDE/DSB parsers already extract, and the new gender-filter
 * category modifier would have nothing to filter on.
 */

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({
      body,
      status: init?.status ?? 200,
    })),
  },
}));
vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentAccess: vi.fn(),
}));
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

vi.mock("@/lib/db", () => ({
  db: {
    player: {
      aggregate: vi.fn(),
      create: vi.fn(),
    },
    round: {
      count: vi.fn(),
    },
    tournamentAuditEvent: {
      create: vi.fn(),
    },
    $transaction: vi.fn(),
  },
}));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));
vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn(),
  userActor: vi.fn(() => ({ kind: "USER", id: "u1" })),
}));

import { db } from "@/lib/db";
import { requireTournamentAccess } from "@/lib/auth-helpers";

const mockAggregate = vi.mocked(db.player.aggregate);
const mockCreate = vi.mocked(db.player.create);
const mockRoundCount = vi.mocked(db.round.count);
const mockTransaction = vi.mocked(db.$transaction);
const mockAuth = vi.mocked(requireTournamentAccess);

function makeRequest(body: unknown): Request {
  return { json: () => Promise.resolve(body) } as Request;
}

const params = Promise.resolve({ id: "t1" });

beforeEach(() => {
  vi.clearAllMocks();
  mockAuth.mockResolvedValue({
    permission: "OWNER",
    session: { user: { id: "u1" } },
  } as never);
  mockAggregate.mockResolvedValue({ _max: { startingRank: 0 } } as never);
  mockRoundCount.mockResolvedValue(0);
  mockCreate.mockImplementation(((args: unknown) => {
    const { data } = args as { data: Record<string, unknown> };
    return Promise.resolve({ id: "p-new", ...data } as never);
  }) as never);
  mockTransaction.mockImplementation(async (cb: unknown) => {
    if (typeof cb !== "function") return cb;
    return (cb as (tx: unknown) => unknown)({
      player: { create: mockCreate, aggregate: mockAggregate },
      tournamentAuditEvent: { create: vi.fn() },
    });
  });
});

async function callPost(body: unknown) {
  const { POST } = await import("../route");
  return POST(makeRequest(body), { params }) as Promise<{
    body: unknown;
    status: number;
  }>;
}

describe("POST /api/tournaments/[id]/players — sex propagation from rating list", () => {
  test("sex='F' from rating-list entry is persisted on Player.create", async () => {
    const res = await callPost({
      name: "Judit Polgar",
      ratingNational: 0,
      ratingInternational: 2675,
      fideId: "700070",
      sex: "F",
    });
    expect(res.status).toBe(201);
    expect(mockCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ sex: "F" }),
      }),
    );
  });

  test("sex='M' from rating-list entry is persisted on Player.create", async () => {
    const res = await callPost({
      name: "Magnus Carlsen",
      ratingNational: 0,
      ratingInternational: 2839,
      fideId: "1503014",
      sex: "M",
    });
    expect(res.status).toBe(201);
    expect(mockCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ sex: "M" }),
      }),
    );
  });

  test("omitted sex (rating-list entry had null sex) does NOT pass a sex value to Prisma", async () => {
    const res = await callPost({
      name: "Unknown Player",
      ratingNational: 0,
      ratingInternational: 1500,
    });
    expect(res.status).toBe(201);
    // sex must not be coerced to "" or any other truthy value; either absent
    // or explicitly null/undefined is acceptable — the column is nullable
    // and Prisma will leave it NULL.
    const call = mockCreate.mock.calls[0]?.[0] as
      | { data: Record<string, unknown> }
      | undefined;
    expect(call).toBeDefined();
    const sexVal = call!.data.sex;
    // Accept either: not present at all, or explicitly null/undefined.
    expect(sexVal === undefined || sexVal === null).toBe(true);
  });
});
