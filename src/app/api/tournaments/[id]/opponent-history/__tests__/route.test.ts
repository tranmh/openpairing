import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * GET /api/tournaments/[id]/opponent-history
 *
 * Bug this pins: swapping colors of a pairing in the round under edit
 * triggered a false "bereits gespielt in R{n}" rematch warning, because the
 * history was built from ALL rounds — including the one being edited — and
 * `findRematches` is deliberately color-agnostic, so the pairing matched its
 * own pre-edit row. `?excludeRound=<n>` drops that round from the query so
 * the round under edit never contributes to its own rematch check.
 *
 * Contract:
 *  - no `excludeRound` → byte-identical to the pre-fix query (no `not` clause).
 *  - `?excludeRound=n` → `db.round.findMany` filters `roundNumber: { not: n }`.
 *  - invalid values (`abc`, `0`, `-1`) → 400 `{ error }` (common.validationFailed).
 */

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({
      body,
      status: init?.status ?? 200,
    })),
  },
}));

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async (ns?: string) => (key: string) => `${ns}.${key}`),
}));

vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentReadAccess: vi.fn(async () => ({ tournament: { id: "t1" } })),
}));

const roundFindMany = vi.fn();
vi.mock("@/lib/db", () => ({
  db: {
    round: { findMany: (...a: unknown[]) => roundFindMany(...a) },
  },
}));

import { GET } from "@/app/api/tournaments/[id]/opponent-history/route";

function req(query = ""): Request {
  return new Request(`https://x/api/tournaments/t1/opponent-history${query}`);
}
const params = Promise.resolve({ id: "t1" });

// Two pairs: a/b meet in both R1 and R2, c/d meet only in R2.
const fixtureRounds = [
  { roundNumber: 1, pairings: [{ whitePlayerId: "a", blackPlayerId: "b" }] },
  {
    roundNumber: 2,
    pairings: [
      { whitePlayerId: "a", blackPlayerId: "b" },
      { whitePlayerId: "c", blackPlayerId: "d" },
    ],
  },
];

beforeEach(() => {
  vi.clearAllMocks();
  // Mimic Prisma's `roundNumber: { not: n }` filtering so route-level tests
  // exercise the real end-to-end effect of the where-clause, not just its shape.
  roundFindMany.mockImplementation(
    async ({ where }: { where: { roundNumber?: { not: number } } }) => {
      const exclude = where.roundNumber?.not;
      return exclude === undefined
        ? fixtureRounds
        : fixtureRounds.filter((r) => r.roundNumber !== exclude);
    },
  );
});

describe("GET opponent-history — where-clause wiring", () => {
  test("no excludeRound param → findMany where has no `not` clause (byte-identical to prior behavior)", async () => {
    await GET(req(), { params });

    expect(roundFindMany).toHaveBeenCalledTimes(1);
    const { where } = roundFindMany.mock.calls[0][0] as {
      where: Record<string, unknown>;
    };
    expect(where).toEqual({ tournamentId: "t1" });
  });

  test("?excludeRound=2 → findMany where contains roundNumber: { not: 2 }", async () => {
    await GET(req("?excludeRound=2"), { params });

    expect(roundFindMany).toHaveBeenCalledTimes(1);
    const { where } = roundFindMany.mock.calls[0][0] as {
      where: Record<string, unknown>;
    };
    expect(where).toEqual({
      tournamentId: "t1",
      roundNumber: { not: 2 },
    });
  });
});

describe("GET opponent-history — validation", () => {
  test.each(["abc", "0", "-1", "1.5"])(
    "?excludeRound=%s → 400 with a validationFailed error",
    async (value) => {
      const res = (await GET(req(`?excludeRound=${value}`), { params })) as unknown as {
        body: { error: string };
        status: number;
      };

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("common.validationFailed");
      expect(roundFindMany).not.toHaveBeenCalled();
    },
  );
});

describe("GET opponent-history — end-to-end effect on the serialized history", () => {
  test("no excludeRound → a/b reports rounds [1, 2], c/d reports round [2]", async () => {
    const res = (await GET(req(), { params })) as unknown as {
      body: Record<string, Record<string, number[]>>;
    };

    expect(res.body.a.b).toEqual([1, 2]);
    expect(res.body.c.d).toEqual([2]);
  });

  test("?excludeRound=2 → a/b reports only round [1]; c/d (which only met in R2) disappears", async () => {
    const res = (await GET(req("?excludeRound=2"), { params })) as unknown as {
      body: Record<string, Record<string, number[]>>;
    };

    expect(res.body.a.b).toEqual([1]);
    expect(res.body.c).toBeUndefined();
  });

  test("?excludeRound=1 → a/b still reports round [2] (R1 excluded, R2 kept)", async () => {
    const res = (await GET(req("?excludeRound=1"), { params })) as unknown as {
      body: Record<string, Record<string, number[]>>;
    };

    expect(res.body.a.b).toEqual([2]);
  });
});
