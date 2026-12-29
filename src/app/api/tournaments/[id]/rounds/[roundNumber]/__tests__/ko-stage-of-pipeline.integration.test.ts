/**
 * Final review, finding 9 — real Postgres: a Swiss tournament with an
 * appended knockout stage keeps `type: "SWISS"`. Result entry and
 * force-complete must judge the bracket round by its own system (stamped
 * `Round.pairingSystem`, else its stage's), so a best-of-three match decided
 * 2–0 completes the round and its unplayed game 3 is never forfeited.
 *
 * `koGamesPerMatch: 3` is set directly on the tournament (the conversion
 * that appends the stage keeps the creation default); the bracket round is
 * written as the stage engine writes it (slots, match numbers).
 *
 * Runs only under RUN_INTEGRATION=1 with a throwaway DATABASE_URL
 * (src/app/api/CLAUDE.md, "Integration tests").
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
  requireTournamentAccess: vi.fn(async () => ({ permission: "OWNER", session: { user: { id: user.id } } })),
  requireTournamentReadAccess: vi.fn(),
  requireConfigPermission: vi.fn(async () => null),
}));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));
vi.mock("@/lib/backup", () => ({ createAutoBackup: vi.fn(async () => null) }));
vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn(async () => undefined),
  userActor: vi.fn(() => ({ kind: "USER", userId: user.id })),
}));

const user = { id: "" };

import { db } from "@/lib/db";
import { PATCH } from "../route";
import type { GameResult } from "@/generated/prisma/client";

const haveDb = Boolean(process.env.DATABASE_URL);
const RUN = `zz-ko-stage-pipeline-${Date.now()}`;
const tournamentIds: string[] = [];

type Res = { status: number; body: unknown };
const patch = (tournamentId: string, body: unknown) =>
  PATCH({ json: () => Promise.resolve(body), url: `http://x/api/tournaments/${tournamentId}/rounds/4` } as Request, {
    params: Promise.resolve({ id: tournamentId, roundNumber: "4" }),
  }) as Promise<Res>;

/**
 * A Swiss tournament (3 rounds played, stage 0 completed) with an appended
 * KNOCKOUT stage whose first round (round 4) holds two best-of-three
 * matches: slot 1 = A–B with game 1 won by A, slot 2 = C–D with nothing
 * played. `stamped: false` leaves `Round.pairingSystem` NULL (a round paired
 * before the column existed) so only the stage names its system.
 */
async function pipelineRound(stamped: boolean) {
  const n = tournamentIds.length;
  const t = await db.tournament.create({
    data: {
      name: `${RUN} ${n}`,
      publicSlug: `${RUN}-${n}`,
      type: "SWISS",
      status: "IN_PROGRESS",
      rounds: 5,
      koGamesPerMatch: 3,
      createdById: user.id,
    },
  });
  tournamentIds.push(t.id);
  await db.stage.create({
    data: { tournamentId: t.id, index: 0, name: "Swiss", pairingSystem: "SWISS", status: "COMPLETED", rounds: 3 },
  });
  const ko = await db.stage.create({
    data: { tournamentId: t.id, index: 1, name: "KO", pairingSystem: "KNOCKOUT", status: "ACTIVE", rounds: 2 },
  });
  const [a, b, c, d] = await Promise.all(
    ["A", "B", "C", "D"].map((name, i) =>
      db.player.create({ data: { tournamentId: t.id, name, startingRank: i + 1 } }),
    ),
  );
  const round = await db.round.create({
    data: {
      tournamentId: t.id,
      roundNumber: 4,
      status: "IN_PROGRESS",
      stageId: ko.id,
      ...(stamped ? { pairingSystem: "KNOCKOUT", koRoundIndex: 1 } : {}),
    },
  });
  const games: Record<string, string> = {};
  const add = async (key: string, slot: number, match: number, white: string, black: string, result: GameResult) => {
    const p = await db.pairing.create({
      data: {
        roundId: round.id,
        boardNumber: slot,
        whitePlayerId: white,
        blackPlayerId: black,
        result,
        koBracketSlot: slot,
        koMatchNumber: match,
      },
    });
    games[key] = p.id;
  };
  await add("s1g1", 1, 1, a.id, b.id, "WHITE_WIN");
  await add("s1g2", 1, 2, b.id, a.id, "NOT_PLAYED");
  await add("s1g3", 1, 3, a.id, b.id, "NOT_PLAYED");
  await add("s2g1", 2, 1, c.id, d.id, "WHITE_WIN");
  await add("s2g2", 2, 2, d.id, c.id, "NOT_PLAYED");
  await add("s2g3", 2, 3, c.id, d.id, "NOT_PLAYED");
  return { tournament: t, round, games };
}

const resultOf = async (id: string) => (await db.pairing.findUniqueOrThrow({ where: { id } })).result;
const statusOf = async (id: string) => (await db.round.findUniqueOrThrow({ where: { id } })).status;

describe.skipIf(!haveDb)("a knockout stage of a Swiss pipeline (real DB)", () => {
  beforeAll(async () => {
    user.id = (await db.user.create({ data: { email: `${RUN}@example.invalid`, name: RUN } })).id;
  });

  afterAll(async () => {
    if (tournamentIds.length > 0) {
      await db.round.deleteMany({ where: { tournamentId: { in: tournamentIds } } });
      await db.tournament.deleteMany({ where: { id: { in: tournamentIds } } });
    }
    if (user.id) await db.user.delete({ where: { id: user.id } });
    await db.$disconnect();
  });

  test.each([true, false])(
    "result entry: both matches 2–0 complete the round, game 3 stays unplayed (stamped system: %s)",
    async (stamped) => {
      const { tournament, round, games } = await pipelineRound(stamped);
      const res = await patch(tournament.id, {
        results: [
          { pairingId: games.s1g2, result: "BLACK_WIN" },
          { pairingId: games.s2g2, result: "BLACK_WIN" },
        ],
      });
      expect(res.status).toBe(200);
      expect(await statusOf(round.id)).toBe("COMPLETED");
      expect(await resultOf(games.s1g3)).toBe("NOT_PLAYED");
      expect(await resultOf(games.s2g3)).toBe("NOT_PLAYED");
    },
  );

  test.each([true, false])(
    "force-complete: only the undecided match's games are forced (stamped system: %s)",
    async (stamped) => {
      const { tournament, round, games } = await pipelineRound(stamped);
      // Slot 1 decided 2–0; slot 2 stays 1–0 with two games to go.
      expect((await patch(tournament.id, { results: [{ pairingId: games.s1g2, result: "BLACK_WIN" }] })).status).toBe(
        200,
      );
      expect(await statusOf(round.id)).toBe("IN_PROGRESS");
      const res = await patch(tournament.id, { action: "forceComplete", acknowledge: ["FORCE_COMPLETE_ROUND"] });
      expect(res.status).toBe(200);
      expect(await resultOf(games.s1g3)).toBe("NOT_PLAYED");
      expect(await resultOf(games.s2g2)).toBe("DOUBLE_FORFEIT");
      expect(await resultOf(games.s2g3)).toBe("DOUBLE_FORFEIT");
      expect(await statusOf(round.id)).toBe("COMPLETED");
    },
  );
});
