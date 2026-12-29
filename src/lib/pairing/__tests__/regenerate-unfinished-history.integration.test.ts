/**
 * Final review, finding 2 — real Postgres, real bbpPairings.
 *
 * After accepting PREVIOUS_ROUND_INCOMPLETE and making round N+1 by hand,
 * "pair the rest automatically" (regenerate keepPaired) and the full
 * regenerate ran the Swiss engine on the COMPLETED rounds only. The
 * unfinished round N was missing from the history: the engine paired round
 * N+1 as if it were round N (the TRF is positional) and could repeat round
 * N's games. The unfinished round is history too: its games without a result
 * reach the engine as played 0–0 (opponent and colour kept, no points
 * invented — `roundsToPastGames` maps NOT_PLAYED to 0 for both), which
 * bbpPairings and JaVaFo read as "met".
 *
 * Runs only under RUN_INTEGRATION=1 with a throwaway DATABASE_URL; skipped
 * without the bbpPairings binary (BBP_PAIRINGS_PATH or bin/bbpPairings).
 */
import "dotenv/config";
import { existsSync } from "fs";
import { join } from "path";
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
}));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));
vi.mock("@/lib/backup", () => ({ createAutoBackup: vi.fn(async () => null) }));
vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn(async () => undefined),
  userActor: vi.fn(() => ({ kind: "USER", userId: user.id })),
}));
vi.mock("@/lib/pairing/round-generation/notify", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/pairing/round-generation/notify")>()),
  fireRoundPublished: vi.fn(),
  fireRoundPublishedForList: vi.fn(),
  fireRoundPublishedEmail: vi.fn(),
}));

const user = { id: "" };

import { db } from "@/lib/db";
import { POST as regenerateRoute } from "@/app/api/tournaments/[id]/rounds/[roundNumber]/regenerate/route";
import type { GameResult } from "@/generated/prisma/client";

const haveDb = Boolean(process.env.DATABASE_URL);
const haveBbp = existsSync(process.env.BBP_PAIRINGS_PATH || join(process.cwd(), "bin", "bbpPairings"));
const RUN = `zz-regen-unfinished-${Date.now()}`;
const tournamentIds: string[] = [];

type Res = { status: number; body: unknown };
const regenerate = (tournamentId: string, body: unknown) =>
  regenerateRoute(
    new Request(`http://localhost/api/tournaments/${tournamentId}/rounds/3/regenerate`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id: tournamentId, roundNumber: "3" }) },
  ) as Promise<Res>;

type Row = [white: number, black: number | null, result: GameResult];

/**
 * Six players P1..P6 (P1 strongest). Round 1 COMPLETED: P1–P4 1-0, P5–P2
 * 0-1, P3–P6 1-0. Round 2 not finished (`round2Status`), its games as
 * given. Round 3 PAIRED, made by hand: `round3` rows (isManual).
 */
async function tournamentWith(round2: Row[], round2Status: "PAIRED" | "IN_PROGRESS", round3: Row[]) {
  const n = tournamentIds.length;
  const t = await db.tournament.create({
    data: {
      name: `${RUN} ${n}`,
      publicSlug: `${RUN}-${n}`,
      type: "SWISS",
      status: "IN_PROGRESS",
      rounds: 5,
      pairingEngine: "BBP_PAIRINGS",
      createdById: user.id,
    },
  });
  tournamentIds.push(t.id);
  const players: { id: string; name: string }[] = [];
  for (let i = 1; i <= 6; i++) {
    players.push(
      await db.player.create({
        data: { tournamentId: t.id, name: `P${i}`, startingRank: i, ratingNational: 2100 - i * 50 },
      }),
    );
  }
  const id = (k: number) => players[k - 1].id;
  const writeRound = async (roundNumber: number, status: "COMPLETED" | "PAIRED" | "IN_PROGRESS", rows: Row[], isManual: boolean) => {
    const round = await db.round.create({
      data: { tournamentId: t.id, roundNumber, status, pairingSystem: "SWISS" },
    });
    let board = 1;
    for (const [w, b, result] of rows) {
      await db.pairing.create({
        data: {
          roundId: round.id,
          boardNumber: board++,
          whitePlayerId: id(w),
          blackPlayerId: b === null ? null : id(b),
          result,
          isManual,
        },
      });
    }
    return round;
  };
  await writeRound(1, "COMPLETED", [[1, 4, "WHITE_WIN"], [5, 2, "BLACK_WIN"], [3, 6, "WHITE_WIN"]], false);
  await writeRound(2, round2Status, round2, false);
  const round3Row = await writeRound(3, "PAIRED", round3, true);
  const nameOf = new Map(players.map((p) => [p.id, p.name]));
  return { tournament: t, round3: round3Row, nameOf };
}

/** The unordered pairs of a round's games ("P1-P2", lower number first). */
async function gamePairs(roundId: string, nameOf: Map<string, string>) {
  const rows = await db.pairing.findMany({ where: { roundId, blackPlayerId: { not: null } } });
  return rows.map((r) => [nameOf.get(r.whitePlayerId)!, nameOf.get(r.blackPlayerId!)!].sort().join("-")).sort();
}

describe.skipIf(!haveDb || !haveBbp)("regenerate with an unfinished earlier round (real DB, real bbpPairings)", () => {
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

  test("full regenerate of round 3 never repeats a game of the unfinished round 2", async () => {
    // Round 2 is exactly what the engine pairs after round 1 alone; one result is in.
    const { tournament, round3, nameOf } = await tournamentWith(
      [[2, 1, "WHITE_WIN"], [4, 3, "NOT_PLAYED"], [6, 5, "NOT_PLAYED"]],
      "IN_PROGRESS",
      [[1, null, "BYE"], [2, null, "BYE"], [3, null, "BYE"], [4, null, "BYE"], [5, null, "BYE"], [6, null, "BYE"]],
    );
    const res = await regenerate(tournament.id, { acknowledge: ["REGENERATE_HAND_MADE_ROUND"] });
    expect(res.status).toBe(200);
    const pairs = await gamePairs(round3.id, nameOf);
    expect(pairs).toHaveLength(3);
    for (const rematch of ["P1-P2", "P3-P4", "P5-P6", "P1-P4", "P2-P5", "P3-P6"]) {
      expect(pairs).not.toContain(rematch);
    }
  });

  test("pair the rest keeps the hand-made board and never repeats a game of the unfinished round 2", async () => {
    // Round 2 (no result yet): P2–P3, P5–P4, P1–P6. Round 3 by hand: P1–P5,
    // the rest still on their placeholder bye rows. With round 1 alone the
    // engine would pair P2–P3 again (both on 1 point, P3–P6 already met).
    const { tournament, round3, nameOf } = await tournamentWith(
      [[2, 3, "NOT_PLAYED"], [5, 4, "NOT_PLAYED"], [1, 6, "NOT_PLAYED"]],
      "PAIRED",
      [[1, 5, "NOT_PLAYED"], [2, null, "BYE"], [3, null, "BYE"], [4, null, "BYE"], [6, null, "BYE"]],
    );
    const res = await regenerate(tournament.id, { keepPaired: true });
    expect(res.status).toBe(200);
    const pairs = await gamePairs(round3.id, nameOf);
    expect(pairs).toContain("P1-P5");
    expect(pairs).toHaveLength(3);
    for (const rematch of ["P2-P3", "P4-P5", "P1-P6", "P1-P4", "P2-P5", "P3-P6"]) {
      expect(pairs).not.toContain(rematch);
    }
  });
});
