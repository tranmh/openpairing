/**
 * Accepted generation blocks are written with the round, on real Postgres
 * (final review of docs/plans/arbiter-flexibility.md, finding 6).
 *
 * An acknowledged TOURNAMENT_COMPLETED (reopen) or ROUNDS_LIMIT_REACHED
 * (one more planned round) is the consequence of creating the next round. When
 * the generator then refuses — no legal pairing, too few participants, groups
 * missing, a stale or concurrent preview commit, a concurrent generation —
 * nothing of it may stay behind: `Tournament.status` / `rounds`, the stage's
 * `rounds` and the BLOCK_OVERRIDDEN entry exist only together with the new
 * round. The success path still reopens / raises, exactly once. Covered for
 * the generator families: individual Swiss, round robin, WAM, knockout, team
 * (Swiss team), the round made by hand, the preview commit.
 *
 * Runs only under `npm run test:integration` with DATABASE_URL set (a
 * throwaway database, src/app/api/CLAUDE.md); the Swiss cases need the
 * bbpPairings binary in bin/.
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
/** While armed, each generation waits at its auto-backup until `expected` arrived. */
const rendezvous = { expected: 0, arrived: 0, release: null as null | (() => void), gate: Promise.resolve() };
vi.mock("@/lib/backup", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/backup")>()),
  createAutoBackup: vi.fn(async () => {
    if (rendezvous.expected === 0) return;
    rendezvous.arrived += 1;
    if (rendezvous.arrived >= rendezvous.expected) rendezvous.release?.();
    await rendezvous.gate;
  }),
}));

import { db } from "@/lib/db";
import { POST as generateRoundRoute } from "@/app/api/tournaments/[id]/rounds/route";
import {
  addPlayers,
  addTeams,
  cleanupFixtures,
  createTournament,
  playOpenRounds,
  type FixtureContext,
} from "./helpers/generation-fixtures";

const fixtureUser = { id: "" };
const haveDb = Boolean(process.env.DATABASE_URL);
vi.setConfig({ testTimeout: 60_000 });
const haveBbp = existsSync(join(process.cwd(), "bin", "bbpPairings"));
const f: FixtureContext = { db, userId: "", run: `zz-gen-ovr-${Date.now()}`, tournamentIds: [] };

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

async function raceTwo(run: () => Promise<Res>): Promise<Res[]> {
  rendezvous.expected = 2;
  rendezvous.arrived = 0;
  rendezvous.gate = new Promise<void>((resolve) => {
    rendezvous.release = resolve;
  });
  try {
    return await Promise.all([run(), run()]);
  } finally {
    rendezvous.expected = 0;
    rendezvous.release?.();
  }
}

/** What an accepted block writes: the tournament's status and rounds, the stages' rounds, the override entries. */
async function overrideState(tournamentId: string) {
  const tournament = await db.tournament.findUniqueOrThrow({
    where: { id: tournamentId },
    select: { status: true, rounds: true },
  });
  const stages = await db.stage.findMany({ where: { tournamentId }, orderBy: { index: "asc" }, select: { rounds: true, status: true } });
  const overridden = await db.tournamentAuditEvent.count({ where: { tournamentId, type: "BLOCK_OVERRIDDEN" } });
  const statusChanged = await db.tournamentAuditEvent.count({ where: { tournamentId, type: "TOURNAMENT_STATUS_CHANGED" } });
  const rounds = await db.round.count({ where: { tournamentId, status: { not: "PENDING" } } });
  return { ...tournament, stageRounds: stages.map((s) => s.rounds), overridden, statusChanged, rounds };
}

/** A Swiss tournament with `rounds` planned rounds, round 1 played (`count` players). */
async function swissRoundOnePlayed(count: number, rounds: number) {
  const t = await createTournament(f, "SWISS", { rounds });
  await db.stage.updateMany({ where: { tournamentId: t.id }, data: { rounds } });
  const players = await addPlayers(f, t.id, count);
  const r1 = await post(t.id, "");
  expect(r1.status, JSON.stringify(r1.body)).toBe(201);
  await playOpenRounds(f, t.id, "white");
  return { tournamentId: t.id, players };
}

/** A tournament of `type` marked COMPLETED before any round (the TOURNAMENT_COMPLETED block). */
async function completedBeforeRoundOne(type: Parameters<typeof createTournament>[1], extra: Record<string, unknown> = {}) {
  return createTournament(f, type, { status: "COMPLETED", ...extra });
}

describe.skipIf(!haveDb)("accepted generation blocks are written with the round (real DB)", () => {
  beforeAll(async () => {
    const user = await db.user.create({ data: { email: `${f.run}@example.invalid`, name: f.run } });
    fixtureUser.id = user.id;
    f.userId = user.id;
  });

  afterAll(async () => {
    rendezvous.expected = 0;
    rendezvous.release?.();
    await cleanupFixtures(f);
    if (fixtureUser.id) await db.user.delete({ where: { id: fixtureUser.id } });
    await db.$disconnect();
  });

  describe.skipIf(!haveBbp)("individual Swiss, ROUNDS_LIMIT_REACHED", () => {
    test("accepted, then no legal pairing (ENGINE_FAILED): the budget stays, no BLOCK_OVERRIDDEN", async () => {
      // Two players who met in round 1: round 2 has no legal pairing.
      const { tournamentId } = await swissRoundOnePlayed(2, 1);
      const before = await overrideState(tournamentId);

      const res = await post(tournamentId, "ack=ROUNDS_LIMIT_REACHED");

      expect(res.status, JSON.stringify(res.body)).toBe(409);
      expect(res.body.code).toBe("ENGINE_FAILED");
      expect(await overrideState(tournamentId)).toEqual(before);
      expect(before).toMatchObject({ rounds: 1, stageRounds: [1], overridden: 0 });
    });

    test("accepted and paired: the budget grows by one with the round, one BLOCK_OVERRIDDEN", async () => {
      const { tournamentId } = await swissRoundOnePlayed(4, 1);

      const res = await post(tournamentId, "ack=ROUNDS_LIMIT_REACHED");

      expect(res.status, JSON.stringify(res.body)).toBe(201);
      expect(await overrideState(tournamentId)).toMatchObject({ rounds: 2, stageRounds: [2], overridden: 1 });
    });

    test("two generations at once, both accepting: one round, the budget raised once, one BLOCK_OVERRIDDEN", async () => {
      const { tournamentId } = await swissRoundOnePlayed(4, 1);

      const answers = await raceTwo(() => post(tournamentId, "ack=ROUNDS_LIMIT_REACHED"));

      expect(answers.map((a) => a.status).sort()).toEqual([201, 409]);
      expect(await overrideState(tournamentId)).toMatchObject({ rounds: 2, stageRounds: [2], overridden: 1 });
    });

    test("a previewed round committed twice at once, accepting: one round, one BLOCK_OVERRIDDEN", async () => {
      const { tournamentId } = await swissRoundOnePlayed(4, 1);
      const preview = await post(tournamentId, "preview=1&ack=ROUNDS_LIMIT_REACHED");
      expect(preview.body.ready, JSON.stringify(preview.body)).toBe(true);
      const commit = { previewHash: preview.body.previewHash, previewToken: preview.body.previewToken };

      const answers = await raceTwo(() => post(tournamentId, "ack=ROUNDS_LIMIT_REACHED", commit));

      expect(answers.map((a) => a.status).sort()).toEqual([201, 409]);
      expect(answers.find((a) => a.status === 409)!.body.code).toBe("PREVIEW_STALE");
      expect(await overrideState(tournamentId)).toMatchObject({ rounds: 2, stageRounds: [2], overridden: 1 });
    });
  });

  describe("TOURNAMENT_COMPLETED accepted, then the generator refuses: the tournament stays completed", () => {
    test.each([
      ["ROUND_ROBIN (two players)", async () => {
        const t = await completedBeforeRoundOne("ROUND_ROBIN");
        await addPlayers(f, t.id, 2);
        return t.id;
      }, "NOT_ENOUGH_PARTICIPANTS"],
      ["WAM (players without groups)", async () => {
        const t = await completedBeforeRoundOne("WAM");
        await addPlayers(f, t.id, 4);
        return t.id;
      }, "GROUPS_INCOMPLETE"],
      ["KNOCKOUT (one player)", async () => {
        const t = await completedBeforeRoundOne("KNOCKOUT", { koBracketFormat: "SINGLE_ELIMINATION", koSeedingMethod: "BY_RATING" });
        await addPlayers(f, t.id, 1);
        return t.id;
      }, "NOT_ENOUGH_PARTICIPANTS"],
      ["SWISS_TEAM (one team)", async () => {
        const t = await completedBeforeRoundOne("SWISS_TEAM", { boardCount: 2 });
        await addTeams(f, t.id, 1, 2);
        return t.id;
      }, "NOT_ENOUGH_PARTICIPANTS"],
      ["RR_TEAM (two teams)", async () => {
        const t = await completedBeforeRoundOne("RR_TEAM", { boardCount: 2 });
        await addTeams(f, t.id, 2, 2);
        return t.id;
      }, "NOT_ENOUGH_PARTICIPANTS"],
    ] as const)("%s", async (_label, setup, blockCode) => {
      const tournamentId = await setup();
      const before = await overrideState(tournamentId);

      const res = await post(tournamentId, "ack=TOURNAMENT_COMPLETED");

      expect(res.status, JSON.stringify(res.body)).toBe(409);
      expect((res.body.block as { code: string }).code).toBe(blockCode);
      expect(await overrideState(tournamentId)).toEqual(before);
      expect(before).toMatchObject({ status: "COMPLETED", overridden: 0, statusChanged: 0 });
    });
  });

  describe("TOURNAMENT_COMPLETED accepted and paired: reopened with the round, audited once", () => {
    test.each([
      ["ROUND_ROBIN", async () => {
        const t = await completedBeforeRoundOne("ROUND_ROBIN");
        await addPlayers(f, t.id, 4);
        return t.id;
      }],
      ["KNOCKOUT", async () => {
        const t = await completedBeforeRoundOne("KNOCKOUT", { koBracketFormat: "SINGLE_ELIMINATION", koSeedingMethod: "BY_RATING" });
        await addPlayers(f, t.id, 4);
        return t.id;
      }],
      ["RR_TEAM", async () => {
        const t = await completedBeforeRoundOne("RR_TEAM", { boardCount: 2 });
        await addTeams(f, t.id, 3, 2);
        return t.id;
      }],
    ] as const)("%s", async (_label, setup) => {
      const tournamentId = await setup();

      const res = await post(tournamentId, "ack=TOURNAMENT_COMPLETED");

      expect(res.status, JSON.stringify(res.body)).toBe(201);
      expect(await overrideState(tournamentId)).toMatchObject({ status: "IN_PROGRESS", overridden: 1, statusChanged: 1 });
    });
  });

  describe("the round made by hand", () => {
    test.skipIf(!haveBbp)("ROUNDS_LIMIT_REACHED accepted, nobody left to pair: the budget stays", async () => {
      const { tournamentId, players } = await swissRoundOnePlayed(2, 1);
      await db.player.updateMany({ where: { id: { in: players.map((p) => p.id) } }, data: { active: false } });
      const before = await overrideState(tournamentId);

      const res = await post(tournamentId, "manual=1&ack=ROUNDS_LIMIT_REACHED");

      expect(res.status, JSON.stringify(res.body)).toBe(409);
      expect(res.body.code).toBe("NOT_ENOUGH_PARTICIPANTS");
      expect(await overrideState(tournamentId)).toEqual(before);
    });

    test("a finished round-robin schedule, completed tournament: both accepted, written with the extra round", async () => {
      const t = await createTournament(f, "ROUND_ROBIN");
      await addPlayers(f, t.id, 3);
      expect((await post(t.id, "")).status).toBe(201);
      await playOpenRounds(f, t.id, "white");
      await db.tournament.update({ where: { id: t.id }, data: { status: "COMPLETED" } });
      const before = await overrideState(t.id);

      const res = await post(t.id, "manual=1&ack=TOURNAMENT_COMPLETED,SCHEDULE_ALREADY_GENERATED");

      expect(res.status, JSON.stringify(res.body)).toBe(201);
      expect(await overrideState(t.id)).toMatchObject({
        status: "IN_PROGRESS",
        rounds: before.rounds + 1,
        stageRounds: [before.rounds + 1],
        overridden: 2,
        statusChanged: 1,
      });
    });
  });
});
