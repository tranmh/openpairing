/**
 * POST /api/tournaments/[id]/players/move — global round lock order
 * (src/lib/rounds/lock.ts).
 *
 * The move deletes the moved players' ExcludedRound rows (rows under the
 * source's rounds) and may then update the source Tournament row (its
 * round-robin host moves out). A type conversion of the source locks its
 * rounds, updates the Tournament row and deletes the PENDING rounds (with
 * their ExcludedRound rows): without the rounds locked first, the two waited
 * on each other in a cycle. The move takes `lockTournamentRounds` of both
 * tournaments (in id order, so two moves in opposite directions never wait in
 * a cycle) as its first statements, and decides the phase again under them
 * (docs/plans/arbiter-flexibility.md, Phase 4).
 */
import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 })),
  },
}));
vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentAccess: vi.fn(async () => ({ permission: "OWNER", session: { user: { id: "u1" } } })),
}));
vi.mock("next-intl/server", () => ({ getTranslations: vi.fn(async () => (key: string) => key) }));
vi.mock("@/lib/backup", () => ({ createAutoBackup: vi.fn(async () => null) }));

const calls: string[] = [];
let startedUnderLock = 0;
/** The source's players as `lockTournamentPlayers` returns them. */
let lockedSourcePlayers: { id: string }[] = [{ id: "p1" }];
/** Started rounds per tournament once the Tournament rows are locked (R2). */
let startedAfterTournamentLock: Record<string, number> = {};
const TOURNAMENT_LOCK =
  '$queryRaw SELECT "id" FROM "Tournament" WHERE "id" = ANY(?) ORDER BY "id" FOR NO KEY UPDATE [["dst-t","src-t"]]';
const op = (name: string, answer?: (arg?: { where?: unknown }) => unknown) =>
  vi.fn(async (arg?: { where?: unknown }) => {
    calls.push(`${name}${arg?.where ? ` ${JSON.stringify(arg.where)}` : ""}`);
    return answer?.(arg);
  });

vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn(async (args: { type: string }) => {
    calls.push(`logAudit ${args.type}`);
  }),
  userActor: vi.fn(() => ({ kind: "USER", id: "u1" })),
}));

const tx = {
  $queryRaw: vi.fn(async (strings: TemplateStringsArray, ...values: unknown[]) => {
    calls.push(`$queryRaw ${strings.join("?").replace(/\s+/g, " ").trim()} ${JSON.stringify(values)}`);
    return strings.join("?").includes('FROM "Player"') ? lockedSourcePlayers : [];
  }),
  round: {
    count: op("round.count", (arg) =>
      calls.includes(TOURNAMENT_LOCK)
        ? (startedAfterTournamentLock[(arg?.where as { tournamentId: string }).tournamentId] ?? 0)
        : startedUnderLock,
    ),
  },
  player: {
    update: op("player.update"),
    aggregate: op("player.aggregate", () => ({ _max: { startingRank: 3 } })),
    findMany: op("player.findMany", () => [{ id: "p1", startingRank: 0 }]),
  },
  teamMember: { deleteMany: op("teamMember.deleteMany") },
  forbiddenPair: { deleteMany: op("forbiddenPair.deleteMany") },
  excludedRound: { deleteMany: op("excludedRound.deleteMany") },
  checkIn: { deleteMany: op("checkIn.deleteMany") },
  stageSlot: { deleteMany: op("stageSlot.deleteMany") },
  registration: { updateMany: op("registration.updateMany") },
  tournament: {
    update: op("tournament.update"),
    // The target's status under its Tournament row (FINDING-21).
    findUnique: op("tournament.findUnique", () => ({ status: "IN_PROGRESS" })),
  },
};

vi.mock("@/lib/db", () => ({
  db: {
    tournament: {
      findUnique: vi.fn(async (args: { where: { id: string } }) =>
        args.where.id === "src-t"
          ? { id: "src-t", eventId: "e1", rrHostPlayerId: "p1" }
          : { id: "dst-t", eventId: "e1" },
      ),
    },
    round: { count: vi.fn(async () => 0) },
    player: { findMany: vi.fn(async () => [{ id: "p1", startingRank: 1 }]) },
    $transaction: vi.fn(async (fn: (t: unknown) => unknown) => fn(tx)),
  },
}));

import { POST } from "../move/route";

const move = async () =>
  (await POST({ json: () => Promise.resolve({ destinationTournamentId: "dst-t", playerIds: ["p1"] }) } as Request, {
    params: Promise.resolve({ id: "src-t" }),
  })) as unknown as { status: number; body: unknown };

beforeEach(() => {
  calls.length = 0;
  lockedSourcePlayers = [{ id: "p1" }];
  startedUnderLock = 0;
  startedAfterTournamentLock = {};
});

const LOCK = '$queryRaw SELECT "id" FROM "Round" WHERE "tournamentId" = ? ORDER BY "roundNumber" FOR UPDATE';

describe("POST /players/move — the rounds of both tournaments locked first", () => {
  test("lockTournamentRounds of both (id order) are the first statements, before the ExcludedRound rows and the Tournament row", async () => {
    const res = await move();

    expect(res.status).toBe(200);
    expect(calls.slice(0, 2)).toEqual([`${LOCK} ["dst-t"]`, `${LOCK} ["src-t"]`]);
    expect(calls.indexOf('excludedRound.deleteMany {"playerId":{"in":["p1"]}}')).toBeGreaterThan(0);
    expect(calls.indexOf('tournament.update {"id":"src-t"}')).toBeGreaterThan(
      calls.indexOf('excludedRound.deleteMany {"playerId":{"in":["p1"]}}'),
    );
  });

  test("a round started while the move waited for the lock → 409 MOVE_SOURCE_STARTED (not yet accepted), nothing written", async () => {
    startedUnderLock = 1;
    const res = await move();

    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ error: "reason.MOVE_SOURCE_STARTED", block: { code: "MOVE_SOURCE_STARTED" } });
    expect(calls).toEqual([
      `${LOCK} ["dst-t"]`,
      `${LOCK} ["src-t"]`,
      'round.count {"tournamentId":"src-t","status":{"not":"PENDING"}}',
      'round.count {"tournamentId":"dst-t","status":{"not":"PENDING"}}',
    ]);
  });
});

// R2: generating a brand-new round 1 creates no round row the move's round
// locks could meet. The move takes the Tournament rows last (source and
// destination, ascending id — generation's Tournament step locks the same
// row), after its player writes, and repeats both "not started" guards
// there: a generation that held the row has committed by then and its round
// is visible.
describe("POST /players/move — Tournament rows last, both guards repeated there", () => {
  test("after the player writes: lock both Tournament rows (ascending id), re-check source and destination, then the host update and the audit", async () => {
    const res = await move();

    expect(res.status).toBe(200);
    const lock = calls.indexOf(TOURNAMENT_LOCK);
    expect(lock).toBeGreaterThan(calls.indexOf('registration.updateMany {"playerId":{"in":["p1"]}}'));
    expect(lock).toBeGreaterThan(calls.findIndex((c) => c.startsWith("player.update")));
    expect(calls.slice(lock + 1, lock + 3)).toEqual([
      'round.count {"tournamentId":"src-t","status":{"not":"PENDING"}}',
      'round.count {"tournamentId":"dst-t","status":{"not":"PENDING"}}',
    ]);
    expect(calls.indexOf('tournament.update {"id":"src-t"}')).toBeGreaterThan(lock + 2);
    expect(calls.indexOf("logAudit PLAYER_MOVED")).toBeGreaterThan(lock + 2);
    // The destination's starting ranks are read only under its row (F-A1).
    expect(calls.findIndex((c) => c.startsWith("player.aggregate"))).toBeGreaterThan(lock);
  });

  test("the source's round 1 committed while the move waited for the Tournament row → 409 MOVE_SOURCE_STARTED, no audit", async () => {
    startedAfterTournamentLock = { "src-t": 1 };
    const res = await move();

    // The phase changed under the Tournament rows: the explained block of
    // the new phase (docs/plans/arbiter-flexibility.md, Phase 4), rolled back.
    expect(res).toMatchObject({ status: 409, body: { error: "reason.MOVE_SOURCE_STARTED", block: { code: "MOVE_SOURCE_STARTED" } } });
    expect(calls.some((c) => c.startsWith("logAudit"))).toBe(false);
    expect(calls.some((c) => c.startsWith("tournament.update"))).toBe(false);
  });

  test("the destination's round 1 committed meanwhile → 409 MOVE_DEST_STARTED, no audit", async () => {
    startedAfterTournamentLock = { "dst-t": 1 };
    const res = await move();

    expect(res).toMatchObject({ status: 409, body: { error: "reason.MOVE_DEST_STARTED", block: { code: "MOVE_DEST_STARTED" } } });
    expect(calls.some((c) => c.startsWith("logAudit"))).toBe(false);
  });
});

// L2 sweep: the move updates the moved players one by one (and, moving back,
// the target's reactivated rows). Without a one-statement lock first it could
// hold one while waiting for another that a round-1 rating snapshot or a
// player deletion's FOR UPDATE holds. Both tournaments, in id order.
describe("POST /players/move — the players of both tournaments locked in one statement each before the per-player writes", () => {
  const LOCK_PLAYERS = (t: string) => `$queryRaw SELECT "id" FROM "Player" WHERE "tournamentId" = ? FOR NO KEY UPDATE ["${t}"]`;

  test("rounds (both, id order) → phase re-check → every player of both (id order) → player updates", async () => {
    const res = await move();

    expect(res.status).toBe(200);
    expect(calls.slice(0, 6)).toEqual([
      `${LOCK} ["dst-t"]`,
      `${LOCK} ["src-t"]`,
      'round.count {"tournamentId":"src-t","status":{"not":"PENDING"}}',
      'round.count {"tournamentId":"dst-t","status":{"not":"PENDING"}}',
      LOCK_PLAYERS("dst-t"),
      LOCK_PLAYERS("src-t"),
    ]);
    expect(calls.findIndex((c) => c.startsWith("player.update"))).toBeGreaterThan(5);
  });

  test("a moved player deleted since the pre-read → 404 movePlayerNotInSource, nothing written (not a P2025 500)", async () => {
    lockedSourcePlayers = [];
    const res = await move();

    expect(res).toEqual({ status: 404, body: { error: "movePlayerNotInSource" } });
    expect(calls.some((c) => c.startsWith("player.update"))).toBe(false);
  });
});
