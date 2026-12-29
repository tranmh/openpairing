/**
 * Two generations of the same round at once, on real Postgres (final review
 * of docs/plans/arbiter-flexibility.md, finding 3).
 *
 * Both requests pass every prelude guard before either writes (a rendezvous
 * at the generation's auto-backup, the prelude's last step), so both plan the
 * same round number. The first transaction creates the round; the second
 * meets the unique round number — or, reusing a PENDING placeholder, finds
 * it PAIRED under its row lock — and answers the explained 409
 * ROUND_ALREADY_CREATED (class ii: reload / open the pairings), never a 500
 * and never a second write over the first round. For every generator
 * scenario of the characterization (all seven types; knockout single, double
 * SINGLE_FINAL, double BRACKET_RESET; the hand-made rounds) and the
 * hand-made round of every system.
 *
 * Runs only under `npm run test:integration` with DATABASE_URL set (a
 * throwaway database, src/app/api/CLAUDE.md); the Swiss scenarios need the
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
/**
 * The rendezvous: while armed, each generation waits at its auto-backup until
 * `expected` generations arrived there — all of them have passed the prelude.
 */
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

function armRendezvous(expected: number) {
  rendezvous.expected = expected;
  rendezvous.arrived = 0;
  rendezvous.gate = new Promise<void>((resolve) => {
    rendezvous.release = resolve;
  });
}

function disarmRendezvous() {
  rendezvous.expected = 0;
  rendezvous.release?.();
}

import { db } from "@/lib/db";
import { POST as generateRoundRoute } from "@/app/api/tournaments/[id]/rounds/route";
import {
  GENERATION_SCENARIOS,
  addPlayers,
  addTeams,
  cleanupFixtures,
  createTournament,
  normalizedState,
  playOpenRounds,
  type FixtureContext,
  type GenerationScenario,
} from "./helpers/generation-fixtures";

const fixtureUser = { id: "" };
const haveDb = Boolean(process.env.DATABASE_URL);
vi.setConfig({ testTimeout: 60_000 });
const haveBbp = existsSync(join(process.cwd(), "bin", "bbpPairings"));
const f: FixtureContext = { db, userId: "", run: `zz-race-gen-${Date.now()}`, tournamentIds: [] };

type Res = { status: number; body: Record<string, unknown> & { [k: string]: unknown } };

function post(tournamentId: string, query: string): Promise<Res> {
  return generateRoundRoute(
    new Request(`http://localhost/api/tournaments/${tournamentId}/rounds${query ? `?${query}` : ""}`, { method: "POST" }),
    { params: Promise.resolve({ id: tournamentId }) },
  ) as unknown as Promise<Res>;
}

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

/** Two generations with the same query at once, both past the prelude before either writes. */
async function raceTwo(tournamentId: string, query: string): Promise<Res[]> {
  armRendezvous(2);
  try {
    return await Promise.all([post(tournamentId, query), post(tournamentId, query)]);
  } finally {
    disarmRendezvous();
  }
}

function expectOneCreatedOneExplained(answers: Res[]) {
  expect(answers.map((a) => a.status).sort(), JSON.stringify(answers.map((a) => a.body))).toEqual([201, 409]);
  const refused = answers.find((a) => a.status === 409)!;
  expect(refused.body).toMatchObject({
    code: "ROUND_ALREADY_CREATED",
    block: { code: "ROUND_ALREADY_CREATED", overridable: false },
  });
  const workarounds = (refused.body.block as { workarounds: Array<{ id: string }> }).workarounds.map((w) => w.id);
  expect(workarounds).toEqual(["reloadRounds", "openPairings"]);
}

const needsEngine = (s: GenerationScenario) => s.name.startsWith("SWISS");

describe.skipIf(!haveDb)("two generations of the same round at once (real DB)", () => {
  beforeAll(async () => {
    const user = await db.user.create({ data: { email: `${f.run}@example.invalid`, name: f.run } });
    fixtureUser.id = user.id;
    f.userId = user.id;
  });

  afterAll(async () => {
    disarmRendezvous();
    await cleanupFixtures(f);
    if (fixtureUser.id) await db.user.delete({ where: { id: fixtureUser.id } });
    await db.$disconnect();
  });

  describe.each(GENERATION_SCENARIOS.map((s) => [s.name, s] as const))("%s", (_name, scenario) => {
    test.skipIf(needsEngine(scenario) && !haveBbp)(
      "one 201, one 409 ROUND_ALREADY_CREATED; the rows of a single generation",
      async () => {
        const plain = await upToLastGeneration(scenario);
        const plainAnswer = await post(plain.tournamentId, plain.query);
        const plainState = await normalizedState(f, plain.tournamentId);
        // A refusal (a tied match) or a decided bracket creates no round: nothing to race for.
        if (plainAnswer.status !== 201 || plainState.rounds.length === 0) return;

        const { tournamentId, query } = await upToLastGeneration(scenario);
        const answers = await raceTwo(tournamentId, query);

        expectOneCreatedOneExplained(answers);
        // Exactly what one generation writes: the second wrote nothing.
        expect(await normalizedState(f, tournamentId)).toEqual(plainState);
      },
    );
  });

  // The hand-made round of the systems the scenarios above do not race by hand.
  test.each([
    ["ROUND_ROBIN", "manual=1"],
    ["WAM", "manual=1"],
    ["KNOCKOUT", "manual=1"],
    ["SWISS_TEAM", "manual=1"],
    ["RR_TEAM", "manual=1"],
    ["KNOCKOUT_TEAM", "manual=1"],
  ] as const)("%s, round made by hand (?%s): one round, the other ROUND_ALREADY_CREATED", async (type, query) => {
    const t = await createTournament(f, type, {
      boardCount: 2,
      ...(type === "KNOCKOUT" || type === "KNOCKOUT_TEAM"
        ? { koBracketFormat: "SINGLE_ELIMINATION", koSeedingMethod: "BY_RATING" }
        : {}),
    });
    if (type === "SWISS_TEAM" || type === "RR_TEAM" || type === "KNOCKOUT_TEAM") await addTeams(f, t.id, 4, 2);
    else await addPlayers(f, t.id, 4, (i) => (type === "WAM" ? { group: i % 2 === 0 ? "A" : "B" } : {}));

    const answers = await raceTwo(t.id, query);

    expectOneCreatedOneExplained(answers);
    expect(await db.round.count({ where: { tournamentId: t.id } })).toBe(1);
  });

  test("a PENDING placeholder (announced bye) is reused once: the second keeps its hands off the first round", async () => {
    const t = await createTournament(f, "SWISS");
    const players = await addPlayers(f, t.id, 5);
    const placeholder = await db.round.create({ data: { tournamentId: t.id, roundNumber: 1, status: "PENDING" } });
    await db.excludedRound.create({ data: { roundId: placeholder.id, playerId: players[4].id, status: "APPROVED" } });

    const answers = await raceTwo(t.id, "manual=1");

    expectOneCreatedOneExplained(answers);
    const rounds = await db.round.findMany({ where: { tournamentId: t.id }, include: { pairings: true } });
    expect(rounds).toHaveLength(1);
    expect(rounds[0].id).toBe(placeholder.id);
    // One bye row per active player and the announced bye — written once.
    expect(rounds[0].pairings).toHaveLength(5);
    expect(await db.excludedRound.count({ where: { roundId: placeholder.id } })).toBe(1);
  });
});
