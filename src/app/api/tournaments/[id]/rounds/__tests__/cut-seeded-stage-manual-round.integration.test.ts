/**
 * A cut-seeded Swiss stage (a pipeline stage whose roster came from the
 * previous stage's cut), on real Postgres (final review of
 * docs/plans/arbiter-flexibility.md, finding 11).
 *
 * Neither generator is wired for such a stage (the Swiss engine would pair
 * the whole field instead of the stage's roster): STAGE_SYSTEM_NOT_WIRED.
 * Before, neither the engine nor `?manual=1` could create its round — the
 * arbiter was blocked with a workaround that did not help. Now a round made
 * by hand lifts it (class i for `manual`, like PREVIOUS_ROUND_INCOMPLETE):
 * the round belongs to the stage (its `stageId`, `pairingSystem` SWISS), is
 * seeded with the stage's roster only, is filled in the pairing editor, takes
 * results, and the stage's ranking reads it. The engine stays refused
 * (generation and regenerate / "pair the rest").
 *
 * Runs only under `npm run test:integration` with DATABASE_URL set (a
 * throwaway database, src/app/api/CLAUDE.md).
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
  requireTournamentReadAccess: vi.fn(async () => ({ access: "FULL", session: { user: { id: fixtureUser.id } } })),
  requireConfigPermission: vi.fn(async () => null),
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

import { db } from "@/lib/db";
import { POST as generateRoundRoute } from "@/app/api/tournaments/[id]/rounds/route";
import { GET as readinessRoute } from "@/app/api/tournaments/[id]/rounds/next/readiness/route";
import { PATCH as pairingsRoute } from "@/app/api/tournaments/[id]/rounds/[roundNumber]/pairings/route";
import { PATCH as roundRoute } from "@/app/api/tournaments/[id]/rounds/[roundNumber]/route";
import { POST as regenerateRoute } from "@/app/api/tournaments/[id]/rounds/[roundNumber]/regenerate/route";
import { loadStageContext } from "@/lib/stages/active-stage";
import { getStageEngine } from "@/lib/stages/registry";
import { addPlayers, cleanupFixtures, createTournament, type FixtureContext } from "./helpers/generation-fixtures";

const fixtureUser = { id: "" };
const haveDb = Boolean(process.env.DATABASE_URL);
vi.setConfig({ testTimeout: 60_000 });
const f: FixtureContext = { db, userId: "", run: `zz-cut-stage-${Date.now()}`, tournamentIds: [] };

type Res = { status: number; body: Record<string, unknown> & { [k: string]: unknown } };
type BlockBody = { code: string; block: { code: string; overridable: boolean; ack: string | null; consequence: string | null; workarounds: Array<{ id: string }> } };

function req(url: string, method: string, body?: unknown) {
  return new Request(`http://localhost${url}`, {
    method,
    ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { "content-type": "application/json" } }),
  });
}

function generate(id: string, query = "", body?: unknown): Promise<Res> {
  return generateRoundRoute(req(`/api/tournaments/${id}/rounds${query ? `?${query}` : ""}`, "POST", body), {
    params: Promise.resolve({ id }),
  }) as unknown as Promise<Res>;
}

/**
 * A Swiss → Swiss pipeline right after the cut: stage 0 (two rounds, played)
 * is COMPLETED, its TOP_K 4 transition put P1–P4 into stage 1 (StageSlots with
 * `entryRank`); P5, P6 were cut.
 */
async function swissFinalAfterTheCut() {
  const t = await createTournament(f, "SWISS", { rounds: 4, status: "IN_PROGRESS" });
  const players = await addPlayers(f, t.id, 6);
  const stage0 = await db.stage.findFirstOrThrow({ where: { tournamentId: t.id } });
  await db.stage.update({
    where: { id: stage0.id },
    data: {
      rounds: 2,
      status: "COMPLETED",
      transitionRule: { kind: "TOP_K", k: 4, seeding: "PRESERVE_RANK", tieAtCut: "TIEBREAK" },
    },
  });
  const stage1 = await db.stage.create({
    data: { tournamentId: t.id, index: 1, name: "Final", pairingSystem: "SWISS", rounds: 2, status: "PENDING", config: {} },
  });
  const [p1, p2, p3, p4, p5, p6] = players;
  for (const [n, games] of [
    [1, [[p1, p6], [p2, p5], [p3, p4]]],
    [2, [[p1, p2], [p3, p5], [p4, p6]]],
  ] as const) {
    const round = await db.round.create({
      data: { tournamentId: t.id, roundNumber: n, status: "COMPLETED", stageId: stage0.id, pairingSystem: "SWISS" },
    });
    let board = 1;
    for (const [w, b] of games) {
      await db.pairing.create({
        data: { roundId: round.id, boardNumber: board++, whitePlayerId: w.id, blackPlayerId: b.id, result: "WHITE_WIN" },
      });
    }
  }
  for (const [i, p] of [p1, p2, p3, p4].entries()) {
    await db.stageSlot.create({ data: { stageId: stage1.id, playerId: p.id, seed: i + 1, entryRank: i + 1 } });
  }
  return { tournamentId: t.id, players, stage1Id: stage1.id };
}

describe.skipIf(!haveDb)("a cut-seeded Swiss stage: the round made by hand (real DB)", () => {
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

  test("the engine is refused with a working way out; the round made by hand accepts the block", async () => {
    const { tournamentId } = await swissFinalAfterTheCut();

    const engine = await generate(tournamentId);
    expect(engine.status).toBe(409);
    const engineBlock = (engine.body as unknown as BlockBody).block;
    expect(engineBlock).toMatchObject({ code: "STAGE_SYSTEM_NOT_WIRED", overridable: false });
    expect(engineBlock.workarounds.map((w) => w.id)).toEqual(["pairManually"]);

    const manual = await generate(tournamentId, "manual=1");
    expect(manual.status).toBe(409);
    expect((manual.body as unknown as BlockBody).block).toMatchObject({
      code: "STAGE_SYSTEM_NOT_WIRED",
      overridable: true,
      ack: "STAGE_SYSTEM_NOT_WIRED",
      consequence: "consequenceManual.STAGE_SYSTEM_NOT_WIRED",
    });

    // The readiness panel says the same: no engine round, a round by hand is possible.
    const readiness = (await readinessRoute(req(`/api/tournaments/${tournamentId}/rounds/next/readiness`, "GET"), {
      params: Promise.resolve({ id: tournamentId }),
    })) as unknown as Res;
    expect(readiness.body).toMatchObject({ ready: false, manual: { ready: true } });
    expect((readiness.body.blocks as BlockBody[]).map((b) => b.block.code)).toEqual(["STAGE_SYSTEM_NOT_WIRED"]);
  });

  test("created by hand, filled in the editor, played: a round of the stage, ranked by the stage", async () => {
    const { tournamentId, players, stage1Id } = await swissFinalAfterTheCut();
    const [p1, p2, p3, p4] = players;

    const created = await generate(tournamentId, "manual=1&ack=STAGE_SYSTEM_NOT_WIRED");
    expect(created.status, JSON.stringify(created.body)).toBe(201);

    const round = await db.round.findUniqueOrThrow({
      where: { tournamentId_roundNumber: { tournamentId, roundNumber: 3 } },
      include: { pairings: { orderBy: { boardNumber: "asc" } } },
    });
    expect(round).toMatchObject({ stageId: stage1Id, pairingSystem: "SWISS", status: "PAIRED" });
    // The stage's roster only — the players cut after stage 0 are not seeded.
    expect(round.pairings.map((p) => p.whitePlayerId)).toEqual([p1.id, p2.id, p3.id, p4.id]);
    expect(round.pairings.every((p) => p.blackPlayerId === null)).toBe(true);
    expect((await db.stage.findUniqueOrThrow({ where: { id: stage1Id } })).status).toBe("ACTIVE");
    expect(
      await db.tournamentAuditEvent.count({ where: { tournamentId, type: "BLOCK_OVERRIDDEN" } }),
    ).toBe(1);

    // The pairing editor: two games.
    const edited = (await pairingsRoute(
      req(`/api/tournaments/${tournamentId}/rounds/3/pairings`, "PATCH", {
        deletions: round.pairings.map((p) => p.id),
        additions: [
          { whitePlayerId: p1.id, blackPlayerId: p3.id, boardNumber: 1 },
          { whitePlayerId: p4.id, blackPlayerId: p2.id, boardNumber: 2 },
        ],
      }),
      { params: Promise.resolve({ id: tournamentId, roundNumber: "3" }) },
    )) as unknown as Res;
    expect(edited.status, JSON.stringify(edited.body)).toBe(200);

    // The engine may not re-pair the stage's round (it would pair the whole field).
    for (const body of [{ acknowledge: ["REGENERATE_HAND_MADE_ROUND"] }, { keepPaired: true }]) {
      const regenerated = (await regenerateRoute(req(`/api/tournaments/${tournamentId}/rounds/3/regenerate`, "POST", body), {
        params: Promise.resolve({ id: tournamentId, roundNumber: "3" }),
      })) as unknown as Res;
      expect(regenerated.status, JSON.stringify(regenerated.body)).toBe(409);
      expect((regenerated.body as unknown as BlockBody).block.code).toBe("STAGE_SYSTEM_NOT_WIRED");
    }

    // Results.
    const games = await db.pairing.findMany({ where: { roundId: round.id }, orderBy: { boardNumber: "asc" } });
    expect(games).toHaveLength(2);
    const results = (await roundRoute(
      req(`/api/tournaments/${tournamentId}/rounds/3`, "PATCH", {
        results: [
          { pairingId: games[0].id, result: "WHITE_WIN" },
          { pairingId: games[1].id, result: "DRAW" },
        ],
      }),
      { params: Promise.resolve({ id: tournamentId, roundNumber: "3" }) },
    )) as unknown as Res;
    expect(results.status, JSON.stringify(results.body)).toBe(200);
    expect((await db.round.findUniqueOrThrow({ where: { id: round.id } })).status).toBe("COMPLETED");

    // The stage's ranking reads the round: its roster only, its points only.
    const tournament = await db.tournament.findUniqueOrThrow({ where: { id: tournamentId } });
    const stage1 = await db.stage.findUniqueOrThrow({ where: { id: stage1Id } });
    const ranking = await getStageEngine("SWISS").rankStage(await loadStageContext(tournament, stage1));
    const score = new Map(ranking.map((r) => [r.playerId, r.score]));
    expect([...score.keys()].sort()).toEqual([p1.id, p2.id, p3.id, p4.id].sort());
    expect(score.get(p1.id)).toBe(1);
    expect(score.get(p2.id)).toBe(0.5);
    expect(score.get(p4.id)).toBe(0.5);
    expect(score.get(p3.id)).toBe(0);

    // The stage's next round: again by hand.
    const next = await generate(tournamentId);
    expect((next.body as unknown as BlockBody).block.code).toBe("STAGE_SYSTEM_NOT_WIRED");
    expect((await generate(tournamentId, "manual=1&ack=STAGE_SYSTEM_NOT_WIRED")).status).toBe(201);
  });

  test.each(["ROUND_ROBIN", "SWISS_TEAM", "RR_TEAM"] as const)(
    "a cut-seeded %s stage: an empty round of the stage, no schedule block, the stage budget untouched",
    async (system) => {
      const { tournamentId, stage1Id } = await swissFinalAfterTheCut();
      if (system !== "ROUND_ROBIN") {
        // A team pipeline: the same shape with team stages and team slots.
        await db.tournament.update({ where: { id: tournamentId }, data: { type: system === "RR_TEAM" ? "SWISS_TEAM" : system, boardCount: 2 } });
        await db.stage.updateMany({ where: { tournamentId, index: 0 }, data: { pairingSystem: "SWISS_TEAM" } });
        await db.stageSlot.deleteMany({ where: { stageId: stage1Id } });
        for (let i = 0; i < 4; i++) {
          const team = await db.team.create({ data: { tournamentId, name: `T${i + 1}`, startingRank: i + 1 } });
          await db.stageSlot.create({ data: { stageId: stage1Id, teamId: team.id, seed: i + 1, entryRank: i + 1 } });
        }
      }
      await db.stage.update({ where: { id: stage1Id }, data: { pairingSystem: system } });

      const res = await generate(tournamentId, "manual=1&ack=STAGE_SYSTEM_NOT_WIRED");

      expect(res.status, JSON.stringify(res.body)).toBe(201);
      const round = await db.round.findUniqueOrThrow({
        where: { tournamentId_roundNumber: { tournamentId, roundNumber: 3 } },
        include: { pairings: true, teamPairings: true },
      });
      expect(round).toMatchObject({ stageId: stage1Id, pairingSystem: system });
      expect(round.pairings).toEqual([]);
      expect(round.teamPairings).toEqual([]);
      expect((await db.stage.findUniqueOrThrow({ where: { id: stage1Id } })).rounds).toBe(2);
    },
  );
});
