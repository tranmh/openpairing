/**
 * A team short of boards (final review, finding 12) — real Postgres, real
 * bbpPairings for Swiss team.
 *
 * Before: a Swiss / round-robin team with fewer active members than boards
 * was left out of the round silently (no match, no bye, no message). Now it
 * is paired; each board it cannot staff is a board row with the present
 * player and no opponent, lost by forfeit (`WHITE_WIN_FORFEIT` for the
 * present player — DSB / FIDE practice), counted in the match score from the
 * start. The round completes when the played boards are entered (the
 * forfeited board needs no entry), and the team standings score it. The
 * team knockout bracket keeps the team in its slot with the same boards.
 *
 * Runs only under `npm run test:integration` with DATABASE_URL set (a
 * throwaway database, src/app/api/CLAUDE.md).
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
vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn(async () => undefined),
  userActor: vi.fn(() => ({ kind: "USER", userId: fixtureUser.id })),
}));

import type { TournamentType } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { POST as generateRoundRoute } from "@/app/api/tournaments/[id]/rounds/route";
import { PATCH as roundPatchRoute } from "@/app/api/tournaments/[id]/rounds/[roundNumber]/route";
import { calculateTeamStandings } from "@/lib/tiebreak/team-calculator";
import { addTeams, cleanupFixtures, createTournament, type FixtureContext } from "./helpers/generation-fixtures";

const fixtureUser = { id: "" };
const haveDb = Boolean(process.env.DATABASE_URL);
const haveBbp = existsSync(join(process.cwd(), "bin", "bbpPairings"));
vi.setConfig({ testTimeout: 60_000 });
const f: FixtureContext = { db, userId: "", run: `zz-short-team-${Date.now()}`, tournamentIds: [] };

async function generate(tournamentId: string) {
  return (await generateRoundRoute(
    new Request(`http://localhost/api/tournaments/${tournamentId}/rounds`, { method: "POST" }),
    { params: Promise.resolve({ id: tournamentId }) },
  )) as unknown as { status: number; body: unknown };
}

async function enterResults(tournamentId: string, roundNumber: number, boardResults: { boardPairingId: string; result: string }[]) {
  return (await roundPatchRoute(
    new Request(`http://localhost/api/tournaments/${tournamentId}/rounds/${roundNumber}`, {
      method: "PATCH",
      body: JSON.stringify({ boardResults }),
    }),
    { params: Promise.resolve({ id: tournamentId, roundNumber: String(roundNumber) }) },
  )) as unknown as { status: number; body: unknown };
}

/** Four teams of two boards; T4's board-2 player withdrawn (no reserve). */
async function setup(type: TournamentType, data: Parameters<typeof createTournament>[2] = {}) {
  const t = await createTournament(f, type, { boardCount: 2, ...data });
  const teams = await addTeams(f, t.id, 4, 2);
  await db.player.updateMany({ where: { tournamentId: t.id, name: "T4.2" }, data: { active: false } });
  return { tournamentId: t.id, teams };
}

/** The matches of a round with their boards, by name. */
async function matchesOf(tournamentId: string, roundNumber: number) {
  const round = await db.round.findUniqueOrThrow({
    where: { tournamentId_roundNumber: { tournamentId, roundNumber } },
    include: {
      teamPairings: {
        orderBy: [{ matchNumber: "asc" }, { id: "asc" }],
        include: {
          homeTeam: { select: { name: true } },
          awayTeam: { select: { name: true } },
          boardPairings: {
            orderBy: { boardNumber: "asc" },
            include: { whitePlayer: { select: { name: true } }, blackPlayer: { select: { name: true } } },
          },
        },
      },
    },
  });
  return { round, matches: round.teamPairings };
}

describe.skipIf(!haveDb)("a team short of boards is paired, its empty board lost by forfeit (real DB)", () => {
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

  test.skipIf(!haveBbp)("SWISS_TEAM: paired, forfeit board scored, the round completes from the played boards, standings count it", async () => {
    const { tournamentId } = await setup("SWISS_TEAM", { pairingsAccordingTo: "MATCH_POINTS_2_1_0" });
    const res = await generate(tournamentId);
    expect(res.status).toBe(201);

    const { matches } = await matchesOf(tournamentId, 1);
    const t4 = matches.find((m) => m.homeTeam.name === "T4" || m.awayTeam?.name === "T4");
    expect(t4).toBeDefined();
    const t4Home = t4!.homeTeam.name === "T4";
    const forfeit = t4!.boardPairings.find((b) => b.blackPlayerId === null)!;
    expect(forfeit).toMatchObject({ boardNumber: 2, result: "WHITE_WIN_FORFEIT" });
    expect(forfeit.whitePlayer.name).not.toMatch(/^T4\./);
    expect(t4Home ? [t4!.homeScore, t4!.awayScore] : [t4!.awayScore, t4!.homeScore]).toEqual([0, 1]);

    // Every played board drawn: the round is complete without touching the forfeit.
    const played = matches.flatMap((m) => m.boardPairings).filter((b) => b.blackPlayerId !== null);
    const entered = await enterResults(tournamentId, 1, played.map((b) => ({ boardPairingId: b.id, result: "DRAW" })));
    expect(entered.status).toBe(200);

    const after = await matchesOf(tournamentId, 1);
    expect(after.round.status).toBe("COMPLETED");
    const t4After = after.matches.find((m) => m.id === t4!.id)!;
    expect(t4Home ? [t4After.homeScore, t4After.awayScore] : [t4After.awayScore, t4After.homeScore]).toEqual([0.5, 1.5]);

    const standings = await calculateTeamStandings(tournamentId);
    const row = (name: string) => standings.rows.find((r) => r.name === name)!;
    const opponent = t4Home ? t4!.awayTeam!.name : t4!.homeTeam.name;
    expect(row("T4")).toMatchObject({ matchPoints: 0, gamePoints: 0.5 });
    expect(row(opponent)).toMatchObject({ matchPoints: 2, gamePoints: 1.5 });

    // Round 2 pairs T4 again.
    expect((await generate(tournamentId)).status).toBe(201);
    const round2 = await matchesOf(tournamentId, 2);
    expect(round2.matches.some((m) => m.homeTeam.name === "T4" || m.awayTeam?.name === "T4")).toBe(true);
  });

  test("RR_TEAM: T4 plays every round, board 2 lost by forfeit each time", async () => {
    const { tournamentId } = await setup("RR_TEAM", { rrMode: "standard" });
    const res = await generate(tournamentId);
    expect(res.status).toBe(201);
    for (const roundNumber of [1, 2, 3]) {
      const { matches } = await matchesOf(tournamentId, roundNumber);
      const t4 = matches.find((m) => m.homeTeam.name === "T4" || m.awayTeam?.name === "T4")!;
      expect(t4.awayTeamId).not.toBeNull();
      expect(t4.boardPairings.map((b) => [b.boardNumber, b.blackPlayerId === null, b.result])).toEqual([
        [1, false, "NOT_PLAYED"],
        [2, true, "WHITE_WIN_FORFEIT"],
      ]);
    }
  });

  test("KNOCKOUT_TEAM: T4 keeps its slot; its board 2 is lost by forfeit, the match score counts it", async () => {
    const { tournamentId } = await setup("KNOCKOUT_TEAM", { rounds: 0 });
    const res = await generate(tournamentId);
    expect(res.status).toBe(201);
    const { matches } = await matchesOf(tournamentId, 1);
    const t4 = matches.find((m) => m.homeTeam.name === "T4" || m.awayTeam?.name === "T4")!;
    const t4Home = t4.homeTeam.name === "T4";
    expect(t4.boardPairings.find((b) => b.boardNumber === 2)).toMatchObject({ blackPlayerId: null, result: "WHITE_WIN_FORFEIT" });
    expect(t4Home ? [t4.homeScore, t4.awayScore] : [t4.awayScore, t4.homeScore]).toEqual([0, 1]);
  });
});
