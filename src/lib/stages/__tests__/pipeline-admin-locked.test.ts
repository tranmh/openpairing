import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * `stagePipelineIsLocked` (src/lib/stages/pipeline-admin.ts).
 *
 * The stage CRUD surface is SETUP-only and locks "once rounds exist". A raw
 * `round.count() > 0` over-locks: a player bye request creates a PLACEHOLDER
 * round — status PENDING with zero pairings and zero teamPairings (see the
 * ExcludedRound flow in POST /rounds) — before anything has been paired. Such a
 * row must NOT freeze the pipeline builder; anything that has actually been
 * paired (any non-PENDING round, or a PENDING one that already carries
 * pairings) must.
 */

const tournamentFindUnique = vi.fn();
const roundFindFirst = vi.fn();
const roundCount = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    tournament: { findUnique: (...a: unknown[]) => tournamentFindUnique(...a) },
    round: {
      findFirst: (...a: unknown[]) => roundFindFirst(...a),
      count: (...a: unknown[]) => roundCount(...a),
    },
    stage: { findMany: vi.fn() },
  },
}));

import { stagePipelineIsLocked } from "../pipeline-admin";

/**
 * Minimal in-memory `round.findFirst` that understands the shape the helper
 * needs: a `where` with a `tournamentId` and an OR of "not PENDING" /
 * "has pairings" / "has teamPairings" predicates.
 */
interface FakeRound {
  id: string;
  status: string;
  pairings: number;
  teamPairings: number;
}

function wireRounds(rounds: FakeRound[]) {
  roundCount.mockImplementation(async () => rounds.length);
  roundFindFirst.mockImplementation(async (args: unknown) => {
    const where = (args as { where: Record<string, unknown> }).where ?? {};
    const or = where.OR as Array<Record<string, unknown>> | undefined;
    const matches = (r: FakeRound) => {
      if (!or) return true;
      return or.some((clause) => {
        if (clause.status && typeof clause.status === "object") {
          const not = (clause.status as { not?: string }).not;
          if (not !== undefined) return r.status !== not;
        }
        if (clause.pairings) return r.pairings > 0;
        if (clause.teamPairings) return r.teamPairings > 0;
        return false;
      });
    };
    return rounds.find(matches) ?? null;
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  tournamentFindUnique.mockResolvedValue({ status: "SETUP" });
});

describe("stagePipelineIsLocked", () => {
  test("not locked for a SETUP tournament with no rounds at all", async () => {
    wireRounds([]);
    expect(await stagePipelineIsLocked("t1")).toBe(false);
  });

  test("a PENDING placeholder round with zero pairings does NOT lock", async () => {
    wireRounds([{ id: "r1", status: "PENDING", pairings: 0, teamPairings: 0 }]);
    expect(await stagePipelineIsLocked("t1")).toBe(false);
  });

  test("a PENDING round that already carries pairings locks", async () => {
    wireRounds([{ id: "r1", status: "PENDING", pairings: 4, teamPairings: 0 }]);
    expect(await stagePipelineIsLocked("t1")).toBe(true);
  });

  test("a PENDING round that already carries team pairings locks", async () => {
    wireRounds([{ id: "r1", status: "PENDING", pairings: 0, teamPairings: 2 }]);
    expect(await stagePipelineIsLocked("t1")).toBe(true);
  });

  test("a PAIRED round locks even with zero pairing rows", async () => {
    wireRounds([{ id: "r1", status: "PAIRED", pairings: 0, teamPairings: 0 }]);
    expect(await stagePipelineIsLocked("t1")).toBe(true);
  });

  test("locked once the tournament left SETUP, whatever the rounds look like", async () => {
    tournamentFindUnique.mockResolvedValue({ status: "IN_PROGRESS" });
    wireRounds([]);
    expect(await stagePipelineIsLocked("t1")).toBe(true);
  });

  test("a missing tournament is treated as locked", async () => {
    tournamentFindUnique.mockResolvedValue(null);
    wireRounds([]);
    expect(await stagePipelineIsLocked("t1")).toBe(true);
  });
});
