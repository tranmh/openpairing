/**
 * Lock order of the in-place TRF re-sync (`refreshTrfImportInput`).
 *
 * It deletes every pairing of the tournament and then every round. A result
 * writer locks its round row first and then writes a pairing row of that
 * round; deleting the pairing rows first and the round rows after is the
 * inverse order — a deadlock Postgres resolves by aborting one side. The
 * re-sync therefore locks all of the tournament's round rows first, in
 * ascending roundNumber (global lock order, src/lib/rounds/lock.ts).
 *
 * Then every player FOR UPDATE in one statement (they are deleted), the
 * Tournament row and — a new statement — the round set: a round generated
 * while the re-sync waited is not among the locked ones, and the re-sync
 * runs its transaction again (at most 3 times) so its player delete never
 * cascades into a round it does not hold and never leaves one behind.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const calls: string[] = [];
let transactions = 0;
let lockCount = 0;
let setCount = 0;
let roundLocks: (n: number) => string[] = () => [];
let roundSets: (n: number) => string[] = () => [];
const LOCK_ROUNDS = '$queryRaw SELECT "id" FROM "Round" WHERE "tournamentId" = ? ORDER BY "roundNumber" FOR UPDATE ["t1"]';
const LOCK_PLAYERS = '$queryRaw SELECT "id" FROM "Player" WHERE "tournamentId" = ? FOR UPDATE ["t1"]';
const LOCK_TOURNAMENT = '$queryRaw SELECT "type" FROM "Tournament" WHERE "id" = ? FOR NO KEY UPDATE ["t1"]';
const ROUND_SET = '$queryRaw SELECT "id" FROM "Round" WHERE "tournamentId" = ? ["t1"]';
const tx = new Proxy(
  {},
  {
    get: (_t, model: string) =>
      model === "$queryRaw"
        ? async (strings: TemplateStringsArray, ...values: unknown[]) => {
            const entry = `$queryRaw ${strings.join("?").replace(/\s+/g, " ").trim()} ${JSON.stringify(values)}`;
            calls.push(entry);
            if (entry === LOCK_ROUNDS) return roundLocks(++lockCount).map((id) => ({ id }));
            if (entry === ROUND_SET) return roundSets(++setCount).map((id) => ({ id }));
            return [];
          }
        : new Proxy(
            {},
            {
              get: (_m, method: string) => async () => {
                calls.push(`${model}.${method}`);
                return model === "tournament" ? { id: "t1", publicSlug: "slug" } : { id: `${model}-id` };
              },
            },
          ),
  },
);

vi.mock("@/lib/db", () => ({
  db: {
    $transaction: async (cb: (t: unknown) => unknown) => {
      transactions += 1;
      calls.push("BEGIN");
      return cb(tx);
    },
  },
}));
vi.mock("@/lib/validations/tournament", () => ({
  tournamentFormSchema: { parse: (x: unknown) => x },
}));
vi.mock("@/lib/validations/tournament-data", () => ({
  toTournamentDbData: (x: { name: string }) => ({ name: x.name, publicSlug: "slug" }),
}));
vi.mock("@/lib/tournament-status", () => ({ syncTournamentStatus: vi.fn(async () => null) }));
vi.mock("@/lib/arbiter/upsert-alias", () => ({ upsertArbiterAlias: vi.fn(async () => undefined) }));

import { refreshTrfImportInput } from "../persist";

beforeEach(() => {
  calls.length = 0;
  transactions = 0;
  lockCount = 0;
  setCount = 0;
  roundLocks = () => [];
  roundSets = () => [];
});

const resync = () =>
  refreshTrfImportInput(
    "t1",
    {
      tournament: { name: "Re-synced" },
      players: [],
      rounds: [],
      inferredStatus: "IN_PROGRESS",
      warnings: [],
    } as never,
    { sourceContentHash: "h" },
  );

describe("refreshTrfImportInput — lock order", () => {
  it("rounds (ascending) → players FOR UPDATE → Tournament row → round set, before deleting any pairing", async () => {
    await resync();

    expect(calls.slice(0, 8)).toEqual([
      "BEGIN",
      LOCK_ROUNDS,
      LOCK_PLAYERS,
      LOCK_TOURNAMENT,
      ROUND_SET,
      "pairing.deleteMany",
      "round.deleteMany",
      "player.deleteMany",
    ]);
  });

  it("a round generated while the re-sync waited → the transaction runs again with it locked, nothing deleted by the first attempt", async () => {
    roundLocks = (n) => (n === 1 ? ["r1"] : ["r1", "r2"]);
    roundSets = () => ["r1", "r2"];
    await resync();

    expect(transactions).toBe(2);
    expect(calls.slice(0, calls.lastIndexOf("BEGIN"))).toEqual(["BEGIN", LOCK_ROUNDS, LOCK_PLAYERS, LOCK_TOURNAMENT, ROUND_SET]);
    expect(calls.filter((c) => c === "player.deleteMany")).toHaveLength(1);
  });

  it("capped: a new round on every attempt → 3 transactions, the last one re-syncs", async () => {
    roundLocks = (n) => Array.from({ length: n }, (_, i) => `r${i + 1}`);
    roundSets = (n) => Array.from({ length: n + 1 }, (_, i) => `r${i + 1}`);
    await resync();

    expect(transactions).toBe(3);
    expect(calls.filter((c) => c === "pairing.deleteMany")).toHaveLength(1);
  });
});
