/**
 * Arbiter cases for "preview the round, then create exactly that round"
 * (docs/plans/arbiter-flexibility.md, Phase 5; preview-hash.ts, preview.ts):
 * the arbiter previews a random round-robin draw or a Swiss round, looks at
 * it, clicks create — and gets that round, or PREVIEW_STALE when anything
 * that decides it changed meanwhile. Never a different round, never a forged
 * one.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("@/lib/db", () => ({ db: {} }));

import {
  canonicalJson,
  computePreviewHash,
  decodePreviewToken,
  encodePreviewToken,
  generationInputsDigest,
  type PreviewOptions,
} from "../preview-hash";
import { makePlan, plannedRound, type GenerationPlan, type PlannedRound } from "../plan";
import { generationOptions, isPreviewRequest, parsePreviewCommit, verifiedPreviewPlan } from "../preview";

const options: PreviewOptions = { manual: false, bracket: null, engine: null, acknowledge: [] };

function plan(rounds: PlannedRound[], generator: GenerationPlan["generator"] = "round-robin", next = 1): GenerationPlan {
  const r = makePlan(generator, "standard", next, rounds, { totalRounds: rounds.length });
  if (!r.ok) throw new Error("unreachable");
  return r.plan;
}

/** A 4-player round robin: 3 rounds of 2 games (Berger, C.05 table for 4). */
const RR4 = plan([
  plannedRound(1, {}, [
    { boardNumber: 1, whitePlayerId: "p1", blackPlayerId: "p4", result: "NOT_PLAYED" },
    { boardNumber: 2, whitePlayerId: "p2", blackPlayerId: "p3", result: "NOT_PLAYED" },
  ]),
  plannedRound(2, {}, [
    { boardNumber: 1, whitePlayerId: "p4", blackPlayerId: "p3", result: "NOT_PLAYED" },
    { boardNumber: 2, whitePlayerId: "p1", blackPlayerId: "p2", result: "NOT_PLAYED" },
  ]),
  plannedRound(3, {}, [
    { boardNumber: 1, whitePlayerId: "p2", blackPlayerId: "p4", result: "NOT_PLAYED" },
    { boardNumber: 2, whitePlayerId: "p3", blackPlayerId: "p1", result: "NOT_PLAYED" },
  ]),
]);

const hashOf = (p: GenerationPlan, over: Partial<{ tournamentId: string; options: PreviewOptions; inputsDigest: string }> = {}) =>
  computePreviewHash({ tournamentId: "T1", options, inputsDigest: "D1", plan: p, ...over });

describe("canonicalJson — corner values", () => {
  test("nested key order does not matter at any depth", () => {
    expect(canonicalJson({ a: { z: 1, y: { q: 1, p: 2 } } })).toBe(canonicalJson({ a: { y: { p: 2, q: 1 }, z: 1 } }));
  });

  test("bigint is serialized as its decimal string, not thrown", () => {
    expect(canonicalJson({ n: BigInt("9007199254740993") })).toBe('{"n":"9007199254740993"}');
  });

  test("a Decimal-like value goes through its toJSON", () => {
    expect(canonicalJson({ pts: { toJSON: () => "1.5" } })).toBe('{"pts":"1.5"}');
  });

  test("null is kept (a NULL column counts), undefined is dropped", () => {
    expect(canonicalJson({ a: null, b: undefined })).toBe('{"a":null}');
  });

  test("umlauts and RTL names are kept as text", () => {
    expect(JSON.parse(canonicalJson({ name: "Jürgen Müßig / محمد" }))).toEqual({ name: "Jürgen Müßig / محمد" });
  });
});

describe("generationInputsDigest — what makes a preview stale", () => {
  const snap = () => ({
    tournament: { id: "T1", rounds: 7, createdAt: new Date(0), claimCode: "X", preferredLocale: "de" },
    players: [
      { id: "p1", active: true, startingRank: 1, preferredLocale: "de", acceptedRulesVersion: 1, acceptedPrivacyVersion: 1 },
      { id: "p2", active: true, startingRank: 2, preferredLocale: null, acceptedRulesVersion: null, acceptedPrivacyVersion: null },
    ],
    excludedRounds: [] as { id: string; playerId: string; status: string }[],
    forbiddenPairs: [] as { id: string; playerAId: string; playerBId: string }[],
  });

  test("a player opening the portal, choosing a language or accepting the rules does not make the preview stale", () => {
    const b = snap();
    b.players[1].preferredLocale = "en";
    b.players[1].acceptedRulesVersion = 3;
    b.players[1].acceptedPrivacyVersion = 2;
    b.tournament.claimCode = "Y";
    b.tournament.createdAt = new Date(1);
    expect(generationInputsDigest(b)).toBe(generationInputsDigest(snap()));
  });

  test("a bye request approved meanwhile makes it stale", () => {
    const b = snap();
    b.excludedRounds.push({ id: "e1", playerId: "p2", status: "APPROVED" });
    expect(generationInputsDigest(b)).not.toBe(generationInputsDigest(snap()));
  });

  test("a bye request changing from PENDING to APPROVED makes it stale", () => {
    const a = snap();
    a.excludedRounds.push({ id: "e1", playerId: "p2", status: "PENDING" });
    const b = snap();
    b.excludedRounds.push({ id: "e1", playerId: "p2", status: "APPROVED" });
    expect(generationInputsDigest(b)).not.toBe(generationInputsDigest(a));
  });

  test("a forbidden pair added meanwhile makes it stale", () => {
    const b = snap();
    b.forbiddenPairs.push({ id: "f1", playerAId: "p1", playerBId: "p2" });
    expect(generationInputsDigest(b)).not.toBe(generationInputsDigest(snap()));
  });

  test("a table that was empty vs absent are different inputs", () => {
    const { forbiddenPairs: _drop, ...without } = snap();
    expect(generationInputsDigest(without)).not.toBe(generationInputsDigest(snap()));
  });

  test("a deleted tournament (null row) digests without a throw", () => {
    expect(generationInputsDigest({ tournament: null, players: [] })).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("computePreviewHash — options that decide the round", () => {
  test("acknowledging the same block twice is the same as once", () => {
    expect(hashOf(RR4, { options: { ...options, acknowledge: ["ROUNDS_LIMIT_REACHED", "ROUNDS_LIMIT_REACHED"] } })).toBe(
      hashOf(RR4, { options: { ...options, acknowledge: ["ROUNDS_LIMIT_REACHED"] } }),
    );
  });

  test("a regenerate preview of round 3 differs from one of round 4, and keep-paired from full", () => {
    const r3 = hashOf(RR4, { options: { ...options, regenerate: { roundNumber: 3, keepPaired: false } } });
    expect(r3).not.toBe(hashOf(RR4, { options: { ...options, regenerate: { roundNumber: 4, keepPaired: false } } }));
    expect(r3).not.toBe(hashOf(RR4, { options: { ...options, regenerate: { roundNumber: 3, keepPaired: true } } }));
    expect(r3).not.toBe(hashOf(RR4));
  });

  test("a different round of a whole schedule (round 3 swapped colours) changes the hash", () => {
    const swapped = structuredClone(RR4);
    const g = swapped.rounds[2].pairings[1];
    [g.whitePlayerId, g.blackPlayerId] = [g.blackPlayerId as string, g.whitePlayerId];
    expect(hashOf(swapped)).not.toBe(hashOf(RR4));
  });

  test("the board order of a round counts (board 1 is the top board)", () => {
    const reordered = structuredClone(RR4);
    reordered.rounds[0].pairings.reverse();
    expect(hashOf(reordered)).not.toBe(hashOf(RR4));
  });

  test("the plan's data counts (e.g. a placeholder to reuse)", () => {
    const other = structuredClone(RR4);
    other.data = { totalRounds: 4 };
    expect(hashOf(other)).not.toBe(hashOf(RR4));
  });
});

describe("the preview token", () => {
  const secrets = { AUTH_SECRET: process.env.AUTH_SECRET, NEXTAUTH_SECRET: process.env.NEXTAUTH_SECRET };
  afterEach(() => {
    if (secrets.AUTH_SECRET === undefined) delete process.env.AUTH_SECRET;
    else process.env.AUTH_SECRET = secrets.AUTH_SECRET;
    if (secrets.NEXTAUTH_SECRET === undefined) delete process.env.NEXTAUTH_SECRET;
    else process.env.NEXTAUTH_SECRET = secrets.NEXTAUTH_SECRET;
  });

  test("a whole round-robin schedule (several rounds) travels unchanged", () => {
    const hash = hashOf(RR4);
    expect(decodePreviewToken(encodePreviewToken(RR4, hash), hash)).toEqual(RR4);
  });

  test("names and ids with umlauts survive the compression", () => {
    const p = plan([plannedRound(1, {}, [{ boardNumber: 1, whitePlayerId: "jörg-ä", blackPlayerId: "سارة", result: "NOT_PLAYED" }])]);
    const hash = hashOf(p);
    expect(decodePreviewToken(encodePreviewToken(p, hash), hash)).toEqual(p);
  });

  test("a large Swiss round of 500 players (250 boards) fits and decodes", () => {
    const rows = Array.from({ length: 250 }, (_, i) => ({
      boardNumber: i + 1,
      whitePlayerId: `p${2 * i + 1}`,
      blackPlayerId: `p${2 * i + 2}`,
      result: "NOT_PLAYED" as const,
    }));
    const p = plan([plannedRound(5, {}, rows)], "swiss", 5);
    const hash = hashOf(p);
    const token = encodePreviewToken(p, hash);
    expect(decodePreviewToken(token, hash)?.rounds[0].pairings).toHaveLength(250);
  });

  test("a token signed under another deployment secret is refused", () => {
    process.env.AUTH_SECRET = "secret-a";
    const hash = hashOf(RR4);
    const token = encodePreviewToken(RR4, hash);
    process.env.AUTH_SECRET = "secret-b";
    expect(decodePreviewToken(token, hash)).toBeNull();
    process.env.AUTH_SECRET = "secret-a";
    expect(decodePreviewToken(token, hash)).toEqual(RR4);
  });

  test("NEXTAUTH_SECRET is the fallback signing secret: two instances with it accept each other's tokens", () => {
    delete process.env.AUTH_SECRET;
    process.env.NEXTAUTH_SECRET = "shared";
    const hash = hashOf(RR4);
    const token = encodePreviewToken(RR4, hash);
    expect(decodePreviewToken(token, hash)).toEqual(RR4);
  });

  test("another version prefix is refused", () => {
    const hash = hashOf(RR4);
    const [, payload, mac] = encodePreviewToken(RR4, hash).split(".");
    expect(decodePreviewToken(`v2.${payload}.${mac}`, hash)).toBeNull();
  });

  test("an extra segment is refused", () => {
    const hash = hashOf(RR4);
    expect(decodePreviewToken(`${encodePreviewToken(RR4, hash)}.x`, hash)).toBeNull();
  });

  test("a truncated signature is refused (no throw on unequal lengths)", () => {
    const hash = hashOf(RR4);
    expect(decodePreviewToken(encodePreviewToken(RR4, hash).slice(0, -3), hash)).toBeNull();
  });

  test("a non-string token is refused", () => {
    expect(decodePreviewToken(undefined as unknown as string, "h")).toBeNull();
    expect(decodePreviewToken(42 as unknown as string, "h")).toBeNull();
  });

  test("a correctly signed payload that is not a plan (wrong version) is refused", () => {
    const fake = { ...RR4, version: 2 } as unknown as GenerationPlan;
    const hash = hashOf(RR4);
    expect(decodePreviewToken(encodePreviewToken(fake, hash), hash)).toBeNull();
  });

  test("a correctly signed payload without rounds is refused", () => {
    const fake = { ...RR4, rounds: null } as unknown as GenerationPlan;
    const hash = hashOf(RR4);
    expect(decodePreviewToken(encodePreviewToken(fake, hash), hash)).toBeNull();
  });
});

describe("verifiedPreviewPlan — the commit's check", () => {
  const commitFor = (p: GenerationPlan, over: Parameters<typeof hashOf>[1] = {}) => {
    const previewHash = hashOf(p, over);
    return { previewHash, previewToken: encodePreviewToken(p, previewHash) };
  };

  test("nothing changed: the previewed plan is committed", () => {
    expect(verifiedPreviewPlan({ id: "T1", commit: commitFor(RR4), options, inputsDigest: "D1" })).toEqual(RR4);
  });

  test("a result entered since the preview (new digest): stale", () => {
    expect(verifiedPreviewPlan({ id: "T1", commit: commitFor(RR4), options, inputsDigest: "D2" })).toBeNull();
  });

  test("the commit posted to another tournament: stale", () => {
    expect(verifiedPreviewPlan({ id: "T2", commit: commitFor(RR4), options, inputsDigest: "D1" })).toBeNull();
  });

  test("previewed as a hand-made round, committed as an engine round: stale", () => {
    const commit = commitFor(RR4, { options: { ...options, manual: true } });
    expect(verifiedPreviewPlan({ id: "T1", commit, options, inputsDigest: "D1" })).toBeNull();
  });

  test("previewed with the round limit accepted, committed without the acknowledgement: stale", () => {
    const commit = commitFor(RR4, { options: { ...options, acknowledge: ["ROUNDS_LIMIT_REACHED"] } });
    expect(verifiedPreviewPlan({ id: "T1", commit, options, inputsDigest: "D1" })).toBeNull();
  });

  test("acknowledgements given in another order at commit time: still the same round", () => {
    const commit = commitFor(RR4, { options: { ...options, acknowledge: ["A", "B"] } });
    expect(verifiedPreviewPlan({ id: "T1", commit, options: { ...options, acknowledge: ["B", "A"] }, inputsDigest: "D1" })).toEqual(RR4);
  });

  test("a client that swaps in another validly-signed token of the same tournament: refused", () => {
    const a = commitFor(RR4);
    const other = plan([plannedRound(1, {}, [{ boardNumber: 1, whitePlayerId: "p1", blackPlayerId: "p2", result: "NOT_PLAYED" }])]);
    const b = commitFor(other);
    expect(verifiedPreviewPlan({ id: "T1", commit: { previewHash: a.previewHash, previewToken: b.previewToken }, options, inputsDigest: "D1" })).toBeNull();
  });

  test("an empty token: stale", () => {
    const { previewHash } = commitFor(RR4);
    expect(verifiedPreviewPlan({ id: "T1", commit: { previewHash, previewToken: "" }, options, inputsDigest: "D1" })).toBeNull();
  });
});

describe("generationOptions — the request's options", () => {
  test("?manual=1&bracket=LOSER: a hand-made loser-bracket round", () => {
    expect(generationOptions(new URLSearchParams("manual=1&bracket=LOSER"), new Set())).toEqual({
      manual: true,
      bracket: "LOSER",
      engine: null,
      acknowledge: [],
    });
  });

  test("?bracket= without manual is ignored (an engine round has no side to pick)", () => {
    expect(generationOptions(new URLSearchParams("bracket=LOSER"), new Set()).bracket).toBeNull();
  });

  test.each(["true", "0", "yes", ""])("?manual=%s is not a hand-made round", (value) => {
    expect(generationOptions(new URLSearchParams(`manual=${value}`), new Set()).manual).toBe(false);
  });

  test("the acknowledgements are sorted", () => {
    expect(generationOptions(new URLSearchParams(), new Set(["ROUNDS_LIMIT_REACHED", "PARTICIPANTS_NOT_SORTED"])).acknowledge).toEqual([
      "PARTICIPANTS_NOT_SORTED",
      "ROUNDS_LIMIT_REACHED",
    ]);
  });

  test("?engine=JAVAFO is kept for the hash", () => {
    expect(generationOptions(new URLSearchParams("engine=JAVAFO"), new Set()).engine).toBe("JAVAFO");
  });
});

describe("isPreviewRequest / parsePreviewCommit", () => {
  test("?preview=1 only", () => {
    expect(isPreviewRequest(new Request("http://x/api/tournaments/T1/rounds?preview=1"))).toBe(true);
    expect(isPreviewRequest(new Request("http://x/api/tournaments/T1/rounds?preview=true"))).toBe(false);
    expect(isPreviewRequest(new Request("http://x/api/tournaments/T1/rounds"))).toBe(false);
  });

  test("a request stand-in without a URL is not a preview (no throw)", () => {
    expect(isPreviewRequest({} as Request)).toBe(false);
    expect(isPreviewRequest({ url: "/relative?preview=1" } as Request)).toBe(false);
  });

  test("a commit body: hash and token", () => {
    expect(parsePreviewCommit({ previewHash: "h", previewToken: "t", acknowledge: [] })).toEqual({ previewHash: "h", previewToken: "t" });
  });

  test("a hash without a token is a commit with an empty token (it fails as stale, not as a fresh generation)", () => {
    expect(parsePreviewCommit({ previewHash: "h" })).toEqual({ previewHash: "h", previewToken: "" });
    expect(parsePreviewCommit({ previewHash: "h", previewToken: 5 })).toEqual({ previewHash: "h", previewToken: "" });
  });

  test.each([[null], [undefined], ["h"], [["h"]], [{}], [{ previewHash: "" }], [{ previewHash: 1 }], [{ previewToken: "t" }]])(
    "%j is no commit (a normal generation)",
    (body) => {
      expect(parsePreviewCommit(body)).toBeNull();
    },
  );
});

beforeEach(() => {
  vi.clearAllMocks();
});
