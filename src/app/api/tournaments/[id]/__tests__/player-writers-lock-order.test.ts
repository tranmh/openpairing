/// <reference types="vitest/globals" />
import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * Player writers that change several Player rows of one tournament in a
 * transaction (global lock order, src/lib/rounds/lock.ts): each takes every
 * player of the tournament in one statement first (`lockTournamentPlayers`,
 * the statement a round-1 rating snapshot and the player deletions use), so
 * its own writes never hold some players while waiting for others such a
 * one-statement locker already holds (a deadlock, a 500).
 *
 * - Subgroup members PUT: two `id IN (…)` updates.
 * - WAM group assignment POST: one write per group, after both locks.
 */

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 })),
  },
}));
vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentAccess: vi.fn(async () => ({ permission: "OWNER", session: { user: { id: "u1" } } })),
  requireConfigPermission: vi.fn(async () => null),
}));
vi.mock("next-intl/server", () => ({ getTranslations: vi.fn(async () => (key: string) => key) }));
vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn(async (args: { type: string }) => {
    log.push(`audit ${args.type}`);
  }),
  userActor: vi.fn(() => ({ kind: "USER", userId: "u1" })),
}));

const log: string[] = [];
let answers: Record<string, unknown> = {};
const LOCK_PLAYERS = 'tx.$queryRaw SELECT "id" FROM "Player" WHERE "tournamentId" = ? FOR NO KEY UPDATE ["t1"]';

function recorder(prefix: string) {
  return new Proxy(
    {},
    {
      get(_t, model) {
        if (model === "$queryRaw") {
          return async (strings: TemplateStringsArray, ...values: unknown[]) => {
            const entry = `${prefix}$queryRaw ${strings.join("?").replace(/\s+/g, " ").trim()} ${JSON.stringify(values)}`;
            log.push(entry);
            return answers[entry] ?? [];
          };
        }
        return new Proxy(
          {},
          {
            get(_m, method) {
              return async (args: unknown) => {
                const entry = `${prefix}${String(model)}.${String(method)} ${JSON.stringify(args)}`;
                log.push(entry);
                for (const [k, v] of Object.entries(answers)) if (entry.startsWith(k)) return v;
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
const req = (body: unknown) => ({ json: () => Promise.resolve(body) }) as Request;
const txLog = () => log.slice(log.indexOf("BEGIN"));

beforeEach(() => {
  log.length = 0;
  answers = {};
});

describe("subgroup members PUT", () => {
  test("every player locked in one statement before the two id IN (…) updates", async () => {
    answers = {
      "db.subgroup.findUnique": { id: "sg1", players: [{ id: "pA" }] },
      "db.player.count": 1,
    };
    const { PUT } = await import("../subgroups/[subgroupId]/players/route");
    const res = (await PUT(req({ playerIds: ["pB"] }), {
      params: Promise.resolve({ id: "t1", subgroupId: "sg1" }),
    })) as unknown as Res;
    expect(res.status).toBe(200);
    expect(txLog().slice(0, 4)).toEqual([
      "BEGIN",
      LOCK_PLAYERS,
      'tx.player.updateMany {"where":{"id":{"in":["pA"]},"tournamentId":"t1"},"data":{"subgroupId":null}}',
      'tx.player.updateMany {"where":{"id":{"in":["pB"]},"tournamentId":"t1"},"data":{"subgroupId":"sg1"}}',
    ]);
  });
});

describe("WAM group assignment POST", () => {
  const PLAYERS = Array.from({ length: 4 }, (_, i) => ({
    id: `p${i}`,
    name: `P${i}`,
    ratingNational: 2000 - i,
    club: `C${i}`,
    wamRatingBoost: 0,
    pointsAdd: 0,
  }));

  test("every player locked in one statement before the per-player group writes", async () => {
    answers = {
      "db.tournament.findUnique": { type: "WAM", status: "SETUP", boardCount: 4 },
      "db.player.findMany": PLAYERS,
      [LOCK_PLAYERS]: PLAYERS.map((p) => ({ id: p.id })),
    };
    const { POST } = await import("../wam-groups/route");
    const res = (await POST(req({ method: "SEQUENTIAL" }), { params: Promise.resolve({ id: "t1" }) })) as unknown as Res;
    expect(res.status).toBe(200);
    const tx = txLog();
    expect(tx[1]).toBe(LOCK_PLAYERS);
    const writes = tx.findIndex((e) => e.startsWith("tx.player.update"));
    // The tournament row next, then the check that nothing was paired meanwhile.
    expect(tx[2]).toContain('FROM "Tournament"');
    expect(tx[3]).toContain("tx.round.count");
    expect(writes).toBe(4);
    expect(tx[4]).toContain('["p0","p1","p2","p3"]');
  });

  test("a player deleted since the read is skipped (no P2025 500)", async () => {
    answers = {
      "db.tournament.findUnique": { type: "WAM", status: "SETUP", boardCount: 4 },
      "db.player.findMany": PLAYERS,
      [LOCK_PLAYERS]: PLAYERS.slice(1).map((p) => ({ id: p.id })),
    };
    const { POST } = await import("../wam-groups/route");
    const res = (await POST(req({ method: "SEQUENTIAL" }), { params: Promise.resolve({ id: "t1" }) })) as unknown as Res;
    expect(res.status).toBe(200);
    const writes = txLog().filter((e) => e.startsWith("tx.player.update"));
    expect(writes).toHaveLength(1);
    expect(writes[0]).toContain('["p1","p2","p3"]');
  });
});
