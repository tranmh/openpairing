/**
 * POST /api/tournaments/[id]/reset — global lock order (src/lib/rounds/lock.ts,
 * src/lib/rounds/tournament-wide.ts).
 *
 * The reset deletes every round of the tournament and then updates the
 * Tournament row. `round.deleteMany` locks the rounds in scan order, while
 * every other multi-round locker takes them in ascending roundNumber
 * (`lockTournamentRounds`), so that is the first statement. Then every
 * player (one statement) and the Tournament row, and — a new statement —
 * the round set: a round generated while the reset waited (the generation
 * held the Tournament row) is not among the locked ones, and the reset runs
 * its transaction again (at most 3 times) so it deletes that round with it
 * locked instead of leaving an orphan round in a SETUP tournament. The Stage
 * rows come after the Tournament row; a pipeline, whose reset deletes playoff
 * stages and rewrites stage indexes (key columns), locks its Stage and Team
 * rows before the Tournament row, as a restore does (a generation holds its
 * stage's key share before its Tournament step).
 *
 * It also pins what the reset puts back (docs/plans/arbiter-flexibility.md):
 * `koTotalRounds` (a KO bracket size fixed at round 1) is cleared, every stage
 * returns to PENDING, and the audit entry records the real previous status. A
 * multi-stage pipeline is back to how a fresh one looks before round 1: no
 * playoff mini-stage, dense indexes, and no roster on a stage after the first
 * (a later stage's roster comes from the previous stage's cut —
 * `seedRosterFromField: index === 0` in the copy and stage routes).
 */
import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 })),
  },
}));
vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentAccess: vi.fn(async () => ({ permission: "OWNER", session: { user: { id: "u1" } } })),
  requireOwnerPermission: vi.fn(async () => null),
}));
vi.mock("next-intl/server", () => ({ getTranslations: vi.fn(async () => (key: string) => key) }));
vi.mock("@/lib/backup", () => ({ createAutoBackup: vi.fn(async () => "backup-1") }));

const calls: string[] = [];
let transactions = 0;
/** Round ids answered by the n-th round lock / round-set read (1-based). */
let roundLocks: (n: number) => string[] = () => ["r1"];
let roundSets: (n: number) => string[] = () => ["r1"];
let lockCount = 0;
let setCount = 0;

const op = (name: string, answer?: unknown) =>
  vi.fn(async (arg?: unknown) => {
    calls.push(arg === undefined ? name : `${name} ${JSON.stringify(arg)}`);
    return answer;
  });

const auditEntries: Array<Record<string, unknown>> = [];
vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn(async (args: { type: string }) => {
    calls.push(`logAudit ${args.type}`);
    auditEntries.push(args);
  }),
  userActor: vi.fn(() => ({ kind: "USER", id: "u1" })),
}));

const LOCK_ROUNDS = '$queryRaw SELECT "id" FROM "Round" WHERE "tournamentId" = ? ORDER BY "roundNumber" FOR UPDATE ["t1"]';
const LOCK_PLAYERS = '$queryRaw SELECT "id" FROM "Player" WHERE "tournamentId" = ? FOR NO KEY UPDATE ["t1"]';
const LOCK_TOURNAMENT = '$queryRaw SELECT "type" FROM "Tournament" WHERE "id" = ? FOR NO KEY UPDATE ["t1"]';
const ROUND_SET = '$queryRaw SELECT "id" FROM "Round" WHERE "tournamentId" = ? ["t1"]';
const STARTED_ROUND = `$queryRaw SELECT "id" FROM "Round" WHERE "tournamentId" = ? AND "status" <> 'PENDING' LIMIT 1 ["t1"]`;
const LOCK_STAGES = '$queryRaw SELECT "id" FROM "Stage" WHERE "tournamentId" = ? FOR UPDATE ["t1"]';
const LOCK_TEAMS = '$queryRaw SELECT "id" FROM "Team" WHERE "tournamentId" = ? FOR UPDATE ["t1"]';

/** The tournament has a started round (the pipeline's Stage/Team step order). */
let started = false;

const tx = {
  $queryRaw: vi.fn(async (strings: TemplateStringsArray, ...values: unknown[]) => {
    const entry = `$queryRaw ${strings.join("?").replace(/\s+/g, " ").trim()} ${JSON.stringify(values)}`;
    calls.push(entry);
    if (entry === LOCK_ROUNDS) return roundLocks(++lockCount).map((id) => ({ id }));
    if (entry === ROUND_SET) return roundSets(++setCount).map((id) => ({ id }));
    if (entry === LOCK_TOURNAMENT) return [{ type: "SWISS" }];
    if (entry === STARTED_ROUND) return started ? [{ id: "r1" }] : [];
    return [];
  }),
  round: { deleteMany: op("round.deleteMany", { count: 2 }) },
  forbiddenPair: { deleteMany: op("forbiddenPair.deleteMany", { count: 0 }) },
  registration: { deleteMany: op("registration.deleteMany", { count: 0 }) },
  checkIn: { deleteMany: op("checkIn.deleteMany", { count: 0 }) },
  magicLinkToken: { deleteMany: op("magicLinkToken.deleteMany", { count: 0 }) },
  tournament: { update: op("tournament.update", {}) },
  stage: {
    updateMany: op("stage.updateMany", { count: 1 }),
    deleteMany: op("stage.deleteMany", { count: 0 }),
    update: op("stage.update", {}),
    findMany: vi.fn(async (arg?: unknown) => {
      calls.push(`stage.findMany ${JSON.stringify(arg)}`);
      return currentStages;
    }),
  },
  stageSlot: { deleteMany: op("stageSlot.deleteMany", { count: 0 }) },
};

// The stages left after the playoff mini-stages were deleted (index ASC).
let currentStages: Array<{ id: string; index: number }> = [];
/** Stage rows of the tournament before the transaction (> 1 = a pipeline). */
let stageCount = 1;

let currentStatus = "IN_PROGRESS";

vi.mock("@/lib/db", () => ({
  db: {
    tournament: {
      findUnique: vi.fn(async () => ({ publicSlug: "club", status: currentStatus })),
    },
    round: { count: vi.fn(async () => 2) },
    registration: { count: vi.fn(async () => 0) },
    checkIn: { count: vi.fn(async () => 0) },
    stage: { count: vi.fn(async () => stageCount) },
    $transaction: vi.fn(async (fn: (t: unknown) => unknown) => {
      transactions += 1;
      calls.push("BEGIN");
      return fn(tx);
    }),
  },
}));

import { POST } from "../route";
import { createAutoBackup } from "@/lib/backup";

const reset = async () =>
  (await POST({ json: () => Promise.resolve({ confirmSlug: "club" }) } as Request, {
    params: Promise.resolve({ id: "t1" }),
  })) as unknown as { status: number; body: unknown };

// Leaving COMPLETED clears the completion clock (Tournament.completedAt).
const TOURNAMENT_UPDATE = 'tournament.update {"where":{"id":"t1"},"data":{"status":"SETUP","completedAt":null,"koTotalRounds":null}}';

beforeEach(() => {
  calls.length = 0;
  auditEntries.length = 0;
  transactions = 0;
  lockCount = 0;
  setCount = 0;
  roundLocks = () => ["r1"];
  roundSets = () => ["r1"];
  started = false;
  stageCount = 1;
  currentStatus = "IN_PROGRESS";
  currentStages = [];
  vi.mocked(createAutoBackup).mockClear();
});

describe("POST /reset — tournament-wide lock order", () => {
  test("rounds → players (one statement) → Tournament row → round set → audit → deletes → status → stages", async () => {
    const res = await reset();

    expect(res.status).toBe(200);
    const update = calls.indexOf(TOURNAMENT_UPDATE);
    expect(calls.slice(0, update + 1)).toEqual([
      "BEGIN",
      LOCK_ROUNDS,
      LOCK_PLAYERS,
      LOCK_TOURNAMENT,
      ROUND_SET,
      "logAudit TOURNAMENT_RESET",
      'round.deleteMany {"where":{"tournamentId":"t1"}}',
      'forbiddenPair.deleteMany {"where":{"tournamentId":"t1"}}',
      'registration.deleteMany {"where":{"tournamentId":"t1"}}',
      'checkIn.deleteMany {"where":{"tournamentId":"t1"}}',
      'magicLinkToken.deleteMany {"where":{"tournamentId":"t1"}}',
      TOURNAMENT_UPDATE,
    ]);
    // The Stage rows (and their slots) after the Tournament row, last.
    const after = calls.slice(update + 1);
    expect(after.length).toBeGreaterThan(0);
    expect(after.every((c) => c.startsWith("stage"))).toBe(true);
    expect(calls.at(-1)).toBe('stage.updateMany {"where":{"tournamentId":"t1"},"data":{"status":"PENDING"}}');
    // A single stage takes no Stage / Team lock.
    expect(calls).not.toContain(LOCK_STAGES);
  });

  test.each([
    [false, [LOCK_ROUNDS, STARTED_ROUND, LOCK_PLAYERS, LOCK_STAGES, LOCK_TEAMS, LOCK_TOURNAMENT, ROUND_SET]],
    [true, [LOCK_ROUNDS, STARTED_ROUND, LOCK_STAGES, LOCK_TEAMS, LOCK_PLAYERS, LOCK_TOURNAMENT, ROUND_SET]],
  ])(
    "a pipeline locks its Stage and Team rows before the Tournament row (started: %s, the generation's order)",
    async (hasStarted, locks) => {
      stageCount = 3;
      started = hasStarted;
      const res = await reset();

      expect(res.status).toBe(200);
      expect(calls.slice(1, 1 + locks.length)).toEqual(locks);
    },
  );

  test("a round generated while the reset waited → the transaction runs again with it locked; nothing written by the first attempt, one audit, one backup", async () => {
    roundLocks = (n) => (n === 1 ? ["r1"] : ["r1", "r2"]);
    roundSets = () => ["r1", "r2"];
    const res = await reset();

    expect(res.status).toBe(200);
    expect(transactions).toBe(2);
    const second = calls.lastIndexOf("BEGIN");
    expect(calls.slice(0, second)).toEqual(["BEGIN", LOCK_ROUNDS, LOCK_PLAYERS, LOCK_TOURNAMENT, ROUND_SET]);
    expect(calls.filter((c) => c === "logAudit TOURNAMENT_RESET")).toHaveLength(1);
    expect(calls.filter((c) => c.startsWith("round.deleteMany"))).toHaveLength(1);
    expect(vi.mocked(createAutoBackup)).toHaveBeenCalledTimes(1);
  });

  test("capped: a new round on every attempt → 3 transactions, the last one resets", async () => {
    roundLocks = (n) => Array.from({ length: n }, (_, i) => `r${i + 1}`);
    roundSets = (n) => Array.from({ length: n + 1 }, (_, i) => `r${i + 1}`);
    const res = await reset();

    expect(res.status).toBe(200);
    expect(transactions).toBe(3);
    expect(calls.filter((c) => c.startsWith("round.deleteMany"))).toHaveLength(1);
    expect(calls.slice(0, calls.lastIndexOf("BEGIN")).some((c) => c.startsWith("round.deleteMany"))).toBe(false);
  });
});

describe("POST /reset — state put back", () => {
  test("clears koTotalRounds (the KO bracket size fixed at round 1)", async () => {
    await reset();
    expect(calls).toContain(TOURNAMENT_UPDATE);
  });

  test("sets every stage back to PENDING", async () => {
    await reset();
    expect(calls).toContain('stage.updateMany {"where":{"tournamentId":"t1"},"data":{"status":"PENDING"}}');
  });

  test.each(["SETUP", "IN_PROGRESS", "COMPLETED"])(
    "the audit entry records the real previous status (%s)",
    async (status) => {
      currentStatus = status;
      await reset();
      const entry = auditEntries.find((e) => e.type === "TOURNAMENT_RESET");
      expect(entry).toMatchObject({
        before: { status },
        after: { status: "SETUP" },
      });
    },
  );
});

describe("POST /reset — a pipeline is back to how a fresh one looks before round 1", () => {
  test("playoff mini-stages are deleted (runtime artifacts of a cut tie)", async () => {
    await reset();
    expect(calls).toContain('stage.deleteMany {"where":{"tournamentId":"t1","isPlayoff":true}}');
  });

  test("later stages lose the roster their transition seeded; stage 0 keeps its own", async () => {
    currentStages = [
      { id: "s0", index: 0 },
      { id: "s1", index: 1 },
      { id: "s2", index: 2 },
    ];
    await reset();
    expect(calls).toContain('stageSlot.deleteMany {"where":{"stageId":{"in":["s1","s2"]}}}');
    expect(calls.some((c) => c.startsWith("stageSlot.deleteMany") && c.includes('"s0"'))).toBe(false);
  });

  test("the indexes a deleted playoff left are closed again, two-phase", async () => {
    // A playoff was inserted at index 1 and shifted the real next stage to 2.
    currentStages = [
      { id: "s0", index: 0 },
      { id: "s2", index: 2 },
    ];
    await reset();
    const park = calls.indexOf('stage.update {"where":{"id":"s2"},"data":{"index":-3}}');
    const final = calls.indexOf('stage.update {"where":{"id":"s2"},"data":{"index":1}}');
    expect(park).toBeGreaterThan(0);
    expect(final).toBeGreaterThan(park);
    expect(calls).toContain('stageSlot.deleteMany {"where":{"stageId":{"in":["s2"]}}}');
  });

  test("a single-stage tournament has no later stage: no slot is deleted", async () => {
    currentStages = [{ id: "s0", index: 0 }];
    await reset();
    expect(calls.some((c) => c.startsWith("stageSlot.deleteMany"))).toBe(false);
    expect(calls.some((c) => c.startsWith("stage.update "))).toBe(false);
  });
});
