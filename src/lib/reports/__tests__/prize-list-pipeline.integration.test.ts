/**
 * The prize list of a Swiss → knockout pipeline on real Postgres (final review
 * finding 17): a Swiss tournament with two rounds played is converted to a
 * knockout (`PUT …` `convertType`, the appended-stage conversion of
 * docs/plans/arbiter-flexibility.md Phase 3), the bracket is generated and
 * played with the lower seeds winning. While the bracket runs the prize list
 * is the Swiss table, marked preliminary; once the final is decided it is the
 * pipeline's final ranking — the bracket winner takes the first prize, not
 * the Swiss winner.
 *
 * Runs only under `npm run test:integration` with DATABASE_URL set (a
 * throwaway database). The knockout generator needs no pairing engine.
 */
import "dotenv/config";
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
  requireOwnerPermission: vi.fn(async () => null),
  assertEventAttachable: vi.fn(async () => null),
}));
vi.mock("next-intl/server", () => ({ getTranslations: vi.fn(async () => (key: string) => key) }));
vi.mock("@/lib/pairing/round-generation/notify", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/pairing/round-generation/notify")>()),
  fireRoundPublished: vi.fn(),
  fireRoundPublishedForList: vi.fn(),
  fireRoundPublishedEmail: vi.fn(),
}));

import { db } from "@/lib/db";
import { POST as generateRoundRoute } from "@/app/api/tournaments/[id]/rounds/route";
import { PUT as tournamentPutRoute } from "@/app/api/tournaments/[id]/route";
import { loadPrizeList } from "@/lib/reports/prize-list";
import {
  addPlayers,
  cleanupFixtures,
  createTournament,
  playOpenRounds,
  type FixtureContext,
} from "@/app/api/tournaments/[id]/rounds/__tests__/helpers/generation-fixtures";

const fixtureUser = { id: "" };
const haveDb = Boolean(process.env.DATABASE_URL);
vi.setConfig({ testTimeout: 120_000 });
const f: FixtureContext = { db, userId: "", run: `zz-prize-pipeline-${Date.now()}`, tournamentIds: [] };

type Res = { status: number; body: Record<string, unknown> };

const generate = (id: string) =>
  generateRoundRoute(new Request(`http://localhost/api/tournaments/${id}/rounds`, { method: "POST" }), {
    params: Promise.resolve({ id }),
  }) as unknown as Promise<Res>;
const convertToKnockout = (id: string) =>
  tournamentPutRoute(
    { json: () => Promise.resolve({ action: "convertType", targetType: "KNOCKOUT", cutSize: 4, acknowledge: ["CONVERT_AFTER_ROUNDS"] }) } as Request,
    { params: Promise.resolve({ id }) },
  ) as unknown as Promise<Res>;

async function prizeList(tournamentId: string) {
  const rounds = await db.round.findMany({
    where: { tournamentId },
    orderBy: { roundNumber: "asc" },
    select: { roundNumber: true, status: true, stageId: true },
  });
  const info = { name: "Prize Open", type: "SWISS" as const, dateFrom: null, dateTo: null, location: null };
  return loadPrizeList(tournamentId, info, { prizeCurrency: "EUR", prizeSplitMethod: "NO_SPLIT", rounds });
}

describe.skipIf(!haveDb)("prize list of a Swiss → knockout pipeline (real Postgres)", () => {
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

  test("preliminary from the Swiss table while the bracket runs; the bracket winner once it is decided", async () => {
    const t = await createTournament(f, "SWISS", { rounds: 3, status: "IN_PROGRESS" });
    const [p1, p2, p3, p4] = await addPlayers(f, t.id, 4);
    const stage = await db.stage.findFirstOrThrow({ where: { tournamentId: t.id } });
    await db.stage.update({ where: { id: stage.id }, data: { name: "Vorrunde", status: "ACTIVE" } });
    // Swiss: P1 2, P2 1, P3 0.5, P4 0.5.
    for (const [n, games] of [
      [1, [[p1, p4, "WHITE_WIN"], [p2, p3, "WHITE_WIN"]]],
      [2, [[p1, p2, "WHITE_WIN"], [p3, p4, "DRAW"]]],
    ] as const) {
      const round = await db.round.create({
        data: { tournamentId: t.id, roundNumber: n, status: "COMPLETED", stageId: stage.id, pairingSystem: "SWISS" },
      });
      let board = 1;
      for (const [white, black, result] of games) {
        await db.pairing.create({
          data: { roundId: round.id, boardNumber: board++, whitePlayerId: white.id, blackPlayerId: black.id, result },
        });
      }
    }
    await db.prizeConfig.createMany({
      data: [
        { tournamentId: t.id, place: 1, amount: 100 },
        { tournamentId: t.id, place: 2, amount: 50 },
      ],
    });

    const converted = await convertToKnockout(t.id);
    expect(converted.status, JSON.stringify(converted.body)).toBe(200);
    const stages = await db.stage.findMany({ where: { tournamentId: t.id }, orderBy: { index: "asc" } });
    expect(stages.map((s) => s.pairingSystem)).toEqual(["SWISS", "KNOCKOUT"]);
    const bracketName = stages[1].name;

    // Semi-finals: the lower seed wins both.
    const semis = await generate(t.id);
    expect(semis.status, JSON.stringify(semis.body)).toBe(201);

    const running = await prizeList(t.id);
    expect(running.basis).toEqual({ kind: "preliminary", stageName: "Vorrunde", finalStageName: bracketName });
    expect(running.entries.map((e) => [e.place, e.name, e.amount])).toEqual([
      [1, "P1", 100],
      [2, "P2", 50],
    ]);

    await playOpenRounds(f, t.id, "black");
    const final = await generate(t.id);
    expect(final.status, JSON.stringify(final.body)).toBe(201);
    const finalGame = await db.pairing.findFirstOrThrow({
      where: { round: { tournamentId: t.id, stageId: stages[1].id }, result: "NOT_PLAYED", blackPlayerId: { not: null } },
      include: { whitePlayer: true, blackPlayer: true },
    });
    expect([finalGame.whitePlayer.name, finalGame.blackPlayer!.name].sort()).toEqual(["P3", "P4"]);
    await playOpenRounds(f, t.id, "white");
    // The next generation finds the bracket decided and closes the stage.
    await generate(t.id);
    expect((await db.stage.findUniqueOrThrow({ where: { id: stages[1].id } })).status).toBe("COMPLETED");

    const decided = await prizeList(t.id);
    expect(decided.basis).toEqual({ kind: "final", stageCount: 2 });
    expect(decided.entries.map((e) => [e.place, e.name, e.amount, e.score])).toEqual([
      [1, finalGame.whitePlayer.name, 100, null],
      [2, finalGame.blackPlayer!.name, 50, null],
    ]);
    // The Swiss winner lost in the semi-final: no prize.
    expect(decided.entries.map((e) => e.name)).not.toContain("P1");
  });
});
