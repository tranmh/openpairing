/**
 * The rating preflight of the individual Swiss engine run (`runSwissEngine`)
 * refuses only round 1.
 *
 * Round 1 is where the refusal has a way out: the round-1 unrated-lottery
 * dialog (400 NO_RATING_FOR_DISPLAY), and the starting list is still open. From
 * round 2 on the order is fixed, and a late entrant without a rating used to
 * block every further round. There the player is paired with the tournament's
 * unrated handling as it stands — rating 0 reaches the engine like under
 * SORT_TO_END (a valid TRF rating: unrated, sorted to the bottom).
 */
import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({
      body,
      status: init?.status ?? 200,
    })),
  },
}));

const generatePairings = vi.fn();
vi.mock("@/lib/pairing/engine", () => ({
  getPairingEngine: vi.fn(() => ({ generatePairings })),
}));

import { runSwissEngine, type SwissEnginePlayer } from "../swiss-engine-run";
import { answeredBlock, unratedPreflightAnswer } from "../block-answer";
import type { RoundTranslators } from "../context";
import type { Tournament } from "@/generated/prisma/client";

const tournament = {
  id: "t1",
  type: "SWISS",
  rounds: 7,
  accelerationType: "NONE",
  initialColor: "AUTO",
  clubProtection: false,
  clubProtectionUntilRound: null,
  clubProtectionMinScore: null,
  pairingAlgorithm: "DUTCH",
  // JaVaFo keeps the post-engine subgroup pass out of the way.
  pairingEngine: "JAVAFO",
  sortingDisplay: "NATIONAL_RATING",
  unratedHandling: "ESTIMATE_REQUIRED",
  unratedDefaultRating: null,
  fideRatingType: "STANDARD",
  fideMode: "NONE",
} as unknown as Tournament;

function player(id: string, rating: number): SwissEnginePlayer {
  return {
    id,
    name: id,
    active: true,
    ratingNational: rating,
    ratingInternational: 0,
    ratingNationalAtStart: null,
    ratingInternationalAtStart: null,
    clubNumber: null,
    subgroupId: null,
  };
}

const players = [player("pA", 1900), player("pB", 1800), player("late", 0), player("pD", 1700)];

function run(
  roundNumber: number,
  overrides: Partial<Tournament> = {},
  extra: Pick<Parameters<typeof runSwissEngine>[0], "onPreflightFailure" | "checkOnly"> = {},
) {
  return runSwissEngine({
    ...extra,
    tournament: { ...tournament, ...overrides } as Tournament,
    stageSwissOverrides: {},
    allPlayers: players,
    pairablePlayerIds: new Set(players.map((p) => p.id)),
    completedRounds: [],
    forbiddenPairs: [],
    roundNumber,
    t: {
      tp: ((key: string) => key) as never,
      tsd: ((key: string) => key) as never,
    },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  generatePairings.mockResolvedValue({
    pairings: [
      { white: "pA", black: "pB" },
      { white: "late", black: "pD" },
    ],
    byes: [],
  });
});

describe("runSwissEngine rating preflight", () => {
  test("round 1: an unrated player still refuses with 400 NO_RATING_FOR_DISPLAY (lottery dialog)", async () => {
    const res = await run(1);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    const response = res.response as unknown as { status: number; body: { code: string } };
    expect(response.status).toBe(400);
    expect(response.body.code).toBe("NO_RATING_FOR_DISPLAY");
    expect(generatePairings).not.toHaveBeenCalled();
  });

  test("round 3: a late entrant without a rating is paired, not refused", async () => {
    const res = await run(3);
    expect(res.ok).toBe(true);
    expect(generatePairings).toHaveBeenCalledTimes(1);
    const input = generatePairings.mock.calls[0][0] as {
      players: Array<{ id: string; rating: number }>;
    };
    // Rating 0 reaches the engine as "unrated" (valid TRF), nothing invented.
    expect(input.players.find((p) => p.id === "late")?.rating).toBe(0);
  });

  test("round 2 with a misconfigured BLANKET_DEFAULT (no default rating) pairs instead of refusing", async () => {
    const res = await run(2, { unratedHandling: "BLANKET_DEFAULT", unratedDefaultRating: null });
    expect(res.ok).toBe(true);
    expect(generatePairings).toHaveBeenCalledTimes(1);
  });

  test("round 2 with BLANKET_DEFAULT configured substitutes the default as before", async () => {
    const res = await run(2, { unratedHandling: "BLANKET_DEFAULT", unratedDefaultRating: 1400 });
    expect(res.ok).toBe(true);
    const input = generatePairings.mock.calls[0][0] as {
      players: Array<{ id: string; rating: number }>;
    };
    expect(input.players.find((p) => p.id === "late")?.rating).toBe(1400);
  });
});

const echo = ((key: string, params?: Record<string, unknown>) =>
  params && Object.keys(params).length > 0 ? `${key}:${JSON.stringify(params)}` : key) as never;
const translators = {
  tc: echo, tp: echo, tsd: echo, tApi: echo, tE: echo, tStages: echo, tBlocks: echo,
} as unknown as RoundTranslators;

/** What round generation passes as `onPreflightFailure` (swiss.ts, swiss-team.ts). */
function generationCtx(overrides: Partial<Tournament> = {}, stageSystem = "SWISS", nextRoundNumber = 1) {
  return {
    id: "t1",
    t: translators,
    tournament: { ...tournament, ...overrides } as Tournament,
    stageSystem: stageSystem as never,
    nextRoundNumber,
  };
}

type Body = {
  code: string;
  error: string;
  count: number;
  affectedNames: string[];
  details: string[];
  block: { code: string; overridable: boolean; detail?: string; workarounds: { id: string; kind: string; href?: string }[] };
};

describe("round generation: the preflight as an explained block (altbach-day FINDING-03)", () => {
  test("round 1, rating required: 409 NO_RATING_FOR_DISPLAY with the lottery first; the dialog's fields kept", async () => {
    const res = await run(1, {}, { onPreflightFailure: (e) => unratedPreflightAnswer(generationCtx(), e) });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    const response = res.response as unknown as { status: number; body: Body };
    expect(response.status).toBe(409);
    expect(response.body).toMatchObject({
      code: "NO_RATING_FOR_DISPLAY",
      count: 1,
      affectedNames: ["late"],
      details: [expect.stringContaining("preflightNoRatingAffected")],
    });
    // The legacy text stays the `error`, the block explains and offers ways out.
    expect(response.body.error).toContain("preflightNoRating");
    expect(response.body.block).toMatchObject({ code: "NO_RATING_FOR_DISPLAY", overridable: false });
    expect(response.body.block.detail).toContain("preflightNoRatingAffected");
    expect(response.body.block.workarounds.map((w) => w.id)).toEqual([
      "drawUnratedLottery",
      "sortUnratedToEnd",
      "changeRatingDisplay",
      "updateRatings",
    ]);
    expect(response.body.block.workarounds[1]).toMatchObject({ kind: "link", href: "/tournaments/t1/edit?tab=other" });
    // The readiness check reads the block back from the answer.
    expect(answeredBlock(res.response)?.code).toBe("NO_RATING_FOR_DISPLAY");
    expect(generatePairings).not.toHaveBeenCalled();
  });

  test("FIDE mode: no lottery offered (C.04.2 wants estimates), the other ways out stay", async () => {
    const ctx = generationCtx({ fideMode: "ACTIVE" });
    const res = await run(1, { fideMode: "ACTIVE" }, { onPreflightFailure: (e) => unratedPreflightAnswer(ctx, e) });
    if (res.ok) throw new Error("expected a refusal");
    const body = (res.response as unknown as { body: Body }).body;
    expect(body.block.workarounds.map((w) => w.id)).toEqual(["sortUnratedToEnd", "changeRatingDisplay", "updateRatings"]);
  });

  test("uniform default rating without a value: BLANKET_DEFAULT_NOT_CONFIGURED, no lottery (it does not apply)", async () => {
    const overrides = { unratedHandling: "BLANKET_DEFAULT", unratedDefaultRating: null } as Partial<Tournament>;
    const ctx = generationCtx(overrides);
    const res = await run(1, overrides, { onPreflightFailure: (e) => unratedPreflightAnswer(ctx, e) });
    if (res.ok) throw new Error("expected a refusal");
    const body = (res.response as unknown as { status: number; body: Body; }).body;
    expect(body.code).toBe("BLANKET_DEFAULT_NOT_CONFIGURED");
    expect(body.block.workarounds.map((w) => w.id)).toEqual(["openSettings", "sortUnratedToEnd", "updateRatings"]);
  });

  test("check mode (readiness): the preflight still refuses, but a field that passes never reaches the engine", async () => {
    const refused = await run(1, {}, { checkOnly: true, onPreflightFailure: (e) => unratedPreflightAnswer(generationCtx(), e) });
    expect(refused.ok).toBe(false);
    const passed = await run(3, {}, { checkOnly: true });
    expect(passed).toEqual({ ok: true, output: { pairings: [], byes: [] } });
    expect(generatePairings).not.toHaveBeenCalled();
  });
});
