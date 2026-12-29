/**
 * Final review, finding 5 — real Postgres: the pairing editors accept an
 * edit of an IN_PROGRESS round that leaves every game with a result as it
 * is. An edit racing a result entry on the same game decides on the rows as
 * they are under the round lock (src/lib/rounds/lock.ts), both orders:
 *
 * - result first, the edit waits: the edit sees the result under the lock →
 *   409 PAIRING_HAS_RESULT, nothing of the edit written, the result kept;
 * - edit first, the result entry waits: the game it targets is gone → a 4xx,
 *   no 5xx, no result written on a deleted row.
 *
 * The second writer is started from inside the first one's transaction (a
 * one-shot hook in the mocked `logAudit`, which runs after the round lock)
 * and the first commits only once the second is waiting for a lock
 * (`pg_locks`), as in copy/__tests__/test-copy.integration.test.ts.
 *
 * Runs only under RUN_INTEGRATION=1 with a throwaway DATABASE_URL.
 */
import "dotenv/config";
import { describe, test, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";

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
  logAudit: vi.fn(async (args: { type: string }) => {
    const hook = auditHook.fn;
    if (hook && args.type === auditHook.type) {
      auditHook.fn = null;
      await hook();
    }
  }),
  userActor: vi.fn(() => ({ kind: "USER", userId: user.id })),
}));

const user = { id: "" };
const auditHook: { type: string; fn: null | (() => Promise<void>) } = { type: "", fn: null };

import { db } from "@/lib/db";
import { PATCH as roundPatch } from "../../route";
import { PATCH as editPairingsRoute } from "../route";
import { PATCH as editTeamPairingsRoute } from "../../team-pairings/route";

const haveDb = Boolean(process.env.DATABASE_URL);
const RUN = `zz-in-progress-edit-${Date.now()}`;
const tournamentIds: string[] = [];

type Res = { status: number; body: { code?: string; error?: string } };
const req = (body: unknown) => ({ json: () => Promise.resolve(body), url: "http://localhost/x" }) as unknown as Request;
const params = (id: string) => ({ params: Promise.resolve({ id, roundNumber: "1" }) });
const enterResults = (id: string, body: unknown) => roundPatch(req(body), params(id)) as Promise<Res>;
const editPairings = (id: string, body: unknown) => editPairingsRoute(req(body), params(id)) as Promise<Res>;
const editTeamPairings = (id: string, body: unknown) => editTeamPairingsRoute(req(body), params(id)) as Promise<Res>;

/** Resolves once another backend waits for a lock (the second writer reached the round lock). */
async function someoneWaitsForALock() {
  for (let i = 0; i < 200; i++) {
    const rows = await db.$queryRaw<{ n: bigint }[]>`SELECT count(*)::bigint AS n FROM pg_locks WHERE NOT granted`;
    if (Number(rows[0].n) > 0) return;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error("the second writer never waited for the round lock");
}

async function createTournament(type: "SWISS" | "SWISS_TEAM", extra: Record<string, unknown> = {}) {
  const n = tournamentIds.length;
  const t = await db.tournament.create({
    data: {
      name: `${RUN} ${n}`,
      publicSlug: `${RUN}-${n}`,
      type,
      status: "IN_PROGRESS",
      rounds: 5,
      createdById: user.id,
      ...extra,
    },
  });
  tournamentIds.push(t.id);
  return t;
}

/**
 * A Swiss round 1 made by hand and under way: g1 P1–P2 1-0, g2 P3–P4 and
 * g3 P5–P6 without a result, P7 and P8 still on their bye rows.
 */
async function individualRound() {
  const t = await createTournament("SWISS");
  const p: { id: string }[] = [];
  for (let i = 1; i <= 8; i++) {
    p.push(await db.player.create({ data: { tournamentId: t.id, name: `P${i}`, startingRank: i } }));
  }
  const round = await db.round.create({
    data: { tournamentId: t.id, roundNumber: 1, status: "IN_PROGRESS", pairingSystem: "SWISS" },
  });
  const mk = (board: number, w: number, b: number | null, result: "WHITE_WIN" | "NOT_PLAYED" | "BYE") =>
    db.pairing.create({
      data: {
        roundId: round.id,
        boardNumber: board,
        whitePlayerId: p[w - 1].id,
        blackPlayerId: b === null ? null : p[b - 1].id,
        result,
        isManual: true,
      },
    });
  const g1 = await mk(1, 1, 2, "WHITE_WIN");
  const g2 = await mk(2, 3, 4, "NOT_PLAYED");
  const g3 = await mk(3, 5, 6, "NOT_PLAYED");
  const b7 = await mk(4, 7, null, "BYE");
  const b8 = await mk(5, 8, null, "BYE");
  return { t, round, p, g1, g2, g3, b7, b8 };
}

/**
 * A Swiss-team round 1 under way: three matches of two boards, m1 with a
 * board result, m2 and m3 without one.
 */
async function teamRound() {
  const t = await createTournament("SWISS_TEAM", { boardCount: 2 });
  const teams = [];
  const members: string[][] = [];
  for (let i = 0; i < 6; i++) {
    const team = await db.team.create({ data: { tournamentId: t.id, name: `T${i + 1}`, startingRank: i + 1 } });
    const ids: string[] = [];
    for (let b = 1; b <= 2; b++) {
      const player = await db.player.create({
        data: { tournamentId: t.id, name: `T${i + 1}-${b}`, startingRank: i * 2 + b },
      });
      await db.teamMember.create({ data: { teamId: team.id, playerId: player.id, boardNumber: b } });
      ids.push(player.id);
    }
    teams.push(team);
    members.push(ids);
  }
  const round = await db.round.create({
    data: { tournamentId: t.id, roundNumber: 1, status: "IN_PROGRESS", pairingSystem: "SWISS_TEAM" },
  });
  const matches = [];
  let matchNumber = 0;
  for (const [home, away, firstResult] of [
    [0, 1, "WHITE_WIN"],
    [2, 3, "NOT_PLAYED"],
    [4, 5, "NOT_PLAYED"],
  ] as const) {
    const tp = await db.teamPairing.create({
      data: { roundId: round.id, homeTeamId: teams[home].id, awayTeamId: teams[away].id, isManual: true, matchNumber: ++matchNumber },
    });
    const boards = [];
    for (let b = 0; b < 2; b++) {
      boards.push(
        await db.boardPairing.create({
          data: {
            teamPairingId: tp.id,
            boardNumber: b + 1,
            whitePlayerId: members[home][b],
            blackPlayerId: members[away][b],
            result: b === 0 ? firstResult : "NOT_PLAYED",
          },
        }),
      );
    }
    matches.push({ tp, boards });
  }
  return { t, round, teams, matches };
}

describe.skipIf(!haveDb)("editing a round under way vs a result entry (real DB)", () => {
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

  beforeEach(() => {
    auditHook.fn = null;
  });

  test("individual, no race: the late players are paired, the game with a result stays", async () => {
    const { t, round, p, g1, b7, b8 } = await individualRound();
    const res = await editPairings(t.id, {
      updates: [{ pairingId: b7.id, whitePlayerId: p[6].id, blackPlayerId: p[7].id, boardNumber: 4 }],
      deletions: [b8.id],
      additions: [],
    });
    expect(res.status).toBe(200);
    const rows = await db.pairing.findMany({ where: { roundId: round.id }, orderBy: { boardNumber: "asc" } });
    expect(rows).toHaveLength(4);
    expect(rows.find((r) => r.id === g1.id)?.result).toBe("WHITE_WIN");
    expect(rows.find((r) => r.id === b7.id)).toMatchObject({ blackPlayerId: p[7].id, result: "NOT_PLAYED" });
    expect((await db.round.findUniqueOrThrow({ where: { id: round.id } })).status).toBe("IN_PROGRESS");
  });

  test("individual, result first: the waiting edit of the same game answers PAIRING_HAS_RESULT", async () => {
    const { t, p, g2 } = await individualRound();
    let edit: Promise<Res> | null = null;
    auditHook.type = "RESULT_ENTERED";
    auditHook.fn = async () => {
      // Swap the colours of g2 (no result in the pre-read).
      edit = editPairings(t.id, {
        updates: [{ pairingId: g2.id, whitePlayerId: p[3].id, blackPlayerId: p[2].id, boardNumber: 2 }],
        deletions: [],
        additions: [],
      });
      await someoneWaitsForALock();
    };
    const entry = await enterResults(t.id, { results: [{ pairingId: g2.id, result: "DRAW" }] });
    expect(entry.status).toBe(200);
    const edited = await edit!;
    expect(edited.status).toBe(409);
    expect(edited.body.code).toBe("PAIRING_HAS_RESULT");
    const after = await db.pairing.findUniqueOrThrow({ where: { id: g2.id } });
    expect([after.whitePlayerId, after.blackPlayerId, after.result]).toEqual([p[2].id, p[3].id, "DRAW"]);
  });

  test("individual, edit first: the waiting result entry finds its game gone (4xx), nothing written", async () => {
    const { t, round, p, g2, b7, b8 } = await individualRound();
    let entry: Promise<Res> | null = null;
    auditHook.type = "PAIRING_EDITED_MANUALLY";
    auditHook.fn = async () => {
      entry = enterResults(t.id, { results: [{ pairingId: g2.id, result: "DRAW" }] });
      await someoneWaitsForALock();
    };
    // g2 dissolved: P3 against P7, P4 against P8 (the late players' bye rows).
    const edited = await editPairings(t.id, {
      updates: [
        { pairingId: b7.id, whitePlayerId: p[2].id, blackPlayerId: p[6].id, boardNumber: 2 },
        { pairingId: b8.id, whitePlayerId: p[3].id, blackPlayerId: p[7].id, boardNumber: 4 },
      ],
      deletions: [g2.id],
      additions: [],
    });
    expect(edited.status).toBe(200);
    const entered = await entry!;
    expect(entered.status).toBeGreaterThanOrEqual(400);
    expect(entered.status).toBeLessThan(500);
    expect(await db.pairing.findUnique({ where: { id: g2.id } })).toBeNull();
    const rows = await db.pairing.findMany({ where: { roundId: round.id } });
    expect(rows.filter((r) => r.result === "DRAW")).toHaveLength(0);
  });

  test("team, result first: the waiting replacement of the same match answers PAIRING_HAS_RESULT", async () => {
    const { t, matches } = await teamRound();
    const [, m2] = matches;
    let edit: Promise<Res> | null = null;
    auditHook.type = "RESULT_ENTERED";
    auditHook.fn = async () => {
      edit = editTeamPairings(t.id, {
        updates: [{ teamPairingId: m2.tp.id, homeTeamId: m2.tp.awayTeamId, awayTeamId: m2.tp.homeTeamId }],
      });
      await someoneWaitsForALock();
    };
    const entry = await enterResults(t.id, { boardResults: [{ boardPairingId: m2.boards[1].id, result: "BLACK_WIN" }] });
    expect(entry.status).toBe(200);
    const edited = await edit!;
    expect(edited.status).toBe(409);
    expect(edited.body.code).toBe("PAIRING_HAS_RESULT");
    const after = await db.teamPairing.findUniqueOrThrow({ where: { id: m2.tp.id } });
    expect([after.homeTeamId, after.awayTeamId]).toEqual([m2.tp.homeTeamId, m2.tp.awayTeamId]);
    expect((await db.boardPairing.findUniqueOrThrow({ where: { id: m2.boards[1].id } })).result).toBe("BLACK_WIN");
  });

  test("team, edit first: the waiting board result finds its match replaced (4xx); the new match has no result", async () => {
    const { t, round, matches } = await teamRound();
    const [m1, m2] = matches;
    let entry: Promise<Res> | null = null;
    auditHook.type = "PAIRING_EDITED_MANUALLY";
    auditHook.fn = async () => {
      entry = enterResults(t.id, { boardResults: [{ boardPairingId: m2.boards[1].id, result: "BLACK_WIN" }] });
      await someoneWaitsForALock();
    };
    const edited = await editTeamPairings(t.id, {
      updates: [{ teamPairingId: m2.tp.id, homeTeamId: m2.tp.awayTeamId, awayTeamId: m2.tp.homeTeamId }],
    });
    expect(edited.status).toBe(200);
    const entered = await entry!;
    expect(entered.status).toBeGreaterThanOrEqual(400);
    expect(entered.status).toBeLessThan(500);
    expect(await db.boardPairing.findUnique({ where: { id: m2.boards[1].id } })).toBeNull();
    const replaced = await db.teamPairing.findFirstOrThrow({
      where: { roundId: round.id, homeTeamId: m2.tp.awayTeamId! },
      include: { boardPairings: true },
    });
    expect(replaced.boardPairings.map((b) => b.result)).toEqual(["NOT_PLAYED", "NOT_PLAYED"]);
    // The match with a result is untouched.
    expect((await db.boardPairing.findUniqueOrThrow({ where: { id: m1.boards[0].id } })).result).toBe("WHITE_WIN");
  });
});
