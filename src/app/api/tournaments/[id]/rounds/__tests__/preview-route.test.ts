/**
 * POST /api/tournaments/[id]/rounds — the pairing preview and its commit
 * (docs/plans/arbiter-flexibility.md, Phase 5), route level.
 *
 * The prelude runs for real against a database mock whose every mutating
 * method throws, so "the preview writes nothing" is checked statement by
 * statement; the generators' `plan()` / `persist()` are stubbed here (each
 * generator's preview, no-write proof and commit-equals-preview run on real
 * Postgres in pairing-preview.integration.test.ts).
 */
import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 })),
  },
}));
vi.mock("@/lib/auth-helpers", () => ({ requireTournamentAccess: vi.fn() }));
vi.mock("next-intl/server", () => ({ getTranslations: vi.fn(async () => (key: string) => key) }));
vi.mock("@/lib/backup", () => ({ createAutoBackup: vi.fn(async () => undefined) }));
vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn(async () => undefined),
  userActor: vi.fn(() => ({ kind: "USER", id: "u1" })),
}));
vi.mock("@/lib/notify/round-published", () => ({ notifyRoundPublished: vi.fn(async () => undefined) }));
vi.mock("@/lib/pairing/preflight-sort-check", () => ({ checkPairingOrder: vi.fn(async () => null) }));
vi.mock("@/lib/pairing/round-generation/preview-inputs", () => ({
  loadGenerationInputsDigest: vi.fn(async () => inputs.digest),
}));
vi.mock("@/lib/pairing/round-generation/dispatch", () => ({
  planRoundGeneration: vi.fn(),
  persistRoundGeneration: vi.fn(),
  generateRounds: vi.fn(),
}));

/** Reads answer the fixtures; every write throws (and is recorded). */
const writes: string[] = [];
const fixtures: Record<string, Record<string, unknown>> = {};
const WRITE_METHODS = new Set([
  "create", "createMany", "createManyAndReturn", "update", "updateMany", "updateManyAndReturn",
  "upsert", "delete", "deleteMany", "$executeRaw", "$executeRawUnsafe", "$transaction",
]);
function model(name: string) {
  return new Proxy({}, {
    get(_t, method: string) {
      if (WRITE_METHODS.has(method)) {
        return vi.fn(async () => {
          writes.push(`${name}.${method}`);
          throw new Error(`write: ${name}.${method}`);
        });
      }
      return vi.fn(async (...args: unknown[]) => {
        const f = fixtures[name]?.[method];
        if (typeof f === "function") return (f as (...a: unknown[]) => unknown)(...args);
        if (f !== undefined) return f;
        return method === "findMany" ? [] : method === "count" ? 0 : null;
      });
    },
  });
}
vi.mock("@/lib/db", () => ({
  db: new Proxy({}, {
    get(_t, prop: string) {
      if (WRITE_METHODS.has(prop)) {
        return vi.fn(async () => {
          writes.push(prop);
          throw new Error(`write: ${prop}`);
        });
      }
      if (prop === "$queryRaw") return vi.fn(async () => []);
      return model(prop);
    },
  }),
}));

const inputs = { digest: "digest-1" };

import { POST } from "../route";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { createAutoBackup } from "@/lib/backup";
import { logAudit } from "@/lib/audit";
import {
  generateRounds,
  persistRoundGeneration,
  planRoundGeneration,
} from "@/lib/pairing/round-generation/dispatch";
import { makePlan, plannedRound, type GenerationPlan } from "@/lib/pairing/round-generation/plan";
import { stageRowFor } from "./helpers/stage-mock";

type Res = { status: number; body: Record<string, unknown> };

const players = [
  { id: "p1", name: "Anna", title: null, ratingNational: 2100, ratingInternational: 2050, startingRank: 1 },
  { id: "p2", name: "Bert", title: "FM", ratingNational: 2000, ratingInternational: 0, startingRank: 2 },
  { id: "p3", name: "Cleo", title: null, ratingNational: 1900, ratingInternational: 0, startingRank: 3 },
];

function tournament(over: Record<string, unknown> = {}) {
  return {
    id: "t1",
    type: "SWISS",
    status: "IN_PROGRESS",
    rounds: 5,
    pointsForBye: 1,
    pointsForRequestedBye: 0.5,
    sortingDisplay: "NATIONAL_RATING",
    unratedHandling: "SORT_TO_END",
    fideMode: "NONE",
    pairingEngine: "BBP_PAIRINGS",
    ...over,
  };
}

/** Round 2 of a Swiss after round 1 (Anna beat Bert, Cleo had the bye). */
function swissPlan(): GenerationPlan {
  const r = makePlan("swiss", "engine", 2, [
    plannedRound(2, {}, [
      { boardNumber: 1, whitePlayerId: "p3", blackPlayerId: "p1", result: "NOT_PLAYED" },
      { boardNumber: 2, whitePlayerId: "p2", blackPlayerId: null, result: "BYE" },
    ]),
  ], { placeholderRoundId: null });
  if (!r.ok) throw new Error("unreachable");
  return r.plan;
}

function setup(t = tournament(), lastRound: number | null = 1) {
  fixtures.tournament = { findUnique: t };
  fixtures.stage = { findMany: [stageRowFor(t as never)] };
  fixtures.round = {
    // The earliest unfinished round: none. The last paired round: `lastRound`.
    findFirst: (args: { where?: { status?: unknown } }) =>
      args?.where && "status" in args.where && (args.where.status as { not?: string })?.not === "PENDING" && lastRound
        ? { id: `r${lastRound}`, roundNumber: lastRound, status: "COMPLETED" }
        : null,
    findMany: [
      {
        roundNumber: 1,
        pairings: [
          { whitePlayerId: "p1", blackPlayerId: "p2", result: "WHITE_WIN" },
          { whitePlayerId: "p3", blackPlayerId: null, result: "BYE" },
        ],
        teamPairings: [],
      },
    ],
  };
  fixtures.player = { findMany: players };
  fixtures.team = { findMany: [] };
}

function post(query: string, body?: unknown): Promise<Res> {
  return POST(
    {
      url: `https://test/api/tournaments/t1/rounds${query}`,
      json: () => (body === undefined ? Promise.reject(new Error("no body")) : Promise.resolve(body)),
    } as unknown as Request,
    { params: Promise.resolve({ id: "t1" }) },
  ) as unknown as Promise<Res>;
}

beforeEach(() => {
  vi.clearAllMocks();
  writes.length = 0;
  inputs.digest = "digest-1";
  for (const k of Object.keys(fixtures)) delete fixtures[k];
  vi.mocked(requireTournamentAccess).mockResolvedValue({ permission: "OWNER", session: { user: { id: "u1" } } } as never);
  vi.mocked(planRoundGeneration).mockResolvedValue({ ok: true, plan: swissPlan() });
  vi.mocked(persistRoundGeneration).mockResolvedValue({ status: 201, body: { id: "r2", roundNumber: 2 } } as never);
  vi.mocked(generateRounds).mockResolvedValue({ status: 201, body: { id: "r2" } } as never);
  setup();
});

describe("POST /rounds?preview=1", () => {
  test("answers the plan for display, a hash and a token — and writes nothing", async () => {
    const res = await post("?preview=1");

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      preview: true,
      ready: true,
      roundNumber: 2,
      pairingSystem: "SWISS",
      manual: false,
      outcome: "rounds",
      blocks: [],
      refusal: null,
    });
    expect(res.body.previewHash).toMatch(/^[0-9a-f]{64}$/);
    expect(typeof res.body.previewToken).toBe("string");
    const [round] = res.body.rounds as Array<{ roundNumber: number; pairings: Array<Record<string, unknown>> }>;
    expect(round.roundNumber).toBe(2);
    expect(round.pairings).toEqual([
      expect.objectContaining({
        boardNumber: 1,
        result: "NOT_PLAYED",
        whitePlayer: expect.objectContaining({ id: "p3", name: "Cleo", startingRank: 3 }),
        blackPlayer: expect.objectContaining({ id: "p1", name: "Anna", ratingNational: 2100 }),
      }),
      expect.objectContaining({
        boardNumber: 2,
        result: "BYE",
        whitePlayer: expect.objectContaining({ id: "p2", name: "Bert" }),
        blackPlayer: null,
      }),
    ]);
    // Points before the round, per player.
    expect(res.body.scoresBefore).toEqual({ p1: 1, p2: 0, p3: 1 });

    expect(writes).toEqual([]);
    expect(createAutoBackup).not.toHaveBeenCalled();
    expect(logAudit).not.toHaveBeenCalled();
    expect(persistRoundGeneration).not.toHaveBeenCalled();
    expect(generateRounds).not.toHaveBeenCalled();
  });

  test("the same state previews to the same hash", async () => {
    const a = await post("?preview=1");
    const b = await post("?preview=1");
    expect(a.body.previewHash).toBe(b.body.previewHash);
  });

  test("a class-i block is reported, not accepted: no plan, nothing written", async () => {
    setup(tournament({ rounds: 1 }));
    const res = await post("?preview=1");

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ ready: false, previewHash: null, previewToken: null, rounds: [] });
    expect(res.body.blocks).toEqual([
      expect.objectContaining({
        code: "ROUNDS_LIMIT_REACHED",
        acknowledged: false,
        block: expect.objectContaining({ code: "ROUNDS_LIMIT_REACHED", overridable: true }),
      }),
    ]);
    expect(planRoundGeneration).not.toHaveBeenCalled();
    expect(writes).toEqual([]);
  });

  test("with acknowledge, the preview plans against the state after accepting — still writing nothing", async () => {
    setup(tournament({ rounds: 1 }));
    const res = await post("?preview=1", { acknowledge: ["ROUNDS_LIMIT_REACHED"] });

    expect(res.body).toMatchObject({ ready: true });
    expect(res.body.blocks).toEqual([
      expect.objectContaining({ code: "ROUNDS_LIMIT_REACHED", acknowledged: true }),
    ]);
    const ctx = vi.mocked(planRoundGeneration).mock.calls[0][0];
    expect(ctx.tournament.rounds).toBe(2);
    expect(writes).toEqual([]);
    expect(createAutoBackup).not.toHaveBeenCalled();
    expect(logAudit).not.toHaveBeenCalled();
  });

  test("a class-ii block of the prelude is reported with its workarounds", async () => {
    fixtures.round = {
      findFirst: (args: { where?: { status?: { notIn?: string[] } } }) =>
        args?.where?.status?.notIn ? { roundNumber: 1, status: "IN_PROGRESS" } : { roundNumber: 1 },
      findMany: [],
    };
    const res = await post("?preview=1");

    expect(res.body.ready).toBe(false);
    const [block] = res.body.blocks as Array<{ code: string; block: { workarounds: Array<{ id: string }> } }>;
    expect(block.code).toBe("PREVIOUS_ROUND_INCOMPLETE");
    expect(block.block.workarounds.map((w) => w.id)).toEqual(["enterResults", "forceCompleteRound", "pairManually"]);
  });

  test("an engine-only problem (no legal pairing) is an explained block with its way out", async () => {
    vi.mocked(planRoundGeneration).mockResolvedValue({
      ok: false,
      response: {
        status: 409,
        body: {
          error: "no valid pairing",
          code: "ENGINE_FAILED",
          block: { code: "ENGINE_FAILED", overridable: false, workarounds: [{ id: "pairManually" }, { id: "tryOtherEngine" }] },
        },
      } as never,
    });
    const res = await post("?preview=1");

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ ready: false, previewHash: null, refusal: null });
    expect(res.body.blocks).toEqual([
      expect.objectContaining({
        code: "ENGINE_FAILED",
        acknowledged: false,
        block: expect.objectContaining({ workarounds: [{ id: "pairManually" }, { id: "tryOtherEngine" }] }),
      }),
    ]);
    expect(writes).toEqual([]);
  });

  test("a plain refusal of the generator (rating preflight) comes back as the refusal", async () => {
    vi.mocked(planRoundGeneration).mockResolvedValue({
      ok: false,
      response: { status: 400, body: { error: "preflight", code: "MISSING_RATINGS" } } as never,
    });
    const res = await post("?preview=1");

    expect(res.body).toMatchObject({
      ready: false,
      blocks: [],
      refusal: { status: 400, error: "preflight", code: "MISSING_RATINGS" },
    });
  });

  test("a decided bracket previews as completing the tournament", async () => {
    const decided = makePlan("complete-bracket", "decided", 4, [], {}, "completeTournament");
    if (!decided.ok) throw new Error("unreachable");
    vi.mocked(planRoundGeneration).mockResolvedValue(decided);
    const res = await post("?preview=1");
    expect(res.body).toMatchObject({ ready: true, outcome: "completeTournament", rounds: [] });
  });

  test("the unrated lottery is not previewed (it draws when the round is created)", async () => {
    setup(tournament({ unratedHandling: "ESTIMATE_REQUIRED" }), null);
    const res = await post("?preview=1&unratedLottery=1");
    expect(res.body).toMatchObject({ ready: false, refusal: { status: 400, code: "PREVIEW_UNRATED_LOTTERY" } });
    expect(writes).toEqual([]);
  });

  // Final review, finding 10: the lottery's refusals are blocks of the preview too.
  test("the unrated lottery where it does not apply: reported as the UNRATED_LOTTERY_NOT_APPLICABLE block", async () => {
    setup(tournament({ unratedHandling: "SORT_TO_END" }), null);
    const res = await post("?preview=1&unratedLottery=1");
    expect(res.body).toMatchObject({ ready: false, refusal: null });
    expect((res.body.blocks as Array<{ code: string }>).map((b) => b.code)).toEqual(["UNRATED_LOTTERY_NOT_APPLICABLE"]);
    expect(writes).toEqual([]);
  });

  test("the unrated lottery under FIDE mode: reported as the FIDE_UNRATED_LOTTERY block", async () => {
    setup(tournament({ unratedHandling: "ESTIMATE_REQUIRED", fideMode: "ACTIVE" }), null);
    const res = await post("?preview=1&unratedLottery=1");
    expect(res.body).toMatchObject({ ready: false, refusal: null });
    const blocks = res.body.blocks as Array<{ code: string; block: { code: string } }>;
    expect(blocks.map((b) => b.block.code)).toEqual(["FIDE_UNRATED_LOTTERY"]);
    expect(writes).toEqual([]);
  });
});

describe("POST /rounds with previewHash — commit exactly the previewed plan", () => {
  async function preview(query = "", body: Record<string, unknown> = {}) {
    const res = await post(`?preview=1${query ? `&${query}` : ""}`, body);
    vi.mocked(planRoundGeneration).mockClear();
    return { previewHash: res.body.previewHash as string, previewToken: res.body.previewToken as string };
  }

  test("persists the previewed plan without planning again (the engine does not run twice)", async () => {
    const commit = await preview();
    const res = await post("", commit);

    expect(res.status).toBe(201);
    expect(planRoundGeneration).not.toHaveBeenCalled();
    expect(persistRoundGeneration).toHaveBeenCalledTimes(1);
    expect(vi.mocked(persistRoundGeneration).mock.calls[0][1]).toEqual(swissPlan());
    // The generation's own writes: the auto-backup, as without a preview.
    expect(createAutoBackup).toHaveBeenCalledWith("t1", "PAIRING_GENERATION");
  });

  test.each([
    ["a player added", "digest-player-added"],
    ["a player withdrawn", "digest-player-withdrawn"],
    ["a result changed", "digest-result-changed"],
    ["a setting changed", "digest-setting-changed"],
    ["a round created meanwhile", "digest-round-created"],
  ])("%s since the preview → 409 PREVIEW_STALE, nothing written", async (_label, digest) => {
    const commit = await preview();
    inputs.digest = digest;
    const res = await post("", commit);

    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      code: "PREVIEW_STALE",
      error: "previewStale",
      block: { code: "PREVIEW_STALE", overridable: false, workarounds: [expect.objectContaining({ id: "previewAgain" })] },
    });
    expect(persistRoundGeneration).not.toHaveBeenCalled();
    expect(createAutoBackup).not.toHaveBeenCalled();
    expect(writes).toEqual([]);
  });

  test("other acknowledgements than the preview's → PREVIEW_STALE", async () => {
    setup(tournament({ rounds: 1 }));
    const commit = await preview("", { acknowledge: ["ROUNDS_LIMIT_REACHED"] });
    const res = await post("", commit);
    expect(res.body.code).toBe("PREVIEW_STALE");
  });

  test("a plan changed inside the token → PREVIEW_STALE", async () => {
    const commit = await preview();
    const [v, payload, mac] = commit.previewToken.split(".");
    const forged = `${v}.${payload.slice(0, 10)}${payload[10] === "A" ? "B" : "A"}${payload.slice(11)}.${mac}`;
    const res = await post("", { ...commit, previewToken: forged });
    expect(res.body.code).toBe("PREVIEW_STALE");
    expect(persistRoundGeneration).not.toHaveBeenCalled();
  });

  test("a hash without its token → PREVIEW_STALE", async () => {
    const commit = await preview();
    const res = await post("", { previewHash: commit.previewHash });
    expect(res.body.code).toBe("PREVIEW_STALE");
  });

  test("a second commit racing the first (unique round number) → PREVIEW_STALE, not a 500", async () => {
    const commit = await preview();
    vi.mocked(persistRoundGeneration).mockRejectedValue(
      Object.assign(new Error("Unique constraint failed"), { code: "P2002" }),
    );
    const res = await post("", commit);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("PREVIEW_STALE");
  });
});

describe("POST /rounds without previewHash", () => {
  test("generates exactly as before: plan and persist in one request, no digest read", async () => {
    const { loadGenerationInputsDigest } = await import("@/lib/pairing/round-generation/preview-inputs");
    const res = await post("", { acknowledge: [] });
    expect(res.status).toBe(201);
    expect(generateRounds).toHaveBeenCalledTimes(1);
    expect(loadGenerationInputsDigest).not.toHaveBeenCalled();
    expect(createAutoBackup).toHaveBeenCalledWith("t1", "PAIRING_GENERATION");
  });
});
