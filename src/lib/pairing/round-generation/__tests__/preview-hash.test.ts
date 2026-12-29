/**
 * The pairing preview's hash and token (docs/plans/arbiter-flexibility.md,
 * Phase 5): the same inputs give the same hash, every input that decides the
 * plan changes it, and the token carries exactly the plan that was shown.
 */
import { describe, expect, test } from "vitest";
import {
  canonicalJson,
  computePreviewHash,
  decodePreviewToken,
  encodePreviewToken,
  generationInputsDigest,
  type PreviewOptions,
} from "../preview-hash";
import { makePlan, plannedRound, type GenerationPlan } from "../plan";

function swissPlan(overrides: Partial<{ white: string; black: string; result: "NOT_PLAYED" | "BYE" }> = {}): GenerationPlan {
  const r = makePlan("swiss", "engine", 3, [
    plannedRound(3, {}, [
      {
        boardNumber: 1,
        whitePlayerId: overrides.white ?? "p1",
        blackPlayerId: overrides.black ?? "p2",
        result: overrides.result ?? "NOT_PLAYED",
      },
      { boardNumber: 2, whitePlayerId: "p3", blackPlayerId: null, result: "BYE" },
    ]),
  ], { placeholderRoundId: null });
  if (!r.ok) throw new Error("unreachable");
  return r.plan;
}

const options: PreviewOptions = { manual: false, bracket: null, engine: null, acknowledge: [] };

/** A loaded generation-input snapshot as `loadGenerationInputs` returns it. */
function snapshot() {
  return {
    tournament: {
      id: "t1",
      type: "SWISS",
      status: "IN_PROGRESS",
      rounds: 7,
      pairingEngine: "BBP_PAIRINGS",
      broadcastRevision: 3,
      lastSyncedAt: new Date("2026-11-01T10:00:00Z"),
      updatedAt: new Date("2026-11-01T10:00:00Z"),
    },
    stages: [{ id: "s1", pairingSystem: "SWISS", status: "ACTIVE", config: { b: 1, a: 2 } }],
    players: [
      { id: "p1", name: "A", active: true, ratingNational: 2000, startingRank: 1, firstPortalVisitAt: null, updatedAt: new Date(0) },
      { id: "p2", name: "B", active: true, ratingNational: 1900, startingRank: 2, firstPortalVisitAt: null, updatedAt: new Date(0) },
    ],
    rounds: [{ id: "r1", roundNumber: 1, status: "COMPLETED", updatedAt: new Date(0) }],
    pairings: [{ id: "x1", roundId: "r1", whitePlayerId: "p1", blackPlayerId: "p2", result: "WHITE_WIN", updatedAt: new Date(0) }],
  };
}

describe("canonicalJson", () => {
  test("key order does not matter, dates are ISO strings, undefined keys are dropped", () => {
    expect(canonicalJson({ b: 1, a: { d: new Date("2026-01-01T00:00:00Z"), c: undefined } })).toBe(
      canonicalJson({ a: { d: new Date("2026-01-01T00:00:00Z") }, b: 1 }),
    );
    expect(canonicalJson({ a: [2, 1] })).not.toBe(canonicalJson({ a: [1, 2] }));
    expect(canonicalJson({ d: new Date("2026-01-01T00:00:00Z") })).toBe('{"d":"2026-01-01T00:00:00.000Z"}');
  });
});

describe("generationInputsDigest", () => {
  test("the same inputs give the same digest", () => {
    expect(generationInputsDigest(snapshot())).toBe(generationInputsDigest(snapshot()));
  });

  test("timestamps of the write itself and volatile columns do not count", () => {
    const a = snapshot();
    const b = snapshot();
    b.tournament.updatedAt = new Date("2026-11-30T00:00:00Z");
    b.tournament.broadcastRevision = 9;
    b.tournament.lastSyncedAt = new Date("2026-11-30T00:00:00Z");
    b.players[0].updatedAt = new Date("2026-11-30T00:00:00Z");
    b.players[0].firstPortalVisitAt = new Date("2026-11-30T00:00:00Z") as never;
    b.rounds[0].updatedAt = new Date("2026-11-30T00:00:00Z");
    expect(generationInputsDigest(b)).toBe(generationInputsDigest(a));
  });

  test.each([
    ["a result changed", (s: ReturnType<typeof snapshot>) => { s.pairings[0].result = "DRAW"; }],
    ["a player withdrawn", (s: ReturnType<typeof snapshot>) => { s.players[1].active = false; }],
    ["a player added", (s: ReturnType<typeof snapshot>) => {
      s.players.push({ id: "p3", name: "C", active: true, ratingNational: 1800, startingRank: 3, firstPortalVisitAt: null, updatedAt: new Date(0) });
    }],
    ["a rating changed", (s: ReturnType<typeof snapshot>) => { s.players[0].ratingNational = 2001; }],
    ["the starting order changed", (s: ReturnType<typeof snapshot>) => { s.players[0].startingRank = 2; s.players[1].startingRank = 1; }],
    ["a round status changed", (s: ReturnType<typeof snapshot>) => { s.rounds[0].status = "IN_PROGRESS"; }],
    ["a setting changed", (s: ReturnType<typeof snapshot>) => { s.tournament.rounds = 9; }],
    ["the engine changed", (s: ReturnType<typeof snapshot>) => { s.tournament.pairingEngine = "JAVAFO"; }],
    ["the stage config changed", (s: ReturnType<typeof snapshot>) => { s.stages[0].config = { b: 2, a: 2 }; }],
  ])("%s → another digest", (_label, change) => {
    const changed = snapshot();
    change(changed);
    expect(generationInputsDigest(changed)).not.toBe(generationInputsDigest(snapshot()));
  });
});

describe("computePreviewHash", () => {
  const base = { tournamentId: "t1", options, inputsDigest: "d1", plan: swissPlan() };

  test("the same inputs and plan give the same hash", () => {
    expect(computePreviewHash(base)).toBe(computePreviewHash({ ...base, plan: swissPlan() }));
    expect(computePreviewHash(base)).toMatch(/^[0-9a-f]{64}$/);
  });

  test.each([
    ["another tournament", { tournamentId: "t2" }],
    ["changed inputs", { inputsDigest: "d2" }],
    ["another pairing", { plan: swissPlan({ black: "p4" }) }],
    ["swapped colours", { plan: swissPlan({ white: "p2", black: "p1" }) }],
    ["a hand-made round", { options: { ...options, manual: true } }],
    ["another bracket side", { options: { ...options, manual: true, bracket: "LOSER" } }],
    ["the other engine", { options: { ...options, engine: "JAVAFO" } }],
    ["an acknowledged block", { options: { ...options, acknowledge: ["ROUNDS_LIMIT_REACHED"] } }],
  ])("%s → another hash", (_label, change) => {
    expect(computePreviewHash({ ...base, ...change } as typeof base)).not.toBe(computePreviewHash(base));
  });

  test("acknowledgements are a set: their order does not matter", () => {
    const a = computePreviewHash({ ...base, options: { ...options, acknowledge: ["A", "B"] } });
    const b = computePreviewHash({ ...base, options: { ...options, acknowledge: ["B", "A"] } });
    expect(a).toBe(b);
  });
});

describe("preview token", () => {
  const plan = swissPlan();
  const hash = computePreviewHash({ tournamentId: "t1", options, inputsDigest: "d1", plan });

  test("a plan is plain JSON: it survives serialisation unchanged", () => {
    expect(JSON.parse(JSON.stringify(plan))).toEqual(plan);
  });

  test("the token carries exactly the plan", () => {
    const token = encodePreviewToken(plan, hash);
    expect(decodePreviewToken(token, hash)).toEqual(plan);
  });

  test("a token is bound to its hash", () => {
    const token = encodePreviewToken(plan, hash);
    expect(decodePreviewToken(token, "0".repeat(64))).toBeNull();
  });

  test("a changed plan inside the token is refused", () => {
    const token = encodePreviewToken(plan, hash);
    const forged = encodePreviewToken(swissPlan({ black: "p4" }), hash).split(".")[1];
    const [v, , mac] = token.split(".");
    expect(decodePreviewToken(`${v}.${forged}.${mac}`, hash)).toBeNull();
  });

  test("garbage is refused, not thrown", () => {
    expect(decodePreviewToken("nonsense", hash)).toBeNull();
    expect(decodePreviewToken("", hash)).toBeNull();
    expect(decodePreviewToken("v1.!!!.???", hash)).toBeNull();
  });
});
