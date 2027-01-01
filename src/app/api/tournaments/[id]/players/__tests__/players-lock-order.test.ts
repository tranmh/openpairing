/// <reference types="vitest/globals" />
import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * Global lock order (src/lib/rounds/lock.ts) for the player writers that
 * also touch round or Tournament rows: statement order inside their
 * transactions, pinned on a recording transaction client. Real-DB proof of
 * the races: rounds/[roundNumber]/__tests__/result-entry-race.integration.test.ts.
 *
 * - Player DELETE (one / all): the rounds (lockTournamentRounds), then the
 *   player row(s) FOR UPDATE (the lock class that conflicts with round-1
 *   generation's rating snapshot and with the FK key share of a round's
 *   pairings), then the Tournament row, then — new statements — the round
 *   set and the games guard (Pairing and BoardPairing), then the delete. A
 *   round that appeared while the delete waited (not among the locked ones)
 *   retries the transaction so its rows are locked first. The guard is the
 *   explained block of docs/plans/arbiter-flexibility.md (Phase 4):
 *   DELETE_PLAYER_WITH_GAMES counts games with an opponent only (a late
 *   entrant's bye rows are deleted with it) and names their rounds;
 *   DELETE_ALL_PLAYERS_WITH_GAMES counts every row.
 * - Players resort: the players first (one locking statement), the
 *   "started meanwhile" re-check, the startingRank writes, then the
 *   Tournament row (FIDE break-glass revoke, sortingDisplay).
 * - Player PUT with FIDE break-glass: the player update, then the revoke.
 * - Manual seeding and rating-list update (L2): every player locked in one
 *   statement before the per-player writes; seeding repeats "no round" and
 *   its roster checks under the lock.
 */

vi.mock("@/lib/score-sheets/store", () => ({ deleteSheetsOf: vi.fn() }));
vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 })),
  },
}));
vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentAccess: vi.fn(async () => ({ permission: "OWNER", session: { user: { id: "u1" } } })),
  requireTournamentReadAccess: vi.fn(),
  requireConfigPermission: vi.fn(async () => null),
}));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));
vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn(async (args: { type: string }) => {
    log.push(`audit ${args.type}`);
  }),
  userActor: vi.fn(() => ({ kind: "USER", userId: "u1" })),
}));

const log: string[] = [];
/** Answers of the recording client, by statement prefix. */
let answer: (entry: string) => unknown = () => undefined;
let transactions = 0;

function recorder(prefix: string) {
  return new Proxy(
    {},
    {
      get(_t, model) {
        if (model === "$queryRaw") {
          return async (strings: TemplateStringsArray, ...values: unknown[]) => {
            const entry = `${prefix}$queryRaw ${strings.join("?").replace(/\s+/g, " ").trim()} ${JSON.stringify(values)}`;
            log.push(entry);
            return answer(entry) ?? [];
          };
        }
        return new Proxy(
          {},
          {
            get(_m, method) {
              return async (args: unknown) => {
                const entry = `${prefix}${String(model)}.${String(method)} ${JSON.stringify(args)}`;
                log.push(entry);
                return answer(entry);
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
const req = (body: unknown) => ({ json: () => Promise.resolve(body) }) as Request;

const LOCK_ROUNDS = 'tx.$queryRaw SELECT "id" FROM "Round" WHERE "tournamentId" = ? ORDER BY "roundNumber" FOR UPDATE ["t1"]';
const LOCK_PLAYER = 'tx.$queryRaw SELECT "id" FROM "Player" WHERE "tournamentId" = ? AND "id" = ? FOR UPDATE ["t1","p1"]';
const LOCK_PLAYERS = 'tx.$queryRaw SELECT "id" FROM "Player" WHERE "tournamentId" = ? FOR UPDATE ["t1"]';
const LOCK_TOURNAMENT = 'tx.$queryRaw SELECT "type" FROM "Tournament" WHERE "id" = ? FOR NO KEY UPDATE ["t1"]';
const ROUND_SET = 'tx.$queryRaw SELECT "id" FROM "Round" WHERE "tournamentId" = ? ["t1"]';
const LOCK_ALL_PLAYERS_NKU = 'tx.$queryRaw SELECT "id" FROM "Player" WHERE "tournamentId" = ? FOR NO KEY UPDATE ["t1"]';

/** Default answers: round r1 locked and still the only round, player p1 exists, no games. */
function defaults(overrides: Record<string, unknown> = {}) {
  return (entry: string): unknown => {
    for (const [prefix, value] of Object.entries(overrides)) {
      if (entry.startsWith(prefix)) return typeof value === "function" ? (value as () => unknown)() : value;
    }
    if (entry === LOCK_ROUNDS || entry === ROUND_SET) return [{ id: "r1" }];
    if (entry === LOCK_PLAYER || entry === LOCK_PLAYERS) return [{ id: "p1" }];
    if (entry === LOCK_ALL_PLAYERS_NKU) return [{ id: "pA" }, { id: "pB" }];
    if (entry === LOCK_TOURNAMENT) return [{ type: "SWISS" }];
    if (entry.includes(".count ")) return 0;
    if (entry.startsWith("tx.pairing.findMany") || entry.startsWith("tx.boardPairing.findMany")) return [];
    if (entry.startsWith("tx.player.findUnique")) return { name: "A", startingRank: 1, ratingNational: 0, ratingInternational: 0, tournament: { type: "SWISS", leagueLineups: false } };
    if (entry.startsWith("tx.player.deleteMany")) return { count: 1 };
    return undefined;
  };
}

beforeEach(() => {
  log.length = 0;
  transactions = 0;
  answer = defaults();
});

async function deleteOne(): Promise<Res> {
  const { DELETE } = await import("../[playerId]/route");
  return DELETE(req({}), { params: Promise.resolve({ id: "t1", playerId: "p1" }) }) as unknown as Promise<Res>;
}
async function deleteAll(): Promise<Res> {
  const { DELETE } = await import("../route");
  return DELETE(req({}), { params: Promise.resolve({ id: "t1" }) }) as unknown as Promise<Res>;
}

describe("player DELETE (one)", () => {
  test("rounds → player FOR UPDATE → Tournament → round set → games guard (Pairing, BoardPairing) → delete", async () => {
    const res = await deleteOne();
    expect(res).toEqual({ status: 200, body: { success: true } });
    expect(log).toEqual([
      "BEGIN",
      LOCK_ROUNDS,
      LOCK_PLAYER,
      LOCK_TOURNAMENT,
      ROUND_SET,
      'tx.pairing.findMany {"where":{"OR":[{"whitePlayerId":"p1","blackPlayerId":{"not":null}},{"blackPlayerId":"p1"}]},"select":{"round":{"select":{"roundNumber":true}}}}',
      'tx.boardPairing.findMany {"where":{"OR":[{"whitePlayerId":"p1","blackPlayerId":{"not":null}},{"blackPlayerId":"p1"}]},"select":{"teamPairing":{"select":{"round":{"select":{"roundNumber":true}}}}}}',
      // Phase 4 review m5: the tournament's league flags ride on the same read (no extra query).
      'tx.player.findUnique {"where":{"id":"p1","tournamentId":"t1"},"select":{"name":true,"startingRank":true,"ratingNational":true,"ratingInternational":true,"tournament":{"select":{"type":true,"leagueLineups":true}}}}',
      'tx.player.delete {"where":{"id":"p1","tournamentId":"t1"}}',
      "audit PLAYER_REMOVED",
      // The place is free: does anybody wait for it? (after the commit)
      'db.registration.count {"where":{"tournamentId":"t1","status":"WAITLISTED"}}',
    ]);
  });

  test("board games (team tournaments) refuse like pairings: 409 DELETE_PLAYER_WITH_GAMES (cannotDeletePlayerWithPairings), nothing deleted", async () => {
    answer = defaults({ "tx.boardPairing.findMany": [{ teamPairing: { round: { roundNumber: 2 } } }] });
    const res = await deleteOne();
    expect(res).toMatchObject({
      status: 409,
      body: { error: "cannotDeletePlayerWithPairings", code: "DELETE_PLAYER_WITH_GAMES" },
    });
    expect(log.some((e) => e.startsWith("tx.player.delete"))).toBe(false);
  });

  test("the player row is gone once locked → 404 playerNotFound, nothing deleted", async () => {
    answer = defaults({ [LOCK_PLAYER]: [] });
    const res = await deleteOne();
    expect(res).toEqual({ status: 404, body: { error: "playerNotFound" } });
    expect(log.some((e) => e.startsWith("tx.player.delete"))).toBe(false);
  });

  test("a round created while the delete waited (not locked) → the transaction runs again, locking it first", async () => {
    // Round r2 committed after the round locks: the round set read under the
    // Tournament lock shows it; the second attempt locks it.
    const base = defaults({ [ROUND_SET]: [{ id: "r1" }, { id: "r2" }] });
    let locks = 0;
    answer = (entry) => (entry === LOCK_ROUNDS ? (++locks === 1 ? [{ id: "r1" }] : [{ id: "r1" }, { id: "r2" }]) : base(entry));
    const res = await deleteOne();
    expect(res.status).toBe(200);
    expect(transactions).toBe(2);
    expect(log.filter((e) => e.startsWith("tx.player.delete"))).toHaveLength(1);
    // The first attempt wrote nothing.
    const second = log.lastIndexOf("BEGIN");
    expect(log.slice(0, second).some((e) => e.startsWith("tx.player.delete") || e.startsWith("audit"))).toBe(false);
  });

  test("the re-run is capped: a new round on every attempt → 3 transactions, the last one deletes", async () => {
    // Every round-set re-read shows one round more than the round locks.
    let locks = 0;
    const base = defaults();
    answer = (entry) => {
      if (entry === LOCK_ROUNDS) return Array.from({ length: ++locks }, (_, i) => ({ id: `r${i + 1}` }));
      if (entry === ROUND_SET) return Array.from({ length: locks + 1 }, (_, i) => ({ id: `r${i + 1}` }));
      return base(entry);
    };
    const res = await deleteOne();
    expect(res.status).toBe(200);
    expect(transactions).toBe(3);
    expect(log.filter((e) => e.startsWith("tx.player.delete"))).toHaveLength(1);
    expect(log.slice(0, log.lastIndexOf("BEGIN")).some((e) => e.startsWith("tx.player.delete"))).toBe(false);
  });
});

describe("player DELETE (all)", () => {
  test("rounds → every player FOR UPDATE (one statement) → Tournament → round set → games guard → deleteMany", async () => {
    const res = await deleteAll();
    expect(res).toEqual({ status: 200, body: { count: 1 } });
    expect(log).toEqual([
      "BEGIN",
      LOCK_ROUNDS,
      LOCK_PLAYERS,
      LOCK_TOURNAMENT,
      ROUND_SET,
      'tx.pairing.count {"where":{"round":{"tournamentId":"t1"}}}',
      'tx.boardPairing.count {"where":{"teamPairing":{"round":{"tournamentId":"t1"}}}}',
      'tx.player.deleteMany {"where":{"tournamentId":"t1"}}',
      "audit PLAYER_BULK_REMOVED",
    ]);
  });

  test("a round created while the delete waited → runs again; a new round on every attempt → capped at 3, the last deletes", async () => {
    let locks = 0;
    const base = defaults();
    answer = (entry) => {
      if (entry === LOCK_ROUNDS) return Array.from({ length: ++locks }, (_, i) => ({ id: `r${i + 1}` }));
      if (entry === ROUND_SET) return Array.from({ length: locks + 1 }, (_, i) => ({ id: `r${i + 1}` }));
      return base(entry);
    };
    const res = await deleteAll();
    expect(res).toEqual({ status: 200, body: { count: 1 } });
    expect(transactions).toBe(3);
    expect(log.filter((e) => e.startsWith("tx.player.deleteMany"))).toHaveLength(1);
    expect(log.slice(0, log.lastIndexOf("BEGIN")).some((e) => e.startsWith("tx.player.deleteMany"))).toBe(false);
  });

  test("one re-run suffices when the second attempt sees no new round", async () => {
    const base = defaults({ [ROUND_SET]: [{ id: "r1" }, { id: "r2" }] });
    let locks = 0;
    answer = (entry) => (entry === LOCK_ROUNDS ? (++locks === 1 ? [{ id: "r1" }] : [{ id: "r1" }, { id: "r2" }]) : base(entry));
    const res = await deleteAll();
    expect(res.status).toBe(200);
    expect(transactions).toBe(2);
    expect(log.filter((e) => e.startsWith("tx.player.deleteMany"))).toHaveLength(1);
  });

  test("board games refuse: 409 DELETE_ALL_PLAYERS_WITH_GAMES (cannotDeleteAllPlayersWithPairings)", async () => {
    answer = defaults({ "tx.boardPairing.count": 1 });
    const res = await deleteAll();
    expect(res).toMatchObject({
      status: 409,
      body: { error: "cannotDeleteAllPlayersWithPairings", code: "DELETE_ALL_PLAYERS_WITH_GAMES" },
    });
    expect(log.some((e) => e.startsWith("tx.player.deleteMany"))).toBe(false);
  });
});

describe("players resort", () => {
  const PLAYERS = [
    { id: "pA", name: "A", title: null, startingRank: 2, ratingNational: 2000, ratingInternational: 0 },
    { id: "pB", name: "B", title: null, startingRank: 1, ratingNational: 1800, ratingInternational: 0 },
  ];
  const LOCK_ALL_PLAYERS = 'tx.$queryRaw SELECT "id" FROM "Player" WHERE "tournamentId" = ? FOR NO KEY UPDATE ["t1"]';
  const RECOUNT = 'tx.round.count {"where":{"tournamentId":"t1","status":{"not":"PENDING"}}}';

  function tournament(extra: Record<string, unknown> = {}) {
    return { id: "t1", type: "SWISS", publicSlug: "slug", sortingDisplay: "NATIONAL_RATING", fideMode: "NONE", ...extra };
  }
  async function callResort(body: unknown): Promise<Res> {
    const { POST } = await import("../resort/route");
    return POST(req(body), { params: Promise.resolve({ id: "t1" }) }) as unknown as Promise<Res>;
  }
  /** The transaction's statements (and audit entries), without the reads after it. */
  function txLog() {
    return log.slice(log.indexOf("BEGIN")).filter((e) => !e.startsWith("db."));
  }

  test("pre-R1 with a criterion change: players locked, re-check, ranks, then the Tournament row", async () => {
    answer = defaults({
      "db.tournament.findUnique": tournament(),
      "db.round.count": 0,
      "db.player.findMany": PLAYERS,
      [RECOUNT]: 0,
    });
    const res = await callResort({ sortingDisplay: "INTERNATIONAL_RATING" });
    expect(res.status).toBe(200);
    expect(txLog()).toEqual([
      "BEGIN",
      LOCK_ALL_PLAYERS,
      RECOUNT,
      'tx.player.update {"where":{"id":"pA"},"data":{"startingRank":1}}',
      'tx.player.update {"where":{"id":"pB"},"data":{"startingRank":2}}',
      'tx.tournament.update {"where":{"id":"t1"},"data":{"sortingDisplay":"INTERNATIONAL_RATING"}}',
      "audit TOURNAMENT_SETTINGS_UPDATED",
    ]);
  });

  test("mid-tournament FIDE break-glass: the ranks before the revoke (Player rows before the Tournament row)", async () => {
    answer = defaults({
      "db.tournament.findUnique": tournament({ fideMode: "ACTIVE" }),
      "db.round.count": 2,
      "db.player.findMany": PLAYERS,
      [RECOUNT]: 2,
    });
    const res = await callResort({ confirmSlug: "slug", breakGlass: true });
    expect(res.status).toBe(200);
    const tx = txLog();
    const lastRank = tx.map((e) => e.startsWith("tx.player.update")).lastIndexOf(true);
    const revoke = tx.findIndex((e) => e.startsWith("tx.tournament.update") && e.includes('"fideMode":"REVOKED"'));
    expect(tx[1]).toBe(LOCK_ALL_PLAYERS);
    expect(lastRank).toBeGreaterThan(0);
    expect(revoke).toBeGreaterThan(lastRank);
    expect(tx).toContain("audit STARTING_RANK_REGENERATED");
  });

  test("round 1 generated while the resort waited (pre-read: no round) → the criterion change answers 409 SORT_CRITERION_PRE_R1_ONLY, nothing written", async () => {
    answer = defaults({
      "db.tournament.findUnique": tournament(),
      "db.round.count": 0,
      "db.player.findMany": PLAYERS,
      [RECOUNT]: 1,
    });
    const res = await callResort({ sortingDisplay: "INTERNATIONAL_RATING" });
    expect(res).toEqual({
      status: 409,
      body: { code: "SORT_CRITERION_PRE_R1_ONLY", error: "sortCriterionChangeBeforeRoundOneOnly" },
    });
    expect(txLog()).toEqual(["BEGIN", LOCK_ALL_PLAYERS, RECOUNT]);
  });

  test("round 1 generated meanwhile, schedule-bound type → 409 REGENERATE_BLOCKED_SCHEDULE_BOUND", async () => {
    answer = defaults({
      "db.tournament.findUnique": tournament({ type: "ROUND_ROBIN" }),
      "db.round.count": 0,
      "db.player.findMany": PLAYERS,
      [RECOUNT]: 1,
    });
    const res = await callResort({});
    // The explained RESORT_SCHEDULE_BOUND block, legacy code kept.
    expect(res).toMatchObject({
      status: 409,
      body: {
        code: "REGENERATE_BLOCKED_SCHEDULE_BOUND",
        error: "regenerateStartingRankBlockedScheduleBound",
        block: { code: "RESORT_SCHEDULE_BOUND" },
      },
    });
  });

  test("round 1 generated meanwhile, Swiss pre-R1 rating resort → 400 slugConfirmationRequired", async () => {
    answer = defaults({
      "db.tournament.findUnique": tournament(),
      "db.round.count": 0,
      "db.player.findMany": PLAYERS,
      [RECOUNT]: 1,
    });
    const res = await callResort({});
    expect(res).toEqual({ status: 400, body: { error: "slugConfirmationRequired" } });
  });
  // L5: a round generated while the resort waited turns the request into a
  // mid-tournament one. One that passes the mid-tournament guards (matching
  // slug, FIDE break-glass) must be handled exactly like a mid-tournament
  // request: revoke and STARTING_RANK_REGENERATED.
  test("round 1 generated meanwhile, request carries the slug and FIDE break-glass → revoke + STARTING_RANK_REGENERATED", async () => {
    answer = defaults({
      "db.tournament.findUnique": tournament({ fideMode: "ACTIVE" }),
      "db.round.count": 0,
      "db.player.findMany": PLAYERS,
      [RECOUNT]: 1,
    });
    const res = await callResort({ confirmSlug: "slug", breakGlass: true });
    expect(res.status).toBe(200);
    const tx = txLog();
    const lastRank = tx.map((e) => e.startsWith("tx.player.update")).lastIndexOf(true);
    const revoke = tx.findIndex((e) => e.startsWith("tx.tournament.update") && e.includes('"fideMode":"REVOKED"'));
    expect(revoke).toBeGreaterThan(lastRank);
    expect(tx.filter((e) => e.startsWith("audit"))).toEqual(["audit FIDE_MODE_REVOKED", "audit STARTING_RANK_REGENERATED"]);
  });

  test("round 1 generated meanwhile, FIDE mode ACTIVE without break-glass → 409 FIDE_MODE_LOCKED, nothing written", async () => {
    answer = defaults({
      "db.tournament.findUnique": tournament({ fideMode: "ACTIVE" }),
      "db.round.count": 0,
      "db.player.findMany": PLAYERS,
      [RECOUNT]: 1,
    });
    const res = await callResort({ confirmSlug: "slug" });
    expect(res.status).toBe(409);
    expect((res.body as { code: string }).code).toBe("FIDE_MODE_LOCKED");
    expect(txLog().some((e) => e.startsWith("tx.player.update"))).toBe(false);
  });

  test("a player deleted between the pre-read and the lock → ranked from the locked roster, no update of the vanished row", async () => {
    answer = defaults({
      "db.tournament.findUnique": tournament(),
      "db.round.count": 0,
      "db.player.findMany": PLAYERS,
      [LOCK_ALL_PLAYERS]: [{ id: "pB" }],
      "tx.player.findMany": [PLAYERS[1]],
      [RECOUNT]: 0,
    });
    const res = await callResort({});
    expect(res.status).toBe(200);
    const updates = txLog().filter((e) => e.startsWith("tx.player.update"));
    expect(updates).toEqual(['tx.player.update {"where":{"id":"pB"},"data":{"startingRank":1}}']);
  });

  test("every player gone once locked and the tournament deleted → 404 tournamentNotFound, nothing written", async () => {
    answer = defaults({
      "db.tournament.findUnique": tournament(),
      "db.round.count": 0,
      "db.player.findMany": PLAYERS,
      [LOCK_ALL_PLAYERS]: [],
      "tx.player.findMany": [],
      "tx.tournament.findUnique": null,
      [RECOUNT]: 0,
    });
    const res = await callResort({});
    expect(res).toEqual({ status: 404, body: { error: "tournamentNotFound" } });
    expect(txLog().some((e) => e.startsWith("tx.player.update") || e.startsWith("tx.tournament.update"))).toBe(false);
  });
});

describe("manual seeding (KO, MANUAL)", () => {
  const ROUND_UNDER_LOCK = 'tx.round.findFirst {"where":{"tournamentId":"t1","status":{"not":"PENDING"}},"select":{"id":true}}';
  function seedingDefaults(overrides: Record<string, unknown> = {}) {
    return defaults({
      "db.tournament.findUnique": { id: "t1", type: "KNOCKOUT", koSeedingMethod: "MANUAL" },
      "db.round.findFirst": null,
      "db.player.findMany": [
        { id: "pA", startingRank: 1 },
        { id: "pB", startingRank: 2 },
      ],
      [ROUND_UNDER_LOCK]: null,
      ...overrides,
    });
  }
  async function callSeeding(playerIds: string[]): Promise<Res> {
    const { PATCH } = await import("../seeding/route");
    return PATCH(req({ playerIds }), { params: Promise.resolve({ id: "t1" }) }) as unknown as Promise<Res>;
  }
  const txOnly = () => log.slice(log.indexOf("BEGIN")).filter((e) => !e.startsWith("db."));

  test("every player locked in one statement first, the round re-check, then the per-player writes", async () => {
    answer = seedingDefaults();
    const res = await callSeeding(["pB", "pA"]);
    expect(res.status).toBe(200);
    const tx = txOnly();
    expect(tx.slice(0, 3)).toEqual(["BEGIN", LOCK_ALL_PLAYERS_NKU, ROUND_UNDER_LOCK]);
    expect(tx.slice(3, 7).every((e) => e.startsWith("tx.player.update"))).toBe(true);
  });

  test("round 1 generated while the seeding waited for the players → 409 manualSeedingAfterRoundsBlocked, nothing written", async () => {
    answer = seedingDefaults({ [ROUND_UNDER_LOCK]: { id: "r1" } });
    const res = await callSeeding(["pB", "pA"]);
    // The explained KO_SEEDING_AFTER_START block of the pre-check.
    expect(res).toMatchObject({
      status: 409,
      body: { error: "manualSeedingAfterRoundsBlocked", code: "KO_SEEDING_AFTER_START" },
    });
    expect(txOnly()).toEqual(["BEGIN", LOCK_ALL_PLAYERS_NKU, ROUND_UNDER_LOCK]);
  });

  test("a listed player deleted meanwhile → 400 manualSeedingUnknownPlayer, not a P2025 500", async () => {
    answer = seedingDefaults({ [LOCK_ALL_PLAYERS_NKU]: [{ id: "pA" }] });
    const res = await callSeeding(["pB", "pA"]);
    expect(res.status).toBe(400);
    expect((res.body as { error: string }).error).toBe("manualSeedingUnknownPlayer");
    expect(txOnly().some((e) => e.startsWith("tx.player.update"))).toBe(false);
  });

  test("a player added meanwhile → 400 manualSeedingMissingPlayers", async () => {
    answer = seedingDefaults({ [LOCK_ALL_PLAYERS_NKU]: [{ id: "pA" }, { id: "pB" }, { id: "pC" }] });
    const res = await callSeeding(["pB", "pA"]);
    expect(res).toEqual({ status: 400, body: { error: "manualSeedingMissingPlayers" } });
  });
});

describe("rating-list update", () => {
  function ratingDefaults(overrides: Record<string, unknown> = {}) {
    return defaults({
      "db.round.count": 0,
      "db.ratingList.findUnique": { id: "rl1", type: "NATIONAL" },
      "db.player.findMany": [
        { id: "pA", fideId: null, nationalId: "N1", ratingNational: 1500, ratingInternational: 0 },
        { id: "pB", fideId: null, nationalId: "N2", ratingNational: 1600, ratingInternational: 0 },
      ],
      "db.ratingListEntry.findMany": [
        { nationalId: "N1", rating: 1510 },
        { nationalId: "N2", rating: 1610 },
      ],
      ...overrides,
    });
  }
  async function callUpdate(): Promise<Res> {
    const { POST } = await import("../update-ratings/route");
    return POST(req({ ratingListId: "rl1" }), { params: Promise.resolve({ id: "t1" }) }) as unknown as Promise<Res>;
  }

  test("every player locked in one statement before the per-player writes", async () => {
    answer = ratingDefaults();
    const res = await callUpdate();
    expect(res.status).toBe(200);
    const tx = log.slice(log.indexOf("BEGIN"));
    expect(tx[1]).toBe(LOCK_ALL_PLAYERS_NKU);
    expect(tx.slice(2, 4).every((e) => e.startsWith("tx.player.update"))).toBe(true);
  });

  test("a player deleted since the reads is skipped (no P2025 500) and not counted as updated", async () => {
    answer = ratingDefaults({ [LOCK_ALL_PLAYERS_NKU]: [{ id: "pB" }] });
    const res = await callUpdate();
    expect(res.status).toBe(200);
    expect(log.filter((e) => e.startsWith("tx.player.update"))).toEqual([
      'tx.player.update {"where":{"id":"pB"},"data":{"ratingNational":1610}}',
    ]);
    expect((res.body as { updated: number }).updated).toBe(1);
  });
});

describe("player PUT with FIDE break-glass", () => {
  test("the player update comes before the revoke (Player row before the Tournament row)", async () => {
    answer = defaults({
      "db.player.findUnique": {
        name: "A",
        email: null,
        title: null,
        ratingNational: 1500,
        ratingInternational: 0,
        ratingNationalAtStart: 1500,
        ratingInternationalAtStart: null,
      },
      "db.round.count": 3,
      "db.tournament.findUnique": { fideMode: "ACTIVE" },
      "tx.player.update": { id: "p1" },
    });
    const { PUT } = await import("../[playerId]/route");
    const res = (await PUT(req({ name: "A", ratingNational: 1600, ratingInternational: 0, breakGlass: true }), {
      params: Promise.resolve({ id: "t1", playerId: "p1" }),
    })) as unknown as Res;
    expect(res.status).toBe(200);
    const tx = log.slice(log.indexOf("BEGIN"));
    const update = tx.findIndex((e) => e.startsWith("tx.player.update"));
    const revoke = tx.findIndex((e) => e.startsWith("tx.tournament.update") && e.includes('"fideMode":"REVOKED"'));
    expect(update).toBe(1);
    expect(revoke).toBeGreaterThan(update);
    // Audit literals unchanged: the revoke's entry, the edit, the rating change.
    expect(tx.filter((e) => e.startsWith("audit"))).toEqual([
      "audit FIDE_MODE_REVOKED",
      "audit PLAYER_UPDATED",
      "audit RATING_UPDATED_MANUALLY",
    ]);
  });
});
