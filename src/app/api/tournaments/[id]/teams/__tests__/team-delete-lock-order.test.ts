/// <reference types="vitest/globals" />
import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * DELETE /api/tournaments/[id]/teams/[teamId] — check-and-delete in the
 * global lock order (src/lib/rounds/team-deletion.ts).
 *
 * The team-match count ran before the transaction without any lock: a
 * generation that committed in between was invisible to it, and the delete
 * then failed the home team's RESTRICT key (a 500) or — away team — turned
 * the committed TeamPairing into a bye (SET NULL) whose BoardPairings keep
 * the removed members. Now: the rounds, every player (one statement), the
 * team row FOR UPDATE, the Tournament row, the round set (a round created
 * meanwhile re-runs the transaction), then the guard and the delete.
 */

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 })),
  },
}));
vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentAccess: vi.fn(async () => ({ permission: "OWNER", session: { user: { id: "u1" } } })),
}));
vi.mock("next-intl/server", () => ({ getTranslations: vi.fn(async () => (key: string) => key) }));
vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn(async (args: { type: string }) => {
    log.push(`audit ${args.type}`);
  }),
  userActor: vi.fn(() => ({ kind: "USER", userId: "u1" })),
}));

const log: string[] = [];
let transactions = 0;
let lockCount = 0;
let setCount = 0;
let teamLocked = true;
let matches = 0;
let roundLocks: (n: number) => string[] = () => ["r1"];
let roundSets: (n: number) => string[] = () => ["r1"];

const LOCK_ROUNDS = 'tx.$queryRaw SELECT "id" FROM "Round" WHERE "tournamentId" = ? ORDER BY "roundNumber" FOR UPDATE ["t1"]';
const LOCK_PLAYERS = 'tx.$queryRaw SELECT "id" FROM "Player" WHERE "tournamentId" = ? FOR NO KEY UPDATE ["t1"]';
const LOCK_TEAM = 'tx.$queryRaw SELECT "id" FROM "Team" WHERE "tournamentId" = ? AND "id" = ? FOR UPDATE ["t1","tm1"]';
const LOCK_TOURNAMENT = 'tx.$queryRaw SELECT "type" FROM "Tournament" WHERE "id" = ? FOR NO KEY UPDATE ["t1"]';
const ROUND_SET = 'tx.$queryRaw SELECT "id" FROM "Round" WHERE "tournamentId" = ? ["t1"]';
// The guard of the explained DELETE_TEAM_WITH_GAMES block
// (docs/plans/arbiter-flexibility.md, Phase 4): team matches only — a bye
// row (no away team) is deleted with the team, its rounds named in the block.
const GUARD =
  'tx.teamPairing.findMany {"where":{"OR":[{"homeTeamId":"tm1","awayTeamId":{"not":null}},{"awayTeamId":"tm1"}]},"select":{"round":{"select":{"roundNumber":true}}}}';
const DELETE_BYES = 'tx.teamPairing.deleteMany {"where":{"homeTeamId":"tm1","awayTeamId":null}}';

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
            if (entry === LOCK_TEAM) return teamLocked ? [{ id: "tm1" }] : [];
            if (entry === LOCK_TOURNAMENT) return [{ type: "SWISS_TEAM" }];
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
                if (entry === GUARD) return Array.from({ length: matches }, () => ({ round: { roundNumber: 1 } }));
                if (entry.startsWith("tx.team.findUnique")) return { name: "T", shortName: null, startingRank: 1 };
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
  const { DELETE } = await import("../[teamId]/route");
  return DELETE({ json: () => Promise.resolve({}) } as Request, {
    params: Promise.resolve({ id: "t1", teamId: "tm1" }),
  }) as unknown as Promise<Res>;
}

beforeEach(() => {
  log.length = 0;
  transactions = 0;
  lockCount = 0;
  setCount = 0;
  teamLocked = true;
  matches = 0;
  roundLocks = () => ["r1"];
  roundSets = () => ["r1"];
});

describe("team DELETE — lock order and guard under the lock", () => {
  test("rounds → players → team FOR UPDATE → Tournament → round set → guard → delete; no count before the transaction", async () => {
    const res = await del();
    expect(res).toEqual({ status: 200, body: { success: true } });
    expect(log).toEqual([
      "BEGIN",
      LOCK_ROUNDS,
      LOCK_PLAYERS,
      LOCK_TEAM,
      LOCK_TOURNAMENT,
      ROUND_SET,
      GUARD,
      'tx.team.findUnique {"where":{"id":"tm1","tournamentId":"t1"},"select":{"name":true,"shortName":true,"startingRank":true}}',
      DELETE_BYES,
      'tx.team.delete {"where":{"id":"tm1","tournamentId":"t1"}}',
      "audit TEAM_REMOVED",
    ]);
  });

  test("a team match committed meanwhile (home or away) → 409 DELETE_TEAM_WITH_GAMES (cannotDeleteTeamWithPairings), nothing deleted", async () => {
    matches = 1;
    const res = await del();
    expect(res).toMatchObject({
      status: 409,
      body: { error: "cannotDeleteTeamWithPairings", code: "DELETE_TEAM_WITH_GAMES" },
    });
    expect(log.some((e) => e.startsWith("tx.team.delete"))).toBe(false);
  });

  test("the team row gone once locked → 404 teamNotFound", async () => {
    teamLocked = false;
    const res = await del();
    expect(res).toEqual({ status: 404, body: { error: "teamNotFound" } });
    expect(log.some((e) => e.startsWith("tx.team.delete"))).toBe(false);
  });

  test("a round created while the delete waited → runs again with it locked; capped at 3 attempts", async () => {
    roundLocks = (n) => Array.from({ length: n }, (_, i) => `r${i + 1}`);
    roundSets = (n) => Array.from({ length: n + 1 }, (_, i) => `r${i + 1}`);
    const res = await del();
    expect(res.status).toBe(200);
    expect(transactions).toBe(3);
    expect(log.slice(0, log.lastIndexOf("BEGIN")).some((e) => e.startsWith("tx.team.delete") || e === GUARD)).toBe(false);
  });
});
