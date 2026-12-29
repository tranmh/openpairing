/**
 * Late entry and the post-start move against concurrent writers — real
 * Postgres (docs/plans/arbiter-flexibility.md, Phase 4).
 *
 * 1. Missed-round byes written into a COMPLETED round vs a reopen of that
 *    round (the result entry's way back into it), both orders. The bye
 *    writer locks the round first and decides on the status it reads under
 *    the lock: second after the reopen it refuses (409, nothing written);
 *    first, the reopen waits and then reopens a round holding the bye.
 *    Deterministic with a rendezvous inside each transaction.
 * 2. A move out of a started tournament vs generating its next round, both
 *    orders: the move commits while the engine runs (the generation's own
 *    re-check after the Tournament row lock refuses the withdrawn player:
 *    409, nothing written), or the round is generated between the move's
 *    pre-checks and its transaction (the move's re-check under the
 *    Tournament row finds the new game: 409 MOVE_OPEN_GAME, rolled back).
 * 3. A move into a started tournament vs generating its next round, both
 *    orders: both succeed; the late entrant is not in the new round and has
 *    its missed-round bye.
 * Orders 2–3 use one-shot hooks in the stubbed Swiss engine (between the
 * generation's player read and its transaction) and in the mocked
 * auto-backup (between the move's pre-checks and its transaction).
 *
 * Runs only under `npm run test:integration` with DATABASE_URL set (a
 * throwaway database, src/app/api/CLAUDE.md).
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
  requireTournamentAccess: vi.fn(async () => ({ permission: "OWNER", session: { user: { id: raceUser.id } } })),
  requireTournamentReadAccess: vi.fn(async () => ({ access: "FULL" })),
  requireConfigPermission: vi.fn(async () => null),
  requireOwnerPermission: vi.fn(async () => null),
  assertEventAttachable: vi.fn(async () => null),
}));
vi.mock("next-intl/server", () => ({ getTranslations: vi.fn(async () => (key: string) => key) }));
vi.mock("@/lib/backup", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/backup")>()),
  createAutoBackup: vi.fn(async (_id: string, reason: string) => {
    const hook = backupHooks[reason];
    delete backupHooks[reason];
    if (hook) await hook();
  }),
}));
vi.mock("@/lib/pairing/round-generation/swiss-engine-run", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/pairing/round-generation/swiss-engine-run")>();
  return {
    ...actual,
    runSwissEngine: vi.fn(
      async (args: { allPlayers: readonly { id: string }[]; pairablePlayerIds: ReadonlySet<string> }) => {
        const ids = args.allPlayers.map((p) => p.id).filter((pid) => args.pairablePlayerIds.has(pid));
        // One-shot hook: runs after the generation read its players, before its transaction.
        const hook = engineHook.run;
        engineHook.run = null;
        if (hook) await hook();
        const pairings = [];
        for (let i = 0; i + 1 < ids.length; i += 2) pairings.push({ white: ids[i], black: ids[i + 1] });
        return { ok: true, output: { pairings, byes: ids.length % 2 ? [{ player: ids[ids.length - 1] }] : [] } };
      },
    ),
  };
});
vi.mock("@/lib/pairing/round-generation/notify", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/pairing/round-generation/notify")>()),
  fireRoundPublished: vi.fn(),
  fireRoundPublishedForList: vi.fn(),
  fireRoundPublishedEmail: vi.fn(),
}));
vi.mock("@/lib/rate-limit", () => ({
  consumeRateLimit: vi.fn(async () => ({ allowed: true, retryAfterMs: 0 })),
}));
// The move's gate: it holds the rounds and the players of both tournaments
// (lockMoveRounds, lockMovePlayers) and has written its rows, its next step is
// the Tournament rows (global lock order, src/lib/rounds/lock.ts). Every mode
// reaches it — a re-point, a copy and a move back that only reactivates. The
// gate once sat on the move's read of the target's highest starting rank;
// since 9110cb23 (F-A1) that read happens after the Tournament rows and only
// for rows that need a rank, so a move back never reached it.
vi.mock("@/lib/player-move/apply", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/player-move/apply")>();
  return {
    ...actual,
    lockMoveTournaments: async (...args: Parameters<typeof actual.lockMoveTournaments>) => {
      await hitHolding("moveLocked", args[0] as unknown as RawQuery);
      return actual.lockMoveTournaments(...args);
    },
  };
});
vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn(async (args: { type: string }) => {
    audits.push(args.type);
    await hit(`audit:${args.type}`);
  }),
  userActor: vi.fn(() => ({ kind: "USER", userId: raceUser.id })),
}));

const raceUser = { id: "" };
const audits: string[] = [];
const backupHooks: Record<string, () => Promise<unknown>> = {};
const engineHook: { run: (() => Promise<unknown>) | null } = { run: null };

type Point = "lateRows" | "moveLocked" | "genRound" | `audit:${string}`;
const gate = {
  points: new Set<Point>(),
  arrived: 0,
  waiters: [] as Array<() => void>,
  firstArrival: Promise.resolve(),
  resolveFirst: () => {},
  timeoutMs: 500,
};
/**
 * The backend that holds the gate (its transaction's locks), so
 * `someoneWaitsForALock` waits for a backend blocked by THIS transaction —
 * not for any lock wait in the database (other integration files run in
 * parallel workers against the same database and wait on locks of their own).
 */
let holderPid: number | null = null;
type RawQuery = { $queryRaw: <T>(q: TemplateStringsArray, ...v: unknown[]) => Promise<T> };
async function hitHolding(point: Point, tx: RawQuery): Promise<void> {
  if (gate.points.has(point) && gate.arrived === 0) {
    const rows = await tx.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
    holderPid = rows[0].pid;
  }
  await hit(point);
}
function resetGate(points: Point[], timeoutMs = 500) {
  holderPid = null;
  gate.points = new Set(points);
  gate.arrived = 0;
  gate.waiters = [];
  gate.timeoutMs = timeoutMs;
  gate.firstArrival = new Promise<void>((resolve) => {
    gate.resolveFirst = resolve;
  });
}
/** Let every transaction waiting at the gate go on. */
function releaseGate() {
  for (const release of gate.waiters.splice(0)) release();
}
async function hit(point: Point): Promise<void> {
  if (!gate.points.has(point)) return;
  gate.arrived += 1;
  if (gate.arrived === 1) gate.resolveFirst();
  if (gate.arrived >= 2) {
    for (const release of gate.waiters.splice(0)) release();
    return;
  }
  await new Promise<void>((resolve) => {
    gate.waiters.push(resolve);
    setTimeout(resolve, gate.timeoutMs);
  });
}

vi.mock("@/lib/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/db")>();
  const wrapTx = (tx: object) =>
    new Proxy(tx, {
      get(target, model, receiver) {
        const delegate = Reflect.get(target, model, receiver);
        if (model === "round") {
          // A generation creating its new round: after its rating snapshot
          // (round 1 holds every player of the tournament from there on),
          // before its Tournament step.
          return new Proxy(delegate as object, {
            get(d, method) {
              const fn = Reflect.get(d, method) as unknown;
              if (typeof fn !== "function") return fn;
              if (method !== "create") return (fn as (a: unknown) => unknown).bind(d);
              return async (args: unknown) => {
                await hitHolding("genRound", target as RawQuery);
                return (fn as (a: unknown) => unknown).call(d, args);
              };
            },
          });
        }
        if (model !== "pairing") return typeof delegate === "function" ? delegate.bind(target) : delegate;
        return new Proxy(delegate as object, {
          get(d, method) {
            const fn = Reflect.get(d, method) as unknown;
            if (typeof fn !== "function" || typeof method !== "string") return fn;
            return async (args: { where?: Record<string, unknown> } | undefined) => {
              // The late-entry writer reading the entrant's rows under the round lock.
              if (method === "findMany" && args?.where && "OR" in args.where && "roundId" in args.where) {
                await hit("lateRows");
              }
              return (fn as (a: unknown) => unknown).call(d, args);
            };
          },
        });
      },
    });
  const db = new Proxy(actual.db, {
    get(target, prop) {
      if (prop === "$transaction") {
        return (arg: unknown, opts?: unknown) =>
          typeof arg === "function"
            ? target.$transaction((tx) => (arg as (t: unknown) => unknown)(wrapTx(tx)) as Promise<unknown>, opts as never)
            : target.$transaction(arg as never, opts as never);
      }
      const v = Reflect.get(target, prop);
      return typeof v === "function" ? v.bind(target) : v;
    },
  });
  return { ...actual, db };
});

import { db } from "@/lib/db";
import { PATCH as roundPatchRoute } from "@/app/api/tournaments/[id]/rounds/[roundNumber]/route";
import { POST as generateRoundRoute } from "@/app/api/tournaments/[id]/rounds/route";
import { POST as movePlayersRoute } from "../move/route";
import { PUT as missedRoundsRoute } from "../[playerId]/missed-rounds/route";

const haveDb = Boolean(process.env.DATABASE_URL);
const RUN = `zz-late-entry-race-${Date.now()}`;
const tournamentIds: string[] = [];
const eventIds: string[] = [];

type Res = { status: number; body: unknown };
const req = (body: unknown) => ({ json: () => Promise.resolve(body) }) as Request;
const call = (p: Promise<unknown>) => p as Promise<Res>;
const reopen = (tournamentId: string) =>
  call(roundPatchRoute(req({ action: "reopen" }), { params: Promise.resolve({ id: tournamentId, roundNumber: "1" }) }));
const putMissed = (tournamentId: string, playerId: string, body: unknown) =>
  call(missedRoundsRoute(req(body), { params: Promise.resolve({ id: tournamentId, playerId }) }));
const generate = (tournamentId: string) =>
  call(
    generateRoundRoute(new Request(`http://localhost/api/tournaments/${tournamentId}/rounds`, { method: "POST" }), {
      params: Promise.resolve({ id: tournamentId }),
    }),
  );
const move = (sourceId: string, body: unknown) =>
  call(movePlayersRoute(req(body), { params: Promise.resolve({ id: sourceId }) }));

/** A Swiss tournament with four players and round 1 COMPLETED (P1–P4 1–0, P2–P3 ½). */
async function startedSwiss(eventId?: string) {
  const n = tournamentIds.length;
  const tournament = await db.tournament.create({
    data: {
      name: `${RUN} ${n}`,
      publicSlug: `${RUN}-${n}`,
      type: "SWISS",
      status: "IN_PROGRESS",
      rounds: 5,
      createdById: raceUser.id,
      ...(eventId ? { eventId } : {}),
    },
  });
  tournamentIds.push(tournament.id);
  const stage = await db.stage.create({
    data: { tournamentId: tournament.id, index: 0, name: "Main", pairingSystem: "SWISS", rounds: 5, status: "ACTIVE", config: {} },
  });
  const players = [];
  for (let i = 0; i < 4; i++) {
    players.push(
      await db.player.create({
        data: { tournamentId: tournament.id, name: `P${i + 1}`, startingRank: i + 1, ratingNational: 2000 - i * 50 },
      }),
    );
  }
  const round = await db.round.create({
    data: { tournamentId: tournament.id, roundNumber: 1, status: "COMPLETED", stageId: stage.id, pairingSystem: "SWISS" },
  });
  const [a, b, c, d] = players;
  await db.pairing.create({ data: { roundId: round.id, boardNumber: 1, whitePlayerId: a.id, blackPlayerId: d.id, result: "WHITE_WIN" } });
  await db.pairing.create({ data: { roundId: round.id, boardNumber: 2, whitePlayerId: b.id, blackPlayerId: c.id, result: "DRAW" } });
  return { tournament, stage, round, players };
}

async function createEvent() {
  const event = await db.event.create({
    data: { name: RUN, publicSlug: `${RUN}-event-${eventIds.length}`, createdById: raceUser.id },
  });
  eventIds.push(event.id);
  return event;
}

/** A Swiss tournament of the event that has not started: four players, no round. */
async function unstartedSwiss(eventId: string) {
  const n = tournamentIds.length;
  const tournament = await db.tournament.create({
    data: { name: `${RUN} ${n}`, publicSlug: `${RUN}-${n}`, type: "SWISS", status: "SETUP", rounds: 5, createdById: raceUser.id, eventId },
  });
  tournamentIds.push(tournament.id);
  await db.stage.create({
    data: { tournamentId: tournament.id, index: 0, name: "Main", pairingSystem: "SWISS", rounds: 5, status: "PENDING", config: {} },
  });
  const players = [];
  for (let i = 0; i < 4; i++) {
    players.push(
      await db.player.create({
        data: { tournamentId: tournament.id, name: `U${i + 1}`, startingRank: i + 1, ratingNational: 2400 - i * 50 },
      }),
    );
  }
  return { tournament, players };
}

/** Round 1 of a tournament that has not started (the start list accepted as it stands). */
const generateFirst = (tournamentId: string) =>
  call(
    generateRoundRoute(new Request(`http://localhost/api/tournaments/${tournamentId}/rounds?force=1`, { method: "POST" }), {
      params: Promise.resolve({ id: tournamentId }),
    }),
  );

/** Resolves once another backend waits for a row lock (the second writer met the first one's locks). */
async function someoneWaitsForALock() {
  if (holderPid === null) throw new Error("no transaction holds the gate");
  for (let i = 0; i < 200; i++) {
    const rows = await db.$queryRaw<{ n: bigint }[]>`
      SELECT count(*)::bigint AS n FROM pg_stat_activity WHERE ${holderPid}::int = ANY(pg_blocking_pids(pid))`;
    if (Number(rows[0].n) > 0) return;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error("the second writer never waited for a lock");
}

/** A late entrant without rows (added in the tournament after round 1). */
async function lateEntrant(tournamentId: string) {
  return db.player.create({ data: { tournamentId, name: "Late", startingRank: 5, ratingNational: 1500 } });
}

describe.skipIf(!haveDb)("late entry and the post-start move vs concurrent writers (real DB)", () => {
  beforeAll(async () => {
    const user = await db.user.create({ data: { email: `${RUN}@example.invalid`, name: RUN } });
    raceUser.id = user.id;
  });

  afterAll(async () => {
    if (tournamentIds.length > 0) {
      await db.round.deleteMany({ where: { tournamentId: { in: tournamentIds } } });
      await db.tournament.deleteMany({ where: { id: { in: tournamentIds } } });
    }
    if (eventIds.length > 0) await db.event.deleteMany({ where: { id: { in: eventIds } } });
    if (raceUser.id) await db.user.delete({ where: { id: raceUser.id } });
    await db.$disconnect();
  });

  beforeEach(() => {
    resetGate([]);
    audits.length = 0;
    engineHook.run = null;
    for (const k of Object.keys(backupHooks)) delete backupHooks[k];
  });

  test("missed-round bye first, reopen second: both 200; the reopened round holds the bye", async () => {
    resetGate(["lateRows", "audit:ROUND_REOPENED"]);
    const { tournament, round } = await startedSwiss();
    const late = await lateEntrant(tournament.id);

    const m = putMissed(tournament.id, late.id, { missedRounds: [{ roundNumber: 1, result: "HALF_POINT_BYE" }] });
    await gate.firstArrival; // the bye writer holds the round lock, at its row read
    const r = reopen(tournament.id);
    const [rm, rr] = await Promise.all([m, r]);

    expect([rm.status, rr.status]).toEqual([200, 200]);
    const rows = await db.pairing.findMany({ where: { roundId: round.id, whitePlayerId: late.id } });
    expect(rows.map((p) => [p.blackPlayerId, p.result, p.boardNumber])).toEqual([[null, "HALF_POINT_BYE", 3]]);
    expect((await db.round.findUniqueOrThrow({ where: { id: round.id } })).status).toBe("IN_PROGRESS");
  });

  test("reopen first, missed-round bye second: the writer sees the reopened round under the lock → 409, nothing written", async () => {
    resetGate(["audit:ROUND_REOPENED", "lateRows"]);
    const { tournament, round } = await startedSwiss();
    const late = await lateEntrant(tournament.id);

    const r = reopen(tournament.id);
    await gate.firstArrival; // the reopen holds the round lock, before its audit entry
    const m = putMissed(tournament.id, late.id, { missedRounds: [{ roundNumber: 1, result: "BYE" }] });
    const [rr, rm] = await Promise.all([r, m]);

    expect(rr.status).toBe(200);
    expect(rm).toEqual({
      status: 409,
      body: { error: "missedRoundNotCompleted", code: "MISSED_ROUNDS_CONFLICT" },
    });
    expect(await db.pairing.count({ where: { roundId: round.id, whitePlayerId: late.id } })).toBe(0);
    expect(audits).not.toContain("PLAYER_UPDATED");
    // The round still has exactly its two games, and no status was touched by the bye writer.
    expect(await db.pairing.count({ where: { roundId: round.id } })).toBe(2);
  });

  test("move out of a started source committed while its next round's engine ran: the generation refuses, nothing written", async () => {
    const event = await createEvent();
    const source = await startedSwiss(event.id);
    const target = await startedSwiss(event.id);
    const mover = source.players[0];

    let moveRes: Res | null = null;
    engineHook.run = async () => {
      moveRes = await move(source.tournament.id, {
        destinationTournamentId: target.tournament.id,
        playerIds: [mover.id],
        acknowledge: ["MOVE_SOURCE_STARTED"],
      });
    };
    const g = await generate(source.tournament.id);

    expect(moveRes).toMatchObject({ status: 200 });
    expect(g.status).toBe(409);
    expect(g.body).toMatchObject({ code: "ENTRANTS_CHANGED_DURING_GENERATION" });
    expect(await db.round.count({ where: { tournamentId: source.tournament.id, roundNumber: 2 } })).toBe(0);
    // Paired again (now without the moved player): fine.
    const again = await generate(source.tournament.id);
    expect(again.status).toBeLessThan(300);
    const r2 = await db.round.findFirstOrThrow({
      where: { tournamentId: source.tournament.id, roundNumber: 2 },
      include: { pairings: true },
    });
    expect(r2.pairings.some((p) => p.whitePlayerId === mover.id || p.blackPlayerId === mover.id)).toBe(false);
  });

  test("next round of the source generated between the move's checks and its transaction: MOVE_OPEN_GAME, rolled back", async () => {
    const event = await createEvent();
    const source = await startedSwiss(event.id);
    const target = await startedSwiss(event.id);
    const mover = source.players[0];

    let genRes: Res | null = null;
    backupHooks.PLAYER_MOVE = async () => {
      genRes = await generate(source.tournament.id);
    };
    const m = await move(source.tournament.id, {
      destinationTournamentId: target.tournament.id,
      playerIds: [mover.id],
      acknowledge: ["MOVE_SOURCE_STARTED"],
    });

    expect((genRes as Res | null)?.status).toBeLessThan(300);
    expect(m.status).toBe(409);
    expect(m.body).toMatchObject({ block: { code: "MOVE_OPEN_GAME" } });
    const after = await db.player.findUniqueOrThrow({ where: { id: mover.id } });
    expect(after).toMatchObject({ active: true, withdrawnAt: null, tournamentId: source.tournament.id });
    expect(await db.player.count({ where: { tournamentId: target.tournament.id, name: mover.name } })).toBe(1); // target's own P1 only
    expect(audits).not.toContain("PLAYER_MOVED");
  });

  test("move into a started target committed while the target's next round's engine ran: both succeed; not paired, bye kept", async () => {
    const event = await createEvent();
    const source = await startedSwiss(event.id);
    const target = await startedSwiss(event.id);
    const mover = source.players[3];

    let moveRes: Res | null = null;
    engineHook.run = async () => {
      moveRes = await move(source.tournament.id, {
        destinationTournamentId: target.tournament.id,
        playerIds: [mover.id],
        acknowledge: ["MOVE_SOURCE_STARTED"],
        missedRounds: [{ roundNumber: 1, result: "ZERO_POINT_BYE" }],
      });
    };
    const g = await generate(target.tournament.id);

    expect(moveRes).toMatchObject({ status: 200 });
    expect(g.status).toBeLessThan(300);
    const copy = await db.player.findFirstOrThrow({ where: { tournamentId: target.tournament.id, name: mover.name, startingRank: 5 } });
    const r2 = await db.round.findFirstOrThrow({
      where: { tournamentId: target.tournament.id, roundNumber: 2 },
      include: { pairings: true },
    });
    expect(r2.pairings.some((p) => p.whitePlayerId === copy.id || p.blackPlayerId === copy.id)).toBe(false);
    expect(
      await db.pairing.count({ where: { round: { tournamentId: target.tournament.id, roundNumber: 1 }, whitePlayerId: copy.id, result: "ZERO_POINT_BYE" } }),
    ).toBe(1);
    expect((await db.player.findUniqueOrThrow({ where: { id: mover.id } })).active).toBe(false);
  });

  test("target's next round generated between the move's checks and its transaction: both succeed; the bye lands in the completed round", async () => {
    const event = await createEvent();
    const source = await startedSwiss(event.id);
    const target = await startedSwiss(event.id);
    const mover = source.players[3];

    let genRes: Res | null = null;
    backupHooks.PLAYER_MOVE = async () => {
      genRes = await generate(target.tournament.id);
    };
    const m = await move(source.tournament.id, {
      destinationTournamentId: target.tournament.id,
      playerIds: [mover.id],
      acknowledge: ["MOVE_SOURCE_STARTED"],
      missedRounds: [{ roundNumber: 1, result: "HALF_POINT_BYE" }],
    });

    expect((genRes as Res | null)?.status).toBeLessThan(300);
    expect(m.status).toBe(200);
    const copyId = (m.body as { moves: { targetPlayerId: string }[] }).moves[0].targetPlayerId;
    const r1 = await db.round.findFirstOrThrow({ where: { tournamentId: target.tournament.id, roundNumber: 1 } });
    expect(r1.status).toBe("COMPLETED");
    expect(await db.pairing.count({ where: { roundId: r1.id, whitePlayerId: copyId, result: "HALF_POINT_BYE" } })).toBe(1);
    const r2 = await db.round.findFirstOrThrow({
      where: { tournamentId: target.tournament.id, roundNumber: 2 },
      include: { pairings: true },
    });
    expect(r2.pairings.some((p) => p.whitePlayerId === copyId || p.blackPlayerId === copyId)).toBe(false);
  });

  /** B started; P4 of B moved to A (not started): B keeps P4 withdrawn, A holds the copy. */
  async function movedOutOfStarted() {
    const event = await createEvent();
    const started = await startedSwiss(event.id);
    const unstarted = await unstartedSwiss(event.id);
    // The audit log (the recorded move link) is mocked here: the move back
    // finds the row by its FIDE id, which the copy carries.
    const original = await db.player.update({
      where: { id: started.players[3].id },
      data: { fideId: `${Date.now()}${tournamentIds.length}` },
    });
    const out = await move(started.tournament.id, {
      destinationTournamentId: unstarted.tournament.id,
      playerIds: [original.id],
      acknowledge: ["MOVE_SOURCE_STARTED"],
    });
    expect(out.status).toBe(200);
    const copyId = (out.body as { moves: { targetPlayerId: string }[] }).moves[0].targetPlayerId;
    return { started, unstarted, original, copyId };
  }

  test("moving back by re-point into the started tournament: the withdrawn row comes back with its game, the copy is deleted", async () => {
    const { started, unstarted, original, copyId } = await movedOutOfStarted();
    const back = await move(unstarted.tournament.id, {
      destinationTournamentId: started.tournament.id,
      playerIds: [copyId],
      acknowledge: ["MOVE_DEST_STARTED"],
      missedRounds: [{ roundNumber: 1, result: "ZERO_POINT_BYE" }],
    });
    expect(back.status).toBe(200);
    expect(back.body).toMatchObject({ moves: [{ sourcePlayerId: copyId, targetPlayerId: original.id, mode: "reactivated" }] });
    expect(await db.player.findUnique({ where: { id: copyId } })).toBeNull();
    expect(await db.player.findUniqueOrThrow({ where: { id: original.id } })).toMatchObject({ active: true, withdrawnAt: null });
    expect(await db.player.count({ where: { tournamentId: started.tournament.id, name: original.name } })).toBe(1);
    // Round 1 keeps its game, no bye next to it.
    const rows = await db.pairing.findMany({
      where: { roundId: started.round.id, OR: [{ whitePlayerId: original.id }, { blackPlayerId: original.id }] },
    });
    expect(rows.map((p) => [p.blackPlayerId === null, p.result])).toEqual([[false, "WHITE_WIN"]]);
  });

  // Global lock order (src/lib/rounds/lock.ts, merge of master d46d8c75):
  // the move takes every player of both tournaments after their rounds, and
  // round-1 generation holds every player of its tournament from its rating
  // snapshot on. They meet at the Player rows and, last, at the source's
  // Tournament row; whichever comes second refuses, never a round that pairs
  // a row of another tournament, never a 5xx (the open item "Generation and
  // moves" of docs/plans/arbiter-flexibility.md).
  test("moving back while round 1 of the unstarted source is generated, the move first: the generation waits for the move and refuses (its field changed), one row of the person", async () => {
    const { started, unstarted, original, copyId } = await movedOutOfStarted();

    resetGate(["moveLocked"], 30_000);
    const m = move(unstarted.tournament.id, {
      destinationTournamentId: started.tournament.id,
      playerIds: [copyId],
      acknowledge: ["MOVE_DEST_STARTED"],
    });
    await gate.firstArrival; // the move holds the rounds and the players of both tournaments
    const g = generateFirst(unstarted.tournament.id);
    await someoneWaitsForALock(); // the generation's rating snapshot waits on the move's player locks
    releaseGate();
    const [mr, gr] = await Promise.all([m, g]);

    expect(mr.status).toBe(200);
    expect(gr).toMatchObject({ status: 409, body: { code: "PARTICIPANTS_CHANGED_DURING_GENERATION" } });
    expect(await db.round.count({ where: { tournamentId: unstarted.tournament.id } })).toBe(0);
    expect(await db.player.findUnique({ where: { id: copyId } })).toBeNull();
    expect(await db.player.findUniqueOrThrow({ where: { id: original.id } })).toMatchObject({ active: true });
  });

  test("moving back while round 1 of the unstarted source is generated, the generation first: the move refuses under the Tournament rows (MOVE_SOURCE_STARTED), the game is kept", async () => {
    const { started, unstarted, original, copyId } = await movedOutOfStarted();

    resetGate(["genRound"], 30_000);
    const g = generateFirst(unstarted.tournament.id);
    await gate.firstArrival; // the generation holds every player of the source (rating snapshot)
    const m = move(unstarted.tournament.id, {
      destinationTournamentId: started.tournament.id,
      playerIds: [copyId],
      acknowledge: ["MOVE_DEST_STARTED"],
    });
    await someoneWaitsForALock(); // the move waits on the generation's player locks
    releaseGate();
    const [gr, mr] = await Promise.all([g, m]);

    expect(gr.status).toBe(201);
    expect(mr.status).toBe(409);
    expect(mr.body).toMatchObject({ block: { code: "MOVE_SOURCE_STARTED" } });
    // Rolled back: the copy keeps its round-1 game, the original stays withdrawn.
    const r1 = await db.round.findFirstOrThrow({
      where: { tournamentId: unstarted.tournament.id, roundNumber: 1 },
      include: { pairings: true },
    });
    expect(r1.pairings.some((p) => p.whitePlayerId === copyId || p.blackPlayerId === copyId)).toBe(true);
    expect(await db.player.findUniqueOrThrow({ where: { id: copyId } })).toMatchObject({ tournamentId: unstarted.tournament.id });
    expect((await db.player.findUniqueOrThrow({ where: { id: original.id } })).active).toBe(false);
  });

  test("a re-point out of the unstarted source into the started target while the source's round 1 is generated, the move first: the generation refuses, no round pairs a row of the other tournament", async () => {
    const event = await createEvent();
    const started = await startedSwiss(event.id);
    const unstarted = await unstartedSwiss(event.id);
    const mover = unstarted.players[0];

    resetGate(["moveLocked"], 30_000);
    const m = move(unstarted.tournament.id, {
      destinationTournamentId: started.tournament.id,
      playerIds: [mover.id],
      acknowledge: ["MOVE_DEST_STARTED"],
    });
    await gate.firstArrival;
    const g = generateFirst(unstarted.tournament.id);
    await someoneWaitsForALock();
    releaseGate();
    const [mr, gr] = await Promise.all([m, g]);

    expect(mr.status).toBe(200);
    expect(gr).toMatchObject({ status: 409, body: { code: "PARTICIPANTS_CHANGED_DURING_GENERATION" } });
    expect(await db.player.findUniqueOrThrow({ where: { id: mover.id } })).toMatchObject({ tournamentId: started.tournament.id });
    expect(await db.pairing.count({ where: { round: { tournamentId: unstarted.tournament.id } } })).toBe(0);
  });
});
