/**
 * A SINGLE-stage round robin can be grouped (open issues A12, review finding
 * 2), on real Postgres: the implicit stage accepts `config.groupCount`
 * through the stage PATCH (`validatePipeline` checks no rule on the terminal
 * stage), the round-robin generator then pairs every group's Berger schedule
 * inside its group, and the stage's ranking (`loadStageStandings`) is one
 * table per group. So the display surfaces must show such a tournament
 * grouped too, not only a pipeline's grouped stage.
 *
 * Individual (ROUND_ROBIN) and team (RR_TEAM).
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
}));

import { db } from "@/lib/db";
import { PATCH as patchStageRoute } from "@/app/api/tournaments/[id]/stages/[stageId]/route";
import { POST as generateRoundRoute } from "@/app/api/tournaments/[id]/rounds/route";
import { loadStageStandings } from "@/lib/stages/standings";
import {
  addPlayers,
  cleanupFixtures,
  createTournament,
  type FixtureContext,
} from "@/app/api/tournaments/[id]/rounds/__tests__/helpers/generation-fixtures";

const fixtureUser = { id: "" };
const haveDb = Boolean(process.env.DATABASE_URL);
vi.setConfig({ testTimeout: 60_000 });
const f: FixtureContext = { db, userId: "", run: `zz-single-stage-groups-${Date.now()}`, tournamentIds: [] };

type Res = { status: number; body: unknown };

function req(url: string, method: string, body?: unknown) {
  return new Request(`http://localhost${url}`, {
    method,
    ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { "content-type": "application/json" } }),
  });
}

describe.skipIf(!haveDb)("a single-stage round robin with groups (real DB)", () => {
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

  test.each(["ROUND_ROBIN", "RR_TEAM"] as const)(
    "%s: the implicit stage takes groupCount, the rounds pair inside the groups, the ranking is per group",
    async (type) => {
      const team = type === "RR_TEAM";
      const t = await createTournament(f, type, { rounds: 3, ...(team ? { boardCount: 1 } : {}) });
      const players = await addPlayers(f, t.id, 8);
      if (team) {
        for (const [i, p] of players.entries()) {
          await db.team.create({
            data: {
              tournamentId: t.id,
              name: `Team ${i + 1}`,
              startingRank: i + 1,
              members: { create: [{ playerId: p.id, boardNumber: 1 }] },
            },
          });
        }
      }
      const stage = await db.stage.findFirstOrThrow({ where: { tournamentId: t.id } });
      expect(await db.stage.count({ where: { tournamentId: t.id } })).toBe(1);

      // The stage PATCH accepts groups on the one (terminal) stage.
      const patched = (await patchStageRoute(
        req(`/api/tournaments/${t.id}/stages/${stage.id}`, "PATCH", {
          config: { pairingSystem: type, groupCount: 2 },
        }),
        { params: Promise.resolve({ id: t.id, stageId: stage.id }) },
      )) as unknown as Res;
      expect(patched.status, JSON.stringify(patched.body)).toBe(200);
      const groups = await db.stageGroup.findMany({ where: { stageId: stage.id }, orderBy: { index: "asc" } });
      expect(groups).toHaveLength(2);

      // Generation: every group's rounds at once, games only inside a group.
      const generated = (await generateRoundRoute(req(`/api/tournaments/${t.id}/rounds`, "POST"), {
        params: Promise.resolve({ id: t.id }),
      })) as unknown as Res;
      expect(generated.status, JSON.stringify(generated.body)).toBe(201);
      expect(await db.stage.count({ where: { tournamentId: t.id } })).toBe(1);

      const slots = await db.stageSlot.findMany({ where: { stageId: stage.id } });
      const groupOf = new Map(slots.map((s) => [(team ? s.teamId : s.playerId) ?? "", s.groupId]));
      expect(new Set(slots.map((s) => s.groupId))).toEqual(new Set(groups.map((g) => g.id)));
      const rounds = await db.round.findMany({
        where: { tournamentId: t.id },
        include: { pairings: true, teamPairings: true },
      });
      expect(rounds.length).toBe(3);
      let games = 0;
      for (const round of rounds) {
        const pairs = team
          ? round.teamPairings.map((m) => [m.homeTeamId, m.awayTeamId] as const)
          : round.pairings.map((p) => [p.whitePlayerId, p.blackPlayerId] as const);
        for (const [a, b] of pairs) {
          if (!a || !b) continue;
          games += 1;
          expect(groupOf.get(a)).toBe(groupOf.get(b));
        }
      }
      expect(games).toBe(12); // two groups of four: 6 games each

      // The stage's ranking: one table per group, four entrants each.
      await db.round.updateMany({ where: { tournamentId: t.id }, data: { status: "COMPLETED" } });
      const full = await db.tournament.findUniqueOrThrow({ where: { id: t.id } });
      const fresh = await db.stage.findUniqueOrThrow({ where: { id: stage.id } });
      const standings = await loadStageStandings(full, fresh);
      expect(standings.variant).toBe("grouped");
      if (standings.variant === "grouped") {
        expect(standings.groups.map((g) => g.label)).toEqual(groups.map((g) => g.label));
        expect(standings.groups.map((g) => g.standings.rows.length)).toEqual([4, 4]);
      }
    },
  );
});
