/**
 * A player withdrawn while the pairing engine runs, on real Postgres (final
 * review of docs/plans/arbiter-flexibility.md, finding 7).
 *
 * The Swiss generation re-checks its new round after the Tournament row lock
 * (`refuseWithdrawnInNewRound`): a game with a withdrawn player refused, but
 * the engine-assigned bye of a player withdrawn meanwhile was written — a
 * withdrawn player with a point in the new round. Now the pairing-allocated
 * bye refuses the same way (409 entrantsChangedDuringGeneration, nothing
 * written); a requested bye (an approved exclusion of the round) stays, as
 * the plan wrote it for the excluded player whatever their status. The team
 * twin (`refuseWithdrawnTeamsInNewRounds`) already counted a withdrawn team's
 * bye match: pinned here too.
 *
 * Runs only under `npm run test:integration` with DATABASE_URL set (a
 * throwaway database, src/app/api/CLAUDE.md) and bbpPairings in bin/.
 */
import "dotenv/config";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, test, expect, vi, beforeAll, afterAll, afterEach } from "vitest";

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
vi.mock("@/lib/backup", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/backup")>()),
  createAutoBackup: vi.fn(async () => undefined),
}));
vi.mock("@/lib/pairing/round-generation/notify", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/pairing/round-generation/notify")>()),
  fireRoundPublished: vi.fn(),
  fireRoundPublishedForList: vi.fn(),
  fireRoundPublishedEmail: vi.fn(),
}));
/** Runs after the engine answered and before the round is written: "while the engine ran". */
const hooks = {
  afterEngine: null as null | ((output: { byes: Array<{ player: string }> }) => Promise<void>),
  /** Runs after the plan of a round made by hand, before it is written. */
  afterManualPlan: null as null | (() => Promise<void>),
};
vi.mock("@/lib/pairing/round-generation/manual", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/pairing/round-generation/manual")>();
  return {
    ...actual,
    planManualRound: vi.fn(async (...args: Parameters<typeof actual.planManualRound>) => {
      const planned = await actual.planManualRound(...args);
      if (planned.ok && hooks.afterManualPlan) await hooks.afterManualPlan();
      return planned;
    }),
  };
});
vi.mock("@/lib/pairing/round-generation/swiss-engine-run", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/pairing/round-generation/swiss-engine-run")>();
  return {
    ...actual,
    runSwissEngine: vi.fn(async (...args: Parameters<typeof actual.runSwissEngine>) => {
      const run = await actual.runSwissEngine(...args);
      if (run.ok && hooks.afterEngine) await hooks.afterEngine(run.output);
      return run;
    }),
  };
});

import { db } from "@/lib/db";
import { POST as generateRoundRoute } from "@/app/api/tournaments/[id]/rounds/route";
import { refuseWithdrawnTeamsInNewRounds } from "@/lib/pairing/round-generation/entrants-check";
import { addPlayers, addTeams, cleanupFixtures, createTournament, type FixtureContext } from "./helpers/generation-fixtures";

const fixtureUser = { id: "" };
const haveDb = Boolean(process.env.DATABASE_URL);
vi.setConfig({ testTimeout: 60_000 });
const haveBbp = existsSync(join(process.cwd(), "bin", "bbpPairings"));
const f: FixtureContext = { db, userId: "", run: `zz-wd-bye-${Date.now()}`, tournamentIds: [] };

type Res = { status: number; body: Record<string, unknown> };

function post(tournamentId: string, query = ""): Promise<Res> {
  return generateRoundRoute(
    new Request(`http://localhost/api/tournaments/${tournamentId}/rounds${query ? `?${query}` : ""}`, { method: "POST" }),
    { params: Promise.resolve({ id: tournamentId }) },
  ) as unknown as Promise<Res>;
}

describe.skipIf(!haveDb)("a player withdrawn while the engine runs (real DB)", () => {
  beforeAll(async () => {
    const user = await db.user.create({ data: { email: `${f.run}@example.invalid`, name: f.run } });
    fixtureUser.id = user.id;
    f.userId = user.id;
  });

  afterEach(() => {
    hooks.afterEngine = null;
    hooks.afterManualPlan = null;
  });

  afterAll(async () => {
    await cleanupFixtures(f);
    if (fixtureUser.id) await db.user.delete({ where: { id: fixtureUser.id } });
    await db.$disconnect();
  });

  test.skipIf(!haveBbp)("the engine's bye goes to a player withdrawn meanwhile: 409, no round", async () => {
    const t = await createTournament(f, "SWISS");
    await addPlayers(f, t.id, 5);
    hooks.afterEngine = async (output) => {
      expect(output.byes).toHaveLength(1);
      await db.player.update({ where: { id: output.byes[0].player }, data: { active: false } });
    };

    const res = await post(t.id);

    expect(res.status, JSON.stringify(res.body)).toBe(409);
    expect(res.body.code).toBe("ENTRANTS_CHANGED_DURING_GENERATION");
    expect(await db.round.count({ where: { tournamentId: t.id } })).toBe(0);
    expect(await db.pairing.count({ where: { round: { tournamentId: t.id } } })).toBe(0);
  });

  test.skipIf(!haveBbp)("a requested bye (approved exclusion) of a player withdrawn meanwhile stays: 201", async () => {
    const t = await createTournament(f, "SWISS");
    const players = await addPlayers(f, t.id, 5);
    const placeholder = await db.round.create({ data: { tournamentId: t.id, roundNumber: 1, status: "PENDING" } });
    await db.excludedRound.create({ data: { roundId: placeholder.id, playerId: players[2].id, status: "APPROVED" } });
    hooks.afterEngine = async () => {
      await db.player.update({ where: { id: players[2].id }, data: { active: false } });
    };

    const res = await post(t.id);

    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const rows = await db.pairing.findMany({ where: { roundId: placeholder.id } });
    // Four paired players (two games) and the requested bye.
    expect(rows).toHaveLength(3);
    expect(rows.find((r) => r.whitePlayerId === players[2].id)).toMatchObject({ blackPlayerId: null });
  });

  test("Swiss round made by hand: a player withdrawn after the plan seeded their bye row refuses too", async () => {
    const t = await createTournament(f, "SWISS");
    const players = await addPlayers(f, t.id, 3);
    hooks.afterManualPlan = async () => {
      await db.player.update({ where: { id: players[1].id }, data: { active: false } });
    };

    const res = await post(t.id, "manual=1");

    expect(res.status, JSON.stringify(res.body)).toBe(409);
    expect(res.body.code).toBe("ENTRANTS_CHANGED_DURING_GENERATION");
    expect(await db.round.count({ where: { tournamentId: t.id } })).toBe(0);
  });

  test("the team twin counts a withdrawn team's bye match in a new round", async () => {
    const t = await createTournament(f, "SWISS_TEAM", { boardCount: 2 });
    const [t1] = await addTeams(f, t.id, 1, 2);
    const round = await db.round.create({ data: { tournamentId: t.id, roundNumber: 1, status: "PAIRED" } });
    await db.teamPairing.create({ data: { roundId: round.id, homeTeamId: t1.id, awayTeamId: null, homeScore: 2, awayScore: 0, matchNumber: 1 } });
    await db.team.update({ where: { id: t1.id }, data: { active: false } });

    await expect(refuseWithdrawnTeamsInNewRounds(db, [round.id])).rejects.toMatchObject({
      status: 409,
      code: "ENTRANTS_CHANGED_DURING_GENERATION",
    });
  });
});
