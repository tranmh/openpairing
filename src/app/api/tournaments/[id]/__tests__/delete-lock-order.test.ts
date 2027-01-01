/// <reference types="vitest/globals" />
import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * DELETE /api/tournaments/[id] — global lock order (src/lib/rounds/lock.ts,
 * src/lib/rounds/tournament-wide.ts).
 *
 * `db.tournament.delete` took the Tournament row FOR UPDATE first and then
 * cascaded into the rounds, while a rounds DELETE (or a result entry that
 * completes a round) holds its round and then waits for the Tournament row:
 * a lock cycle, Postgres aborted one side (a 500). The delete is now a
 * tournament-wide operation: every round ascending, the players (FOR
 * UPDATE, one statement), the Stage and Team rows, then — without a NO KEY
 * UPDATE lock on the Tournament row — the round-set re-read (a round
 * generated meanwhile re-runs the transaction), the held rounds and the
 * tournament.
 */

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 })),
  },
}));
vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentAccess: vi.fn(async () => ({ permission: "OWNER", session: { user: { id: "u1" } } })),
  requireTournamentReadAccess: vi.fn(),
  requireConfigPermission: vi.fn(async () => null),
  requireOwnerPermission: vi.fn(async () => null),
  assertEventAttachable: vi.fn(async () => null),
}));
vi.mock("next-intl/server", () => ({ getTranslations: vi.fn(async () => (key: string) => key) }));
vi.mock("@/lib/images/service", () => ({ deleteAllTournamentImages: vi.fn(async () => undefined) }));
vi.mock("@/lib/backup", () => ({ createAutoBackup: vi.fn(async () => "b1") }));

const log: string[] = [];
let transactions = 0;
let lockCount = 0;
let setCount = 0;
let started = true;
let deletedCount = 1;
let roundLocks: (n: number) => string[] = () => ["r1"];
let roundSets: (n: number) => string[] = () => ["r1"];

const LOCK_ROUNDS = 'tx.$queryRaw SELECT "id" FROM "Round" WHERE "tournamentId" = ? ORDER BY "roundNumber" FOR UPDATE ["t1"]';
const STARTED = `tx.$queryRaw SELECT "id" FROM "Round" WHERE "tournamentId" = ? AND "status" <> 'PENDING' LIMIT 1 ["t1"]`;
const LOCK_PLAYERS = 'tx.$queryRaw SELECT "id" FROM "Player" WHERE "tournamentId" = ? FOR UPDATE ["t1"]';
const LOCK_STAGES = 'tx.$queryRaw SELECT "id" FROM "Stage" WHERE "tournamentId" = ? FOR UPDATE ["t1"]';
const LOCK_TEAMS = 'tx.$queryRaw SELECT "id" FROM "Team" WHERE "tournamentId" = ? FOR UPDATE ["t1"]';
const ROUND_SET = 'tx.$queryRaw SELECT "id" FROM "Round" WHERE "tournamentId" = ? ["t1"]';

function recorder(prefix: string) {
  return new Proxy(
    {},
    {
      get(_t, model) {
        if (model === "$queryRaw") {
          return async (strings: TemplateStringsArray, ...values: unknown[]) => {
            const entry = `${prefix}$queryRaw ${strings.join("?").replace(/\s+/g, " ").trim()} ${JSON.stringify(values)}`;
            log.push(entry);
            if (entry === LOCK_ROUNDS) return roundLocks(++lockCount).map((id) => ({ id }));
            if (entry === ROUND_SET) return roundSets(++setCount).map((id) => ({ id }));
            if (entry === STARTED) return started ? [{ id: "r1" }] : [];
            return [];
          };
        }
        return new Proxy(
          {},
          {
            get(_m, method) {
              return async (args: unknown) => {
                const entry = `${prefix}${String(model)}.${String(method)} ${JSON.stringify(args)}`;
                log.push(entry);
                if (entry.startsWith("db.tournamentFollowUp.findMany")) return [];
                if (entry.startsWith("db.tournament.findUnique")) return { publicSlug: "slug" };
                if (entry.startsWith("tx.tournament.deleteMany")) return { count: deletedCount };
                if (entry.startsWith("tx.round.deleteMany")) return { count: 1 };
                return undefined;
              };
            },
          },
        );
      },
    },
  );
}

vi.mock("@/lib/db", () => ({
  get db() {
    const base = recorder("db.") as Record<string, unknown>;
    return new Proxy(base, {
      get(target, prop) {
        if (prop === "$transaction") {
          return async (cb: (tx: unknown) => unknown) => {
            transactions += 1;
            log.push("BEGIN");
            return cb(recorder("tx."));
          };
        }
        return Reflect.get(target, prop);
      },
    });
  },
}));

type Res = { status: number; body: unknown };
async function del(): Promise<Res> {
  const { DELETE } = await import("../route");
  return DELETE(new Request("http://localhost/api/tournaments/t1?confirmSlug=slug", { method: "DELETE" }), {
    params: Promise.resolve({ id: "t1" }),
  }) as unknown as Promise<Res>;
}
const txLog = () => log.filter((e) => !e.startsWith("db."));

beforeEach(() => {
  log.length = 0;
  transactions = 0;
  lockCount = 0;
  setCount = 0;
  started = true;
  deletedCount = 1;
  roundLocks = () => ["r1"];
  roundSets = () => ["r1"];
});

describe("DELETE /api/tournaments/[id] — tournament-wide lock order", () => {
  test("started: rounds → stages → teams → players → round set → held rounds → tournament (no NO KEY UPDATE on the Tournament row)", async () => {
    const res = await del();
    expect(res).toEqual({ status: 200, body: { success: true } });
    expect(txLog()).toEqual([
      "BEGIN",
      LOCK_ROUNDS,
      STARTED,
      LOCK_STAGES,
      LOCK_TEAMS,
      LOCK_PLAYERS,
      ROUND_SET,
      'tx.round.deleteMany {"where":{"tournamentId":"t1"}}',
      'tx.tournament.deleteMany {"where":{"id":"t1"}}',
    ]);
    expect(log.some((e) => e.startsWith("db.tournament.delete "))).toBe(false);
  });

  test("not started: the players before the stages and teams (a round-1 generation's order)", async () => {
    started = false;
    roundLocks = () => [];
    roundSets = () => [];
    await del();
    expect(txLog().slice(1, 6)).toEqual([LOCK_ROUNDS, STARTED, LOCK_PLAYERS, LOCK_STAGES, LOCK_TEAMS]);
  });

  test("a round generated while the delete waited → the transaction runs again before deleting anything", async () => {
    roundLocks = (n) => (n === 1 ? ["r1"] : ["r1", "r2"]);
    roundSets = () => ["r1", "r2"];
    const res = await del();
    expect(res.status).toBe(200);
    expect(transactions).toBe(2);
    const second = log.lastIndexOf("BEGIN");
    expect(log.slice(0, second).some((e) => e.includes("deleteMany"))).toBe(false);
    expect(log.filter((e) => e.startsWith("tx.tournament.deleteMany"))).toHaveLength(1);
  });

  test("capped at 3 attempts, the last one deletes", async () => {
    roundLocks = (n) => Array.from({ length: n }, (_, i) => `r${i + 1}`);
    roundSets = (n) => Array.from({ length: n + 1 }, (_, i) => `r${i + 1}`);
    const res = await del();
    expect(res.status).toBe(200);
    expect(transactions).toBe(3);
  });

  test("a concurrent DELETE won → 404 notFound (not a P2025 500)", async () => {
    deletedCount = 0;
    const res = await del();
    expect(res).toEqual({ status: 404, body: { error: "notFound" } });
  });
});
