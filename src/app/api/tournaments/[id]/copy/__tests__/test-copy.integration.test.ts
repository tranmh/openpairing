/**
 * Test copies on real Postgres (docs/plans/arbiter-flexibility.md, Phase 6).
 *
 * For every generator scenario of the Phase 5 characterization (all seven
 * types; knockout single elimination, double elimination with a single final
 * and with a bracket reset; hand-made rounds; a converted round robin) plus a
 * Swiss field with a withdrawn player, a late entrant's bye, subgroups and an
 * announced bye:
 *
 * 1. A test copy with rounds holds the same rows as the original, by name
 *    (rounds, games, results, team matches, boards, exclusions, stage state).
 * 2. The copy's next-round PREVIEW pairs the same people as the original's.
 * 3. The original is untouched byte for byte — after the copy and after the
 *    copy was played to its end with random results (fill-random + next
 *    round, until nothing more can be paired). The original's only new row is
 *    its TOURNAMENT_COPIED audit entry.
 * 4. Fill-random vs a result entry on the same round, both orders: the round
 *    lock serializes them; a result entered first is kept, a fill first makes
 *    the result entry's override visible only under the lock → 409; the round
 *    ends COMPLETED with every game decided.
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
  requireConfigPermission: vi.fn(async () => null),
  requireAuth: vi.fn(async () => ({ user: { id: fixtureUser.id, role: "ARBITER" }, session: { user: { id: fixtureUser.id, role: "ARBITER" } } })),
  canManageTournaments: vi.fn(() => true),
}));
vi.mock("next-intl/server", () => ({ getTranslations: vi.fn(async () => (key: string) => key) }));
vi.mock("@/lib/pairing/round-generation/notify", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/pairing/round-generation/notify")>()),
  fireRoundPublished: vi.fn(),
  fireRoundPublishedForList: vi.fn(),
  fireRoundPublishedEmail: vi.fn(),
}));
/** One-shot hook run inside a writer's transaction, at its audit entry. */
const auditHook: { fn: null | (() => Promise<void>) } = { fn: null };
vi.mock("@/lib/audit", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/audit")>();
  return {
    ...actual,
    logAudit: vi.fn(async (...args: Parameters<typeof actual.logAudit>) => {
      const hook = auditHook.fn;
      if (hook && (args[0] as { type: string }).type === "RESULT_ENTERED") {
        auditHook.fn = null;
        await hook();
      }
      return actual.logAudit(...args);
    }),
  };
});

import { db } from "@/lib/db";
import { POST as copyRoute } from "@/app/api/tournaments/[id]/copy/route";
import { POST as generateRoundRoute } from "@/app/api/tournaments/[id]/rounds/route";
import { PATCH as roundPatchRoute } from "@/app/api/tournaments/[id]/rounds/[roundNumber]/route";
import { POST as fillRandomRoute } from "@/app/api/tournaments/[id]/rounds/[roundNumber]/fill-random/route";
import { POST as importRoute } from "@/app/api/tournaments/import/route";
import { buildBackupJson } from "@/lib/backup";
import { restoreTournamentFromBackup } from "@/lib/backup-restore";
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
} from "@/app/api/tournaments/[id]/rounds/__tests__/helpers/generation-fixtures";

const fixtureUser = { id: "" };
const haveDb = Boolean(process.env.DATABASE_URL);
vi.setConfig({ testTimeout: 120_000 });
const haveBbp = existsSync(join(process.cwd(), "bin", "bbpPairings"));
const f: FixtureContext = { db, userId: "", run: `zz-testcopy-${Date.now()}`, tournamentIds: [] };

type Res = { status: number; body: Record<string, unknown> };

function req(url: string, method: string, body?: unknown) {
  return new Request(`http://localhost${url}`, {
    method,
    ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { "content-type": "application/json" } }),
  });
}
const generate = (id: string, query = "", body?: unknown) =>
  generateRoundRoute(req(`/api/tournaments/${id}/rounds${query ? `?${query}` : ""}`, "POST", body), {
    params: Promise.resolve({ id }),
  }) as unknown as Promise<Res>;
const copy = (id: string, body: unknown) =>
  copyRoute(req(`/api/tournaments/${id}/copy`, "POST", body), { params: Promise.resolve({ id }) }) as unknown as Promise<Res>;
const fillRandom = (id: string, roundNumber: number, body: unknown = {}) =>
  fillRandomRoute(req(`/api/tournaments/${id}/rounds/${roundNumber}/fill-random`, "POST", body), {
    params: Promise.resolve({ id, roundNumber: String(roundNumber) }),
  }) as unknown as Promise<Res>;
const patchRound = (id: string, roundNumber: number, body: unknown) =>
  roundPatchRoute(req(`/api/tournaments/${id}/rounds/${roundNumber}`, "PATCH", body), {
    params: Promise.resolve({ id, roundNumber: String(roundNumber) }),
  }) as unknown as Promise<Res>;

/** Every row of a tournament, byte for byte (timestamps included), except its audit log. */
async function dump(tournamentId: string) {
  const t = await db.tournament.findUniqueOrThrow({
    where: { id: tournamentId },
    include: {
      players: { orderBy: { id: "asc" } },
      teams: { orderBy: { id: "asc" }, include: { members: { orderBy: { id: "asc" } } } },
      subgroups: { orderBy: { id: "asc" } },
      stages: {
        orderBy: { id: "asc" },
        include: { groups: { orderBy: { id: "asc" } }, slots: { orderBy: { id: "asc" } } },
      },
      roundsList: {
        orderBy: { id: "asc" },
        include: {
          pairings: { orderBy: { id: "asc" } },
          teamPairings: { orderBy: { id: "asc" }, include: { boardPairings: { orderBy: { id: "asc" } } } },
          excludedRounds: { orderBy: { id: "asc" } },
        },
      },
      forbiddenPairs: { orderBy: { id: "asc" } },
      tiebreakConfigs: { orderBy: { id: "asc" } },
      backups: { orderBy: { id: "asc" } },
      registrations: { orderBy: { id: "asc" } },
    },
  });
  return canonicalJson(t);
}
async function auditTypes(tournamentId: string) {
  return (
    await db.tournamentAuditEvent.findMany({ where: { tournamentId }, orderBy: { createdAt: "asc" }, select: { type: true } })
  ).map((a) => a.type);
}

/** Copy state by name: `normalizedState` without what legitimately differs. */
async function stateByName(tournamentId: string) {
  const s = await normalizedState(f, tournamentId);
  return s;
}

type PreviewRound = {
  roundNumber: number;
  pairings: Array<{ boardNumber: number; whitePlayer: { name: string }; blackPlayer: { name: string } | null; koBracketSlot: number | null; koMatchNumber: number | null; result: string }>;
  teamPairings: Array<{ homeTeam: { name: string }; awayTeam: { name: string } | null; koBracketSlot: number | null; boardPairings: Array<{ boardNumber: number; whitePlayer: { name: string }; blackPlayer: { name: string } | null }> }>;
};
/** A preview by names: who plays whom, on which board, in which slot. */
function previewByName(res: Res) {
  return {
    ready: res.body.ready,
    pairingSystem: res.body.pairingSystem,
    blocks: ((res.body.blocks as Array<{ code: string }> | undefined) ?? []).map((b) => b.code),
    rounds: ((res.body.rounds as PreviewRound[] | undefined) ?? []).map((r) => ({
      roundNumber: r.roundNumber,
      pairings: r.pairings.map((p) => [p.boardNumber, p.whitePlayer.name, p.blackPlayer?.name ?? null, p.koBracketSlot, p.koMatchNumber, p.result]),
      teamPairings: r.teamPairings.map((m) => ({
        home: m.homeTeam.name,
        away: m.awayTeam?.name ?? null,
        slot: m.koBracketSlot,
        boards: m.boardPairings.map((b) => [b.boardNumber, b.whitePlayer.name, b.blackPlayer?.name ?? null]),
      })),
    })),
  };
}

/** Run a scenario's steps except its last generation; answer that generation's query. */
async function upToLastGeneration(scenario: GenerationScenario) {
  const tournamentId = await scenario.setup(f);
  const last = scenario.steps.length - 1;
  for (const step of scenario.steps.slice(0, last)) {
    if ("generate" in step) {
      const res = await generate(tournamentId, step.generate);
      expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
    } else {
      await playOpenRounds(f, tournamentId, step.play);
    }
  }
  const lastStep = scenario.steps[last];
  if (!("generate" in lastStep)) throw new Error("a scenario ends with a generation");
  return { tournamentId, query: lastStep.generate };
}

async function makeTestCopy(originalId: string) {
  const res = await copy(originalId, { test: true, withRounds: true });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  const id = res.body.id as string;
  f.tournamentIds.push(id);
  return id;
}

/**
 * Play a tournament to its end: fill every open round with random results,
 * generate the next round, until nothing more is paired.
 */
async function playToTheEnd(tournamentId: string, seed: number) {
  for (let i = 0; i < 16; i++) {
    const open = await db.round.findMany({
      where: { tournamentId, status: { in: ["PAIRED", "IN_PROGRESS"] } },
      orderBy: { roundNumber: "asc" },
    });
    for (const r of open) {
      const res = await fillRandom(tournamentId, r.roundNumber, { seed: seed + r.roundNumber });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
    }
    const next = await generate(tournamentId);
    if (next.status >= 300) return next;
  }
  throw new Error("the tournament never ended");
}

/** A Swiss field with a withdrawn player, a late entrant's bye, subgroups and an announced bye. */
const SWISS_STATE: GenerationScenario = {
  name: "SWISS: withdrawn player, late-entry bye, subgroups, announced bye",
  setup: async (fx) => {
    const t = await createTournament(fx, "SWISS", { clubProtection: false });
    const players = await addPlayers(fx, t.id, 8);
    const sg = await fx.db.subgroup.create({ data: { tournamentId: t.id, name: "U12" } });
    await fx.db.player.updateMany({ where: { id: { in: [players[0].id, players[3].id] } }, data: { subgroupId: sg.id } });
    return t.id;
  },
  steps: [{ generate: "" }, { play: "white" }, { generate: "" }],
};

describe.skipIf(!haveDb)("test copy with rounds (real DB)", () => {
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

  const scenarios = [...GENERATION_SCENARIOS, SWISS_STATE];
  const needsEngine = (s: GenerationScenario) => s.name.startsWith("SWISS");

  describe.each(scenarios.map((s) => [s.name, s] as const))("%s", (_name, scenario) => {
    test.skipIf(needsEngine(scenario) && !haveBbp)(
      "the copy holds the same rows; its next-round preview pairs the same people; the original is untouched after copying and after the copy is played out",
      async () => {
        const { tournamentId: original, query } = await upToLastGeneration(scenario);
        if (scenario === SWISS_STATE) {
          // Between rounds 1 and 2: a player withdraws, a late entrant takes a
          // half-point bye for round 1, an approved exclusion on a placeholder.
          const players = await db.player.findMany({ where: { tournamentId: original }, orderBy: { startingRank: "asc" } });
          await db.player.update({ where: { id: players[7].id }, data: { active: false, withdrawnAt: new Date(), withdrawnReason: "ill" } });
          const late = await db.player.create({ data: { tournamentId: original, name: "Late", startingRank: 9, ratingNational: 1500 } });
          const r1 = await db.round.findFirstOrThrow({ where: { tournamentId: original, roundNumber: 1 } });
          await db.pairing.create({ data: { roundId: r1.id, boardNumber: 99, whitePlayerId: late.id, blackPlayerId: null, result: "HALF_POINT_BYE" } });
          const r2 = await db.round.create({ data: { tournamentId: original, roundNumber: 2, status: "PENDING" } });
          await db.excludedRound.create({ data: { roundId: r2.id, playerId: players[6].id, status: "APPROVED" } });
        }
        const beforeCopy = await dump(original);
        const auditBefore = await auditTypes(original);

        const copyId = await makeTestCopy(original);

        // The original: only its TOURNAMENT_COPIED audit entry is new.
        expect(await dump(original)).toBe(beforeCopy);
        expect(await auditTypes(original)).toEqual([...auditBefore, "TOURNAMENT_COPIED"]);

        // The copy: flagged, linked, DRAFT, the same rows by name.
        const copied = await db.tournament.findUniqueOrThrow({ where: { id: copyId } });
        expect(copied).toMatchObject({ isTestCopy: true, testCopyOfId: original, visibility: "DRAFT", eventId: null });
        expect(await stateByName(copyId)).toEqual(await stateByName(original));
        const copiedPlayers = await db.player.findMany({ where: { tournamentId: copyId } });
        for (const p of copiedPlayers) {
          expect(p).toMatchObject({ userId: null, email: null, claimCode: null, profileConsent: "NONE" });
        }

        // Same next round, by name.
        const previewOriginal = await generate(original, query ? `preview=1&${query}` : "preview=1");
        const previewCopy = await generate(copyId, query ? `preview=1&${query}` : "preview=1");
        expect(previewOriginal.status).toBe(200);
        expect(previewByName(previewCopy)).toEqual(previewByName(previewOriginal));

        // Play the copy to its end with random results; the original stays as it was.
        const end = await playToTheEnd(copyId, 1000);
        expect(end.status, JSON.stringify(end.body)).toBeLessThan(500);
        const endState = await db.tournament.findUniqueOrThrow({ where: { id: copyId }, select: { status: true } });
        // How a played-out copy ends: the tournament completed (Swiss, round robin,
        // WAM, every bracket), or no legal pairing left in a small Swiss field, or
        // the tie the original already had (MANUAL policy: the arbiter resolves it).
        expect(["TOURNAMENT_COMPLETED", "SCHEDULE_ALREADY_GENERATED", "ENGINE_FAILED", "KO_MATCH_TIED"]).toContain(end.body.code);
        if (end.body.code !== "ENGINE_FAILED" && end.body.code !== "KO_MATCH_TIED") expect(endState.status).toBe("COMPLETED");
        if (end.body.code === "KO_MATCH_TIED") expect(scenario.name).toContain("MANUAL");
        expect(await dump(original)).toBe(beforeCopy);
        expect(await auditTypes(original)).toEqual([...auditBefore, "TOURNAMENT_COPIED"]);
        // Every round the copy paired is decided (byes untouched).
        const undecided = await db.pairing.count({
          where: { round: { tournamentId: copyId, status: { not: "PENDING" } }, result: "NOT_PLAYED", blackPlayerId: { not: null } },
        });
        expect(undecided).toBe(0);
      },
    );
  });

  test("a test copy's backup: restored it stays a draft, imported it is a test copy again", async () => {
    const t = await createTournament(f, "SWISS");
    await addPlayers(f, t.id, 4);
    const copyId = await makeTestCopy(t.id);
    const backup = await buildBackupJson(copyId);
    expect(backup?.tournament).toMatchObject({ isTestCopy: true });

    // An older backup without the visibility column restores PUBLISHED; not on a test copy.
    const old = JSON.parse(JSON.stringify(backup)) as Record<string, Record<string, unknown>>;
    delete old.tournament.visibility;
    await restoreTournamentFromBackup(db as never, copyId, old as never);
    expect(await db.tournament.findUniqueOrThrow({ where: { id: copyId } })).toMatchObject({
      isTestCopy: true,
      visibility: "DRAFT",
    });

    const imported = (await importRoute(req("/api/tournaments/import", "POST", backup), {
      params: Promise.resolve({}),
    })) as unknown as Res;
    expect(imported.status, JSON.stringify(imported.body)).toBe(201);
    const importedId = (imported.body as { id: string }).id;
    f.tournamentIds.push(importedId);
    expect(await db.tournament.findUniqueOrThrow({ where: { id: importedId } })).toMatchObject({
      isTestCopy: true,
      testCopyOfId: null,
      visibility: "DRAFT",
    });
  });

  test("fill-random on the original answers the block and writes nothing", async () => {
    const t = await createTournament(f, "ROUND_ROBIN");
    await addPlayers(f, t.id, 4);
    expect((await generate(t.id)).status).toBe(201);
    const before = await dump(t.id);
    const res = await fillRandom(t.id, 1, { acknowledge: ["FILL_RANDOM_NOT_TEST_COPY"], breakGlass: true });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("FILL_RANDOM_NOT_TEST_COPY");
    expect(await dump(t.id)).toBe(before);
  });

  describe("fill-random vs result entry on the same round", () => {
    async function roundRobinCopy() {
      const t = await createTournament(f, "ROUND_ROBIN");
      await addPlayers(f, t.id, 6);
      expect((await generate(t.id)).status).toBe(201);
      const copyId = await makeTestCopy(t.id);
      const games = await db.pairing.findMany({
        where: { round: { tournamentId: copyId, roundNumber: 1 }, blackPlayerId: { not: null } },
        orderBy: { boardNumber: "asc" },
      });
      return { copyId, games };
    }
    /** Resolves once another backend waits for a lock (the second writer reached the round lock). */
    async function someoneWaitsForALock() {
      for (let i = 0; i < 200; i++) {
        const rows = await db.$queryRaw<{ n: bigint }[]>`SELECT count(*)::bigint AS n FROM pg_locks WHERE NOT granted`;
        if (Number(rows[0].n) > 0) return;
        await new Promise((r) => setTimeout(r, 25));
      }
      throw new Error("the second writer never waited for the round lock");
    }

    test("result entry first: its result is kept, the fill decides the rest", async () => {
      const { copyId, games } = await roundRobinCopy();
      let fill: Promise<Res> | null = null;
      auditHook.fn = async () => {
        fill = fillRandom(copyId, 1, { seed: 7 });
        await someoneWaitsForALock();
      };
      const entry = await patchRound(copyId, 1, { results: [{ pairingId: games[0].id, result: "BLACK_WIN" }] });
      expect(entry.status).toBe(200);
      const filled = await fill!;
      expect(filled.status).toBe(200);
      expect(filled.body.filled).toBe(games.length - 1);
      expect((await db.pairing.findUniqueOrThrow({ where: { id: games[0].id } })).result).toBe("BLACK_WIN");
      const round = await db.round.findFirstOrThrow({ where: { tournamentId: copyId, roundNumber: 1 } });
      expect(round.status).toBe("COMPLETED");
    });

    test("fill first: the result entry finds the round completed under the lock → 400, nothing overwritten", async () => {
      const { copyId, games } = await roundRobinCopy();
      let entry: Promise<Res> | null = null;
      auditHook.fn = async () => {
        entry = patchRound(copyId, 1, { results: [{ pairingId: games[0].id, result: "BLACK_WIN" }] });
        await someoneWaitsForALock();
      };
      const filled = await fillRandom(copyId, 1, { seed: 7, drawRate: 1 });
      expect(filled.status).toBe(200);
      expect(filled.body.filled).toBe(games.length);
      // The fill completed the round: under the lock the entry meets a completed round.
      expect((await entry!).status).toBe(400);
      expect((await db.pairing.findUniqueOrThrow({ where: { id: games[0].id } })).result).toBe("DRAW");
      const round = await db.round.findFirstOrThrow({ where: { tournamentId: copyId, roundNumber: 1 } });
      expect(round.status).toBe("COMPLETED");
    });
  });
});
