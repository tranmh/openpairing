/**
 * The pairing preview on real Postgres (docs/plans/arbiter-flexibility.md,
 * Phase 5), for every generator scenario of the characterization (all seven
 * types; knockout single elimination, double elimination with a single final
 * and with a bracket reset; the hand-made rounds):
 *
 * 1. The preview writes nothing: while it runs, the database client throws
 *    on every mutating call (create / update / delete / upsert / raw writes /
 *    transactions / raw queries that could lock), and afterwards every row of
 *    the tournament, its audit entries and its backups are byte-for-byte what
 *    they were.
 * 2. Committing the preview creates exactly the previewed rounds, and the
 *    same rows as generating without a preview.
 * 3. A change between preview and commit (a result, a player added or
 *    withdrawn, a setting) → 409 PREVIEW_STALE, nothing written; a second
 *    commit of the same preview (one after the other, or both at once) →
 *    PREVIEW_STALE, one round only.
 * 4. No legal pairing (bbpPairings) → the preview reports ENGINE_FAILED with
 *    "pair manually".
 *
 * Runs only under `npm run test:integration` with DATABASE_URL set (a
 * throwaway database, src/app/api/CLAUDE.md); the Swiss scenarios need the
 * bbpPairings binary in bin/ (`npm run install-bbp`).
 */
import "dotenv/config";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, test, expect, vi, beforeAll, afterAll } from "vitest";

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 })),
  },
}));
vi.mock("next/cache", () => ({
  revalidateTag: vi.fn(),
  revalidatePath: vi.fn(),
  unstable_cache: (fn: unknown) => fn,
}));
vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentAccess: vi.fn(async () => ({ permission: "OWNER", session: { user: { id: fixtureUser.id } } })),
  requireTournamentReadAccess: vi.fn(async () => ({ access: "FULL" })),
}));
vi.mock("next-intl/server", () => ({ getTranslations: vi.fn(async () => (key: string) => key) }));
vi.mock("@/lib/pairing/round-generation/notify", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/pairing/round-generation/notify")>()),
  fireRoundPublished: vi.fn(),
  fireRoundPublishedForList: vi.fn(),
  fireRoundPublishedEmail: vi.fn(),
}));

/** While `readOnly`, every mutating call of the client throws and is recorded. */
const guard = { readOnly: false, violations: [] as string[] };
const MUTATING = new Set([
  "create", "createMany", "createManyAndReturn", "update", "updateMany", "updateManyAndReturn",
  "upsert", "delete", "deleteMany",
]);
const MUTATING_CLIENT = new Set([
  "$transaction", "$executeRaw", "$executeRawUnsafe", "$queryRaw", "$queryRawUnsafe",
]);
vi.mock("@/lib/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/db")>();
  const refuse = (name: string) => {
    guard.violations.push(name);
    return Promise.reject(new Error(`the preview wrote: ${name}`));
  };
  const db = new Proxy(actual.db, {
    get(target, prop) {
      const value = Reflect.get(target, prop);
      if (typeof prop !== "string") return value;
      if (MUTATING_CLIENT.has(prop)) {
        return (...args: unknown[]) =>
          guard.readOnly ? refuse(prop) : (value as (...a: unknown[]) => unknown).apply(target, args);
      }
      if (value && typeof value === "object") {
        return new Proxy(value as object, {
          get(model, method) {
            const fn = Reflect.get(model, method);
            if (typeof fn !== "function") return fn;
            if (typeof method === "string" && MUTATING.has(method)) {
              return (...args: unknown[]) => (guard.readOnly ? refuse(`${prop}.${method}`) : fn.apply(model, args));
            }
            return fn.bind(model);
          },
        });
      }
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  return { ...actual, db };
});

import { db } from "@/lib/db";
import { POST as generateRoundRoute } from "@/app/api/tournaments/[id]/rounds/route";
import { POST as regenerateRoute } from "@/app/api/tournaments/[id]/rounds/[roundNumber]/regenerate/route";
import { loadGenerationInputs } from "@/lib/pairing/round-generation/preview-inputs";
import { canonicalJson } from "@/lib/pairing/round-generation/preview-hash";
import {
  GENERATION_SCENARIOS,
  addPlayers,
  cleanupFixtures,
  createTournament,
  normalizedState,
  playOpenRounds,
  type FixtureContext,
  type GenerationScenario,
} from "./helpers/generation-fixtures";

const fixtureUser = { id: "" };
const haveDb = Boolean(process.env.DATABASE_URL);
// Each scenario runs several generations, the Swiss ones through the real engine
// binary: well past the 5 s default on a loaded machine (CI, a parallel e2e run).
vi.setConfig({ testTimeout: 60_000 });
const haveBbp = existsSync(join(process.cwd(), "bin", "bbpPairings"));
const f: FixtureContext = { db, userId: "", run: `zz-preview-${Date.now()}`, tournamentIds: [] };

type Res = { status: number; body: Record<string, unknown> & { [k: string]: unknown } };

function post(tournamentId: string, query: string, body?: unknown): Promise<Res> {
  return generateRoundRoute(
    new Request(`http://localhost/api/tournaments/${tournamentId}/rounds${query ? `?${query}` : ""}`, {
      method: "POST",
      ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { "content-type": "application/json" } }),
    }),
    { params: Promise.resolve({ id: tournamentId }) },
  ) as unknown as Promise<Res>;
}

function previewQuery(query: string) {
  return query ? `preview=1&${query}` : "preview=1";
}

/** Everything the tournament holds: its rows (as the digest reads them), its audit entries and backups. */
async function everything(tournamentId: string) {
  return canonicalJson({
    inputs: await loadGenerationInputs(tournamentId),
    audit: await db.tournamentAuditEvent.findMany({ where: { tournamentId }, orderBy: { id: "asc" } }),
    backups: await db.tournamentBackup.findMany({ where: { tournamentId }, orderBy: { id: "asc" } }),
  });
}

/** Run a scenario's steps except its last generation; answer that generation's query. */
async function upToLastGeneration(scenario: GenerationScenario) {
  const tournamentId = await scenario.setup(f);
  const last = scenario.steps.length - 1;
  for (const step of scenario.steps.slice(0, last)) {
    if ("generate" in step) {
      const res = await post(tournamentId, step.generate);
      expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
    } else {
      await playOpenRounds(f, tournamentId, step.play);
    }
  }
  const lastStep = scenario.steps[last];
  if (!("generate" in lastStep)) throw new Error("a scenario ends with a generation");
  return { tournamentId, query: lastStep.generate };
}

async function previewReadOnly(tournamentId: string, query: string, body?: unknown) {
  guard.violations = [];
  guard.readOnly = true;
  try {
    return await post(tournamentId, previewQuery(query), body);
  } finally {
    guard.readOnly = false;
  }
}

/** The previewed rounds as names, in the shape `normalizedState` reports rounds. */
function previewedRows(preview: Res) {
  type P = { boardNumber: number; result: string; isManual: boolean; koBracketSlot: number | null; koMatchNumber: number | null; whitePlayer: { name: string }; blackPlayer: { name: string } | null };
  type R = {
    roundNumber: number;
    wamPhase: string | null;
    koBracketType: string | null;
    koRoundIndex: number | null;
    koTiebreakStage: string | null;
    koParentRoundNumber: number | null;
    pairings: P[];
    teamPairings: Array<{ homeTeam: { name: string }; awayTeam: { name: string } | null; homeScore: number; awayScore: number; isManual: boolean; koBracketSlot: number | null; koMatchNumber: number | null; boardPairings: P[] }>;
  };
  const game = (p: P) => ({
    board: p.boardNumber,
    white: p.whitePlayer.name,
    black: p.blackPlayer?.name ?? null,
    result: p.result,
  });
  const byBoard = <T extends { board: number; white: string }>(rows: T[]) =>
    [...rows].sort((a, b) => a.board - b.board || a.white.localeCompare(b.white));
  return (preview.body.rounds as R[]).map((r) => ({
    roundNumber: r.roundNumber,
    wamPhase: r.wamPhase,
    koBracketType: r.koBracketType,
    koRoundIndex: r.koRoundIndex,
    koTiebreakStage: r.koTiebreakStage,
    koParentRoundNumber: r.koParentRoundNumber,
    pairings: byBoard(r.pairings.map((p) => ({ ...game(p), isManual: p.isManual, koBracketSlot: p.koBracketSlot, koMatchNumber: p.koMatchNumber }))),
    teamPairings: r.teamPairings.map((m) => ({
      home: m.homeTeam.name,
      away: m.awayTeam?.name ?? null,
      homeScore: m.homeScore,
      awayScore: m.awayScore,
      isManual: m.isManual,
      koBracketSlot: m.koBracketSlot,
      koMatchNumber: m.koMatchNumber,
      boards: m.boardPairings.map(game),
    })),
  }));
}

/** The rounds the commit created, from `normalizedState`, in the same shape. */
function createdRows(state: Awaited<ReturnType<typeof normalizedState>>, roundNumbers: number[]) {
  return state.rounds
    .filter((r) => roundNumbers.includes(r.roundNumber))
    .map((r) => ({
      roundNumber: r.roundNumber,
      wamPhase: r.wamPhase,
      koBracketType: r.koBracketType,
      koRoundIndex: r.koRoundIndex,
      koTiebreakStage: r.koTiebreakStage,
      koParentRoundNumber: r.koParentRoundNumber,
      pairings: [...r.pairings]
        .map((p) => ({ board: p.board, white: p.white!, black: p.black, result: p.result, isManual: p.isManual, koBracketSlot: p.koBracketSlot, koMatchNumber: p.koMatchNumber }))
        .sort((a, b) => a.board - b.board || a.white.localeCompare(b.white)),
      teamPairings: r.teamPairings.map((m) => ({
        home: m.home,
        away: m.away,
        homeScore: m.homeScore,
        awayScore: m.awayScore,
        isManual: m.isManual,
        koBracketSlot: m.koBracketSlot,
        koMatchNumber: m.koMatchNumber,
        boards: m.boards,
      })),
    }));
}

const needsEngine = (s: GenerationScenario) => s.name.startsWith("SWISS");

describe.skipIf(!haveDb)("pairing preview (real DB)", () => {
  beforeAll(async () => {
    const user = await db.user.create({ data: { email: `${f.run}@example.invalid`, name: f.run } });
    fixtureUser.id = user.id;
    f.userId = user.id;
  });

  afterAll(async () => {
    await cleanupFixtures(f);
    if (fixtureUser.id) await db.user.delete({ where: { id: fixtureUser.id } });
    await db.$disconnect();
  });

  test("the read-only guard itself: a write while it is on throws and is recorded", async () => {
    const t = await createTournament(f, "SWISS");
    guard.violations = [];
    guard.readOnly = true;
    try {
      await expect(
        db.player.create({ data: { tournamentId: t.id, name: "X", startingRank: 1 } }),
      ).rejects.toThrow("the preview wrote: player.create");
      await expect(db.$transaction(async () => undefined)).rejects.toThrow("the preview wrote: $transaction");
    } finally {
      guard.readOnly = false;
    }
    expect(guard.violations).toEqual(["player.create", "$transaction"]);
    expect(await db.player.count({ where: { tournamentId: t.id } })).toBe(0);
  });

  describe.each(GENERATION_SCENARIOS.map((s) => [s.name, s] as const))("%s", (_name, scenario) => {
    test.skipIf(needsEngine(scenario) && !haveBbp)(
      "the preview writes nothing; the commit creates exactly the previewed rounds, the rows of a generation without preview",
      async () => {
        // Without a preview, for the comparison.
        const plain = await upToLastGeneration(scenario);
        const plainAnswer = await post(plain.tournamentId, plain.query);
        const plainState = await normalizedState(f, plain.tournamentId);

        const { tournamentId, query } = await upToLastGeneration(scenario);
        const before = await everything(tournamentId);
        const preview = await previewReadOnly(tournamentId, query);

        expect(guard.violations).toEqual([]);
        expect(preview.status).toBe(200);
        expect(await everything(tournamentId)).toBe(before);

        if (plainAnswer.status === 409) {
          // A refusal of the generator (a tied match): explained in the preview, nothing to commit.
          expect(preview.body.ready).toBe(false);
          expect((preview.body.blocks as Array<{ code: string }>).map((b) => b.code)).toContain(
            (plainAnswer.body.block as { code: string }).code,
          );
          return;
        }
        expect(preview.body.ready, JSON.stringify(preview.body)).toBe(true);

        const commit = await post(tournamentId, query, {
          previewHash: preview.body.previewHash,
          previewToken: preview.body.previewToken,
        });
        expect(commit.status).toBe(plainAnswer.status);
        const after = await normalizedState(f, tournamentId);

        // Preview == committed round(s).
        const numbers = previewedRows(preview).map((r) => r.roundNumber);
        expect(createdRows(after, numbers)).toEqual(previewedRows(preview));
        if (preview.body.outcome !== "rounds") {
          expect(numbers).toEqual([]);
          expect(after.tournament.status).toBe(preview.body.outcome === "completeTournament" ? "COMPLETED" : after.tournament.status);
        }
        // Committed == generated without a preview.
        expect(after).toEqual(plainState);
      },
    );
  });

  async function swissAfterRoundOne() {
    const t = await createTournament(f, "SWISS");
    const players = await addPlayers(f, t.id, 6);
    expect((await post(t.id, "")).status).toBe(201);
    await playOpenRounds(f, t.id, "white");
    return { tournamentId: t.id, players };
  }

  describe.skipIf(!haveBbp)("a change between preview and commit", () => {
    test.each([
      ["a result changed", async (tid: string) => {
        const p = await db.pairing.findFirstOrThrow({ where: { round: { tournamentId: tid }, blackPlayerId: { not: null } } });
        await db.pairing.update({ where: { id: p.id }, data: { result: "DRAW" } });
      }],
      ["a player added", async (tid: string) => {
        await db.player.create({ data: { tournamentId: tid, name: "Late", startingRank: 7, ratingNational: 1500 } });
      }],
      ["a player withdrawn", async (tid: string, players: { id: string }[]) => {
        await db.player.update({ where: { id: players[5].id }, data: { active: false } });
      }],
      ["a setting changed", async (tid: string) => {
        await db.tournament.update({ where: { id: tid }, data: { rounds: 9 } });
      }],
    ] as const)("%s → 409 PREVIEW_STALE, nothing written", async (_label, change) => {
      const { tournamentId, players } = await swissAfterRoundOne();
      const preview = await previewReadOnly(tournamentId, "");
      expect(preview.body.ready).toBe(true);
      await change(tournamentId, players);
      const before = await everything(tournamentId);

      const commit = await post(tournamentId, "", {
        previewHash: preview.body.previewHash,
        previewToken: preview.body.previewToken,
      });

      expect(commit.status).toBe(409);
      expect(commit.body).toMatchObject({ code: "PREVIEW_STALE", block: { code: "PREVIEW_STALE" } });
      expect(await everything(tournamentId)).toBe(before);
    });

    test("committing the same preview twice: the second is PREVIEW_STALE, one round 2 only", async () => {
      const { tournamentId } = await swissAfterRoundOne();
      const preview = await previewReadOnly(tournamentId, "");
      const commitBody = { previewHash: preview.body.previewHash, previewToken: preview.body.previewToken };

      const first = await post(tournamentId, "", commitBody);
      const second = await post(tournamentId, "", commitBody);

      expect(first.status).toBe(201);
      expect(second.status).toBe(409);
      expect(second.body.code).toBe("PREVIEW_STALE");
      expect(await db.round.count({ where: { tournamentId, roundNumber: 2 } })).toBe(1);
      expect(await db.round.count({ where: { tournamentId } })).toBe(2);
    });

    test("two commits of one preview at once: one round, the other PREVIEW_STALE", async () => {
      const { tournamentId } = await swissAfterRoundOne();
      const preview = await previewReadOnly(tournamentId, "");
      const commitBody = { previewHash: preview.body.previewHash, previewToken: preview.body.previewToken };

      const answers = await Promise.all([post(tournamentId, "", commitBody), post(tournamentId, "", commitBody)]);

      expect(answers.map((a) => a.status).sort()).toEqual([201, 409]);
      expect(answers.find((a) => a.status === 409)!.body.code).toBe("PREVIEW_STALE");
      expect(await db.round.count({ where: { tournamentId, roundNumber: 2 } })).toBe(1);
      expect(await db.pairing.count({ where: { round: { tournamentId, roundNumber: 2 } } })).toBe(3);
    });

    test("no legal pairing: the preview explains ENGINE_FAILED with \"pair manually\", writing nothing", async () => {
      const t = await createTournament(f, "SWISS");
      const [a, b] = await addPlayers(f, t.id, 2);
      await db.forbiddenPair.create({ data: { tournamentId: t.id, player1Id: a.id, player2Id: b.id } });
      const before = await everything(t.id);

      const preview = await previewReadOnly(t.id, "");

      expect(guard.violations).toEqual([]);
      expect(preview.body.ready).toBe(false);
      const blocks = preview.body.blocks as Array<{ code: string; block: { workarounds: Array<{ id: string }> } }>;
      expect(blocks.map((x) => x.code)).toEqual(["ENGINE_FAILED"]);
      expect(blocks[0].block.workarounds.map((w) => w.id)).toContain("pairManually");
      expect(await everything(t.id)).toBe(before);
    });
  });

  describe.skipIf(!haveBbp)("regenerating a PAIRED Swiss round: preview and commit", () => {
    function regenerate(tournamentId: string, query: string, body?: unknown): Promise<Res> {
      return regenerateRoute(
        new Request(`http://localhost/api/tournaments/${tournamentId}/rounds/2/regenerate${query ? `?${query}` : ""}`, {
          method: "POST",
          ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { "content-type": "application/json" } }),
        }),
        { params: Promise.resolve({ id: tournamentId, roundNumber: "2" }) },
      ) as unknown as Promise<Res>;
    }

    async function previewRegenerate(tournamentId: string, body?: unknown) {
      guard.violations = [];
      guard.readOnly = true;
      try {
        return await regenerate(tournamentId, "preview=1", body);
      } finally {
        guard.readOnly = false;
      }
    }

    /** Swiss, round 1 played, round 2 generated (PAIRED). */
    async function swissRoundTwoPaired() {
      const started = await swissAfterRoundOne();
      expect((await post(started.tournamentId, "")).status).toBe(201);
      return started;
    }

    /**
     * Swiss, round 1 played, round 2 made by hand: P1–P2 paired by hand, the
     * others still on their bye rows (as `?manual=1` leaves them).
     */
    async function swissRoundTwoPartlyByHand() {
      const started = await swissAfterRoundOne();
      expect((await post(started.tournamentId, "manual=1")).status).toBe(201);
      const round = await db.round.findFirstOrThrow({ where: { tournamentId: started.tournamentId, roundNumber: 2 } });
      const [p1, p2] = started.players;
      await db.pairing.deleteMany({ where: { roundId: round.id, whitePlayerId: p2.id } });
      await db.pairing.updateMany({
        where: { roundId: round.id, whitePlayerId: p1.id },
        data: { blackPlayerId: p2.id, result: "NOT_PLAYED" },
      });
      return started;
    }

    async function roundTwoRows(tournamentId: string) {
      const state = await normalizedState(f, tournamentId);
      return createdRows(state, [2]);
    }

    test("full regenerate: the preview writes nothing; the commit writes exactly the previewed round", async () => {
      const { tournamentId } = await swissRoundTwoPaired();
      const before = await everything(tournamentId);

      const preview = await previewRegenerate(tournamentId);

      expect(guard.violations).toEqual([]);
      expect(await everything(tournamentId)).toBe(before);
      expect(preview.status).toBe(200);
      expect(preview.body).toMatchObject({ preview: true, ready: true, roundNumber: 2, pairingSystem: "SWISS" });

      const commit = await regenerate(tournamentId, "", {
        previewHash: preview.body.previewHash,
        previewToken: preview.body.previewToken,
      });
      expect(commit.status).toBe(200);
      expect(await roundTwoRows(tournamentId)).toEqual(previewedRows(preview));
      expect(await db.round.count({ where: { tournamentId } })).toBe(2);
    });

    test("pair the rest automatically: the kept board stays, the preview equals the commit", async () => {
      const { tournamentId, players } = await swissRoundTwoPartlyByHand();
      const before = await everything(tournamentId);

      const preview = await previewRegenerate(tournamentId, { keepPaired: true });

      expect(guard.violations).toEqual([]);
      expect(await everything(tournamentId)).toBe(before);
      expect(preview.body.ready).toBe(true);
      const [round] = previewedRows(preview);
      expect(round.pairings).toContainEqual(
        expect.objectContaining({ white: players[0].name, black: players[1].name, isManual: true }),
      );

      const commit = await regenerate(tournamentId, "", {
        keepPaired: true,
        previewHash: preview.body.previewHash,
        previewToken: preview.body.previewToken,
      });
      expect(commit.status).toBe(200);
      expect(await roundTwoRows(tournamentId)).toEqual(previewedRows(preview));
    });

    test("a round with boards made by hand: REGENERATE_HAND_MADE_ROUND is reported, accepted only with acknowledge", async () => {
      const { tournamentId } = await swissRoundTwoPartlyByHand();

      const unaccepted = await previewRegenerate(tournamentId);
      expect(unaccepted.body).toMatchObject({ ready: false, previewHash: null });
      expect(unaccepted.body.blocks).toEqual([
        expect.objectContaining({ code: "REGENERATE_HAND_MADE_ROUND", acknowledged: false }),
      ]);

      const accepted = await previewRegenerate(tournamentId, { acknowledge: ["REGENERATE_HAND_MADE_ROUND"] });
      expect(guard.violations).toEqual([]);
      expect(accepted.body.ready).toBe(true);
      expect(accepted.body.blocks).toEqual([
        expect.objectContaining({ code: "REGENERATE_HAND_MADE_ROUND", acknowledged: true }),
      ]);
    });

    test("a change before the commit (a pairing edited by hand) → 409 PREVIEW_STALE, nothing written", async () => {
      const { tournamentId, players } = await swissRoundTwoPaired();
      const preview = await previewRegenerate(tournamentId);
      // Swap the colours of board 1 (the round stays PAIRED).
      const round = await db.round.findFirstOrThrow({ where: { tournamentId, roundNumber: 2 } });
      const board1 = await db.pairing.findFirstOrThrow({ where: { roundId: round.id, boardNumber: 1 } });
      await db.pairing.update({
        where: { id: board1.id },
        data: { whitePlayerId: board1.blackPlayerId!, blackPlayerId: board1.whitePlayerId },
      });
      expect(players.length).toBe(6);
      const before = await everything(tournamentId);

      const commit = await regenerate(tournamentId, "", {
        previewHash: preview.body.previewHash,
        previewToken: preview.body.previewToken,
      });

      expect(commit.status).toBe(409);
      expect(commit.body).toMatchObject({ code: "PREVIEW_STALE" });
      expect(await everything(tournamentId)).toBe(before);
    });

    test("a full-regenerate preview cannot be committed as \"pair the rest\" (another request) → PREVIEW_STALE", async () => {
      const { tournamentId } = await swissRoundTwoPaired();
      const preview = await previewRegenerate(tournamentId);
      const commit = await regenerate(tournamentId, "", {
        keepPaired: true,
        previewHash: preview.body.previewHash,
        previewToken: preview.body.previewToken,
      });
      expect(commit.status).toBe(409);
      expect(commit.body.code).toBe("PREVIEW_STALE");
    });
  });
});
