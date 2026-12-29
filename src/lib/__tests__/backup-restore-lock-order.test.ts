/**
 * restoreTournamentFromBackup — global round lock order (src/lib/rounds/lock.ts).
 *
 * The restore deletes every round of the tournament (`round.deleteMany`, scan
 * order) and rewrites the Tournament row. Every other multi-round locker
 * takes the rounds ascending (`lockTournamentRounds`), and a result writer
 * holds its round before it touches the Tournament row, so the restore takes
 * `lockTournamentRounds` as its very first statement — before the
 * `beforeDelete` hook (the uploaded-file restore's audit insert) and before
 * any child row is deleted.
 *
 * Then every player and every Stage and Team row FOR UPDATE (all deleted;
 * without a started round players first — the order of a round-1
 * generation —, otherwise stages and teams first — the order of a round-2+
 * generation), the Tournament row and — a new statement — the round set. A
 * round generated while the restore waited is not among the locked ones:
 * the restore runs its transaction again (at most 3 times) before the hook
 * and before any delete, so the hook's audit entry is written once and no
 * round of the old state survives.
 */
import { describe, test, expect, vi, beforeEach } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import type { BackupPayload } from "@/lib/validations/backup";

vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/lib/backup", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/backup")>()),
  // Runs after the restore committed, in its own transaction.
  healStagesAfterRestore: vi.fn(async () => undefined),
}));

import { restoreTournamentFromBackup } from "@/lib/backup-restore";

const calls: string[] = [];
let transactions = 0;
let lockCount = 0;
let setCount = 0;
let started = false;
let roundLocks: (n: number) => string[] = () => [];
let roundSets: (n: number) => string[] = () => [];

const LOCK_ROUNDS = '$queryRaw SELECT "id" FROM "Round" WHERE "tournamentId" = ? ORDER BY "roundNumber" FOR UPDATE ["t1"]';
const STARTED = `$queryRaw SELECT "id" FROM "Round" WHERE "tournamentId" = ? AND "status" <> 'PENDING' LIMIT 1 ["t1"]`;
const LOCK_PLAYERS = '$queryRaw SELECT "id" FROM "Player" WHERE "tournamentId" = ? FOR UPDATE ["t1"]';
const LOCK_STAGES = '$queryRaw SELECT "id" FROM "Stage" WHERE "tournamentId" = ? FOR UPDATE ["t1"]';
const LOCK_TEAMS = '$queryRaw SELECT "id" FROM "Team" WHERE "tournamentId" = ? FOR UPDATE ["t1"]';
const LOCK_TOURNAMENT = '$queryRaw SELECT "type" FROM "Tournament" WHERE "id" = ? FOR NO KEY UPDATE ["t1"]';
const ROUND_SET = '$queryRaw SELECT "id" FROM "Round" WHERE "tournamentId" = ? ["t1"]';

/** A transaction client that records every model call and raw query in order. */
const tx = new Proxy(
  {
    $queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const entry = `$queryRaw ${strings.join("?").replace(/\s+/g, " ").trim()} ${JSON.stringify(values)}`;
      calls.push(entry);
      if (entry === LOCK_ROUNDS) return roundLocks(++lockCount).map((id) => ({ id }));
      if (entry === ROUND_SET) return roundSets(++setCount).map((id) => ({ id }));
      if (entry === STARTED) return started ? [{ id: "r1" }] : [];
      return [];
    },
    // Online play: the restored games, read back to rebuild their mirror.
    onlineGame: {
      createMany: async () => {
        calls.push("onlineGame.createMany");
        return { count: 1 };
      },
      findMany: async (args: { where: unknown }) => {
        calls.push(`onlineGame.findMany ${JSON.stringify(args.where)}`);
        return [];
      },
    },
  } as Record<string, unknown>,
  {
    get(target, model) {
      if (typeof model !== "string") return undefined;
      if (model in target) return target[model];
      return new Proxy(
        {},
        {
          get(_d, method) {
            return async (args?: { where?: unknown }) => {
              calls.push(`${model}.${String(method)}${args?.where ? ` ${JSON.stringify(args.where)}` : ""}`);
              return { id: `${model}-1` };
            };
          },
        },
      );
    },
  },
);

const client = {
  $transaction: async (fn: (t: unknown) => Promise<unknown>) => {
    transactions += 1;
    calls.push("BEGIN");
    return fn(tx);
  },
} as unknown as PrismaClient;

const payload = {
  tournament: { name: "Restored", type: "SWISS", status: "SETUP", rounds: 5 },
  players: [],
  rounds: [],
} as unknown as BackupPayload;

beforeEach(() => {
  calls.length = 0;
  transactions = 0;
  lockCount = 0;
  setCount = 0;
  started = false;
  roundLocks = () => [];
  roundSets = () => [];
});

const hook = async () => {
  calls.push("beforeDelete");
};

describe("restoreTournamentFromBackup — tournament-wide lock order", () => {
  test("no started round: rounds → players → stages → teams → Tournament → round set → beforeDelete → deletes", async () => {
    await restoreTournamentFromBackup(client, "t1", payload, { beforeDelete: hook });

    expect(calls.slice(0, 11)).toEqual([
      "BEGIN",
      LOCK_ROUNDS,
      STARTED,
      LOCK_PLAYERS,
      LOCK_STAGES,
      LOCK_TEAMS,
      LOCK_TOURNAMENT,
      ROUND_SET,
      "beforeDelete",
      'round.deleteMany {"tournamentId":"t1"}',
      'stage.deleteMany {"tournamentId":"t1"}',
    ]);
    expect(calls.indexOf('tournament.update {"id":"t1"}')).toBeGreaterThan(10);
  });

  test("a started round: stages and teams before the players (a round-2+ generation's order)", async () => {
    started = true;
    roundLocks = () => ["r1"];
    roundSets = () => ["r1"];
    await restoreTournamentFromBackup(client, "t1", payload);

    expect(calls.slice(0, 9)).toEqual([
      "BEGIN",
      LOCK_ROUNDS,
      STARTED,
      LOCK_STAGES,
      LOCK_TEAMS,
      LOCK_PLAYERS,
      LOCK_TOURNAMENT,
      ROUND_SET,
      'round.deleteMany {"tournamentId":"t1"}',
    ]);
  });

  test("a round generated while the restore waited → runs again; the hook (audit) and the deletes happen once", async () => {
    roundLocks = (n) => (n === 1 ? ["r1"] : ["r1", "r2"]);
    roundSets = () => ["r1", "r2"];
    await restoreTournamentFromBackup(client, "t1", payload, { beforeDelete: hook });

    expect(transactions).toBe(2);
    const second = calls.lastIndexOf("BEGIN");
    expect(calls.slice(0, second).some((c) => c === "beforeDelete" || c.includes("deleteMany"))).toBe(false);
    expect(calls.filter((c) => c === "beforeDelete")).toHaveLength(1);
    expect(calls.filter((c) => c.startsWith("round.deleteMany"))).toHaveLength(1);
  });

  test("capped: a new round on every attempt → 3 transactions, the last one restores", async () => {
    roundLocks = (n) => Array.from({ length: n }, (_, i) => `r${i + 1}`);
    roundSets = (n) => Array.from({ length: n + 1 }, (_, i) => `r${i + 1}`);
    await restoreTournamentFromBackup(client, "t1", payload, { beforeDelete: hook });

    expect(transactions).toBe(3);
    expect(calls.filter((c) => c === "beforeDelete")).toHaveLength(1);
  });
});

describe("restoreTournamentFromBackup — online games (docs/plans/online-play.md)", () => {
  test("the games are written after their pairings, then their mirror is rebuilt in the same transaction", async () => {
    const withGame = {
      tournament: { name: "Restored", type: "SWISS", status: "IN_PROGRESS", rounds: 5 },
      players: [{ startingRank: 1, name: "A" }, { startingRank: 2, name: "B" }],
      rounds: [
        {
          roundNumber: 1,
          status: "PAIRED",
          pairings: [{ boardNumber: 1, whitePlayerRank: 1, blackPlayerRank: 2, result: "NOT_PLAYED", onlineGame: { status: "ACTIVE", startFen: "s", currentFen: "s", whiteMs: 1, blackMs: 1, incrementMs: 0 } }],
        },
      ],
    } as unknown as BackupPayload;
    await restoreTournamentFromBackup(client, "t1", withGame);
    const pairings = calls.indexOf("pairing.createMany");
    const games = calls.indexOf("onlineGame.createMany");
    const mirror = calls.indexOf('onlineGame.findMany {"tournamentId":"t1"}');
    expect(pairings).toBeGreaterThan(calls.indexOf('tournament.update {"id":"t1"}'));
    expect(games).toBeGreaterThan(pairings);
    expect(mirror).toBeGreaterThan(games);
    expect(transactions).toBe(1);
  });

  test("a backup without online games reads no game back", async () => {
    await restoreTournamentFromBackup(client, "t1", payload);
    expect(calls.some((c) => c.startsWith("onlineGame."))).toBe(false);
  });
});
