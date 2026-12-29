/**
 * Concurrent writers on the same round — real Postgres.
 *
 * Two arbiters (or two browser tabs, a player in the portal, one fast
 * clicker) write games of the same round at the same time. Each writer
 * writes its own game(s) and then derives the round status from "all of the
 * round's games" inside its transaction. Under READ COMMITTED neither
 * transaction can see the other's uncommitted write, so both can conclude
 * "one game still open" and the round stays IN_PROGRESS although every
 * result is in (write skew). The knockout parity spec lost "Generate Next
 * Round" this way. Every writer therefore takes the round row lock first
 * (`lockRound`, src/lib/rounds/lock.ts) and decides on what it reads under
 * the lock.
 *
 * The race window is made deterministic with a rendezvous at a chosen point
 * inside the transaction (after the write, before the read or write that
 * must see the other writer): each transaction waits there until the other
 * one has arrived too, or until a short timeout. Without serialization both
 * arrive and both act on the stale state. With the round row locked at the
 * start of the transaction the second one is still waiting for the lock, the
 * first proceeds after the timeout and commits, and the second then sees the
 * committed state. The points are hooks on the transaction client
 * (`$transaction` is wrapped): the all-games read (`pairing.findMany({ where:
 * { roundId } })`), the all-boards read, the Chess960 ROUND stamp
 * (`round.updateMany`), the knockout-resolution write, the open-submission
 * re-check (`resultSubmission.findFirst`), the type conversion discarding
 * PENDING rounds, generation moving the tournament to IN_PROGRESS and
 * inserting the pairings of its new round, the player move clearing the
 * source's round-robin host, and `logAudit` (also the restore's
 * TOURNAMENT_RESTORED, the deletion's ROUND_DELETED, the player deletions'
 * PLAYER_REMOVED / PLAYER_BULK_REMOVED and the resort's
 * TOURNAMENT_SETTINGS_UPDATED, the reset's TOURNAMENT_RESET, the team
 * deletion's TEAM_REMOVED), the Tournament-row lock (`lockTournamentRow`,
 * a raw query), the tournament DELETE's delete, the TRF re-sync's pairing
 * delete and the manual seeding's second player write. Where the order matters, the second request starts only once
 * the first has reached its point (`gate.firstArrival`). Writers whose race
 * window lies outside the transaction (keep-paired: the engine run) are
 * ordered with a one-shot hook in the mocked `createAutoBackup`, which runs
 * between their pre-reads and their transaction; the Swiss engine is stubbed.
 * Which writers are covered here and which only by unit pins:
 * src/app/api/CLAUDE.md, "Integration tests".
 *
 * Hits a real Postgres — runs only under `npm run test:integration` and is
 * skipped when DATABASE_URL is absent. Use a throwaway database (see
 * src/app/api/CLAUDE.md, "Integration tests").
 */
import "dotenv/config";
import { describe, test, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({
      body,
      status: init?.status ?? 200,
    })),
  },
}));
vi.mock("next/cache", () => ({
  revalidateTag: vi.fn(),
  revalidatePath: vi.fn(),
  unstable_cache: (fn: unknown) => fn,
}));
vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentAccess: vi.fn(async () => ({
    permission: "OWNER",
    session: { user: { id: raceUser.id } },
  })),
  requireTournamentReadAccess: vi.fn(),
  requireConfigPermission: vi.fn(async () => null),
  requireOwnerPermission: vi.fn(async () => null),
  assertEventAttachable: vi.fn(async () => null),
}));
vi.mock("@/lib/portal-auth", () => ({
  getPortalEmail: vi.fn(async () => portal.email),
}));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));
vi.mock("@/lib/backup", async (importOriginal) => ({
  // The real backup builders (restore case); only the auto-backup is stubbed.
  ...(await importOriginal<typeof import("@/lib/backup")>()),
  createAutoBackup: vi.fn(async (_id: string, reason: string) => {
    // One-shot hook: runs between a writer's pre-reads and its transaction.
    const hook = backupHooks[reason];
    delete backupHooks[reason];
    if (hook) await hook();
  }),
}));
// The Swiss engine (bbpPairings / JaVaFo binaries) is not needed for a race
// on the round's rows: pair the pairable players in starting-rank order.
vi.mock("@/lib/pairing/round-generation/swiss-engine-run", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/pairing/round-generation/swiss-engine-run")>();
  return {
    ...actual,
    runSwissEngine: vi.fn(
      async (args: { allPlayers: readonly { id: string }[]; pairablePlayerIds: ReadonlySet<string> }) => {
        const ids = args.allPlayers.map((p) => p.id).filter((pid) => args.pairablePlayerIds.has(pid));
        const pairings = [];
        for (let i = 0; i + 1 < ids.length; i += 2) pairings.push({ white: ids[i], black: ids[i + 1] });
        return {
          ok: true,
          output: { pairings, byes: ids.length % 2 ? [{ player: ids[ids.length - 1] }] : [] },
        };
      },
    ),
  };
});
// The team Swiss engine likewise: pair the non-withdrawn teams in input order.
vi.mock("@/lib/pairing/engine", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/pairing/engine")>();
  return {
    ...actual,
    getPairingEngine: vi.fn(() => ({
      generatePairingsWithTrf: vi.fn(async (input: { players: readonly { id: string; withdrawn?: boolean }[] }) => {
        const ids = input.players.filter((p) => !p.withdrawn).map((p) => p.id);
        const pairings = [];
        for (let i = 0; i + 1 < ids.length; i += 2) pairings.push({ white: ids[i], black: ids[i + 1] });
        return { pairings, byes: ids.length % 2 ? [{ player: ids[ids.length - 1] }] : [] };
      }),
    })),
  };
});
vi.mock("@/lib/pairing/round-generation/notify", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/pairing/round-generation/notify")>()),
  fireRoundPublished: vi.fn(),
  fireRoundPublishedForList: vi.fn(),
  fireRoundPublishedEmail: vi.fn(),
}));
vi.mock("@/lib/images/service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/images/service")>()),
  deleteAllTournamentImages: vi.fn(async () => undefined),
}));
vi.mock("@/lib/rate-limit", () => ({
  consumeRateLimit: vi.fn(async () => ({ allowed: true, retryAfterMs: 0 })),
}));
vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn(async (args: { type: string }) => {
    audits.push(args.type);
    await hit(`audit:${args.type}`);
  }),
  userActor: vi.fn(() => ({ kind: "USER", userId: raceUser.id })),
  portalActor: vi.fn(() => ({ kind: "PORTAL", emailHash: "x" })),
}));

/** Hoisted state the mock factories read. */
const raceUser = { id: "" };
const portal = { email: "" };
const audits: string[] = [];
const backupHooks: Record<string, () => Promise<unknown>> = {};
/**
 * One-shot hook between the PATCH's pre-transaction reads (see the db mock):
 * after the round row is read and before its games / team matches are.
 */
const preReadHook: { fn?: () => Promise<unknown> } = {};

/** Rendezvous of two transactions at the enabled points. */
type Point =
  | "games"
  | "boards"
  | "stamp"
  | "koMerge"
  | "dupCheck"
  | "discardPending"
  | "startTournament"
  | "moveHost"
  | "convertLocked"
  | "appendStage"
  | "moveRecheck"
  | "genDiscardPending"
  | "genPairing"
  | "tournamentLock"
  | "tournamentDelete"
  | "resyncDelete"
  | "seedPark"
  | `audit:${string}`;
const gate = {
  points: new Set<Point>(),
  arrived: 0,
  waiters: [] as Array<() => void>,
  firstArrival: Promise.resolve(),
  resolveFirst: () => {},
};
const RENDEZVOUS_TIMEOUT_MS = 500;
/** Manual seeding of 4 players parks them at 104 + i + 1: the second park write. */
const SEED_PARK_SECOND = 106;

function resetGate(points: Point[]) {
  gate.points = new Set(points);
  gate.arrived = 0;
  gate.waiters = [];
  gate.firstArrival = new Promise<void>((resolve) => {
    gate.resolveFirst = resolve;
  });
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
    setTimeout(resolve, RENDEZVOUS_TIMEOUT_MS);
  });
}

type AnyArgs =
  | { where?: Record<string, unknown>; data?: Record<string, unknown>; select?: Record<string, unknown> }
  | undefined;

/** The rendezvous point a transaction-client call reaches, if any. */
function pointOf(model: string, method: string, args: AnyArgs): Point | null {
  const where = args?.where ?? {};
  const keys = Object.keys(where);
  if (model === "pairing" && method === "findMany" && keys.length === 1 && keys[0] === "roundId") {
    return "games";
  }
  if (model === "boardPairing" && method === "findMany" && keys.length === 1 && keys[0] === "teamPairing") {
    return "boards";
  }
  if (model === "round" && method === "updateMany") return "stamp";
  // A conversion after rounds were played re-reading the rounds under the
  // lock of every round (its select carries the WAM phase).
  if (model === "round" && method === "findMany" && args?.select && "wamPhase" in args.select) {
    return "convertLocked";
  }
  // A conversion appending a knockout stage (it holds the Tournament row).
  if (model === "stage" && method === "create") return "appendStage";
  if (model === "resultSubmission" && method === "findFirst") return "dupCheck";
  // The type conversion discarding the PENDING placeholders (no roundNumber).
  if (model === "round" && method === "deleteMany" && where.status === "PENDING" && !("roundNumber" in where)) {
    return "discardPending";
  }
  // The player move's "source not started" re-check under its round locks.
  if (
    model === "round" &&
    method === "count" &&
    JSON.stringify(where.status) === JSON.stringify({ not: "PENDING" })
  ) {
    return "moveRecheck";
  }
  // Swiss-team generation discarding the PENDING placeholder of its round.
  if (model === "round" && method === "deleteMany" && where.status === "PENDING" && "roundNumber" in where) {
    return "genDiscardPending";
  }
  // The player move clearing the source's round-robin host (not the type
  // conversion, whose update also carries `type`).
  if (
    model === "tournament" &&
    method === "update" &&
    args?.data &&
    "rrHostPlayerId" in args.data &&
    args.data.rrHostPlayerId === null &&
    !("type" in args.data)
  ) {
    return "moveHost";
  }
  // Round generation moving the tournament SETUP → IN_PROGRESS.
  if (model === "tournament" && method === "update" && args?.data?.status === "IN_PROGRESS") {
    return "startTournament";
  }
  // Generation inserting the pairings of its new round (one batched
  // `createMany` since 436ab2de, FINDING-19; it was one `create` per pairing,
  // and the gate waited for a call that no longer comes).
  if (model === "pairing" && (method === "create" || method === "createMany")) return "genPairing";
  // The tournament DELETE's delete, after its tournament-wide locks.
  if (model === "tournament" && method === "deleteMany") return "tournamentDelete";
  // The TRF re-sync deleting the tournament's pairings (after its locks).
  if (model === "pairing" && method === "deleteMany" && "round" in where) return "resyncDelete";
  // Manual seeding parking its second player (the first one already written).
  if (model === "player" && method === "update" && args?.data?.startingRank === SEED_PARK_SECOND) return "seedPark";
  if (model === "round" && method === "update" && args?.data && "koManualResolutions" in args.data) {
    return "koMerge";
  }
  return null;
}

vi.mock("@/lib/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/db")>();
  const HOOKED = new Set(["pairing", "boardPairing", "round", "resultSubmission", "tournament", "stage", "player"]);
  const wrapTx = (tx: object) =>
    new Proxy(tx, {
      get(target, model, receiver) {
        const delegate = Reflect.get(target, model, receiver);
        // `lockTournamentRow` (the rounds DELETE's Tournament step, after
        // its round lock): the "tournamentLock" point.
        if (model === "$queryRaw") {
          return async (strings: TemplateStringsArray, ...values: unknown[]) => {
            if (strings.join("?").trim() === 'SELECT "type" FROM "Tournament" WHERE "id" = ? FOR NO KEY UPDATE') {
              await hit("tournamentLock");
            }
            return (delegate as (s: TemplateStringsArray, ...v: unknown[]) => unknown).call(target, strings, ...values);
          };
        }
        if (typeof model !== "string" || !HOOKED.has(model)) {
          return typeof delegate === "function" ? delegate.bind(target) : delegate;
        }
        return new Proxy(delegate as object, {
          get(d, method) {
            const fn = Reflect.get(d, method) as unknown;
            if (typeof fn !== "function" || typeof method !== "string") return fn;
            return async (args: AnyArgs) => {
              const point = pointOf(model, method, args);
              if (point) await hit(point);
              return (fn as (a: AnyArgs) => unknown).call(d, args);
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
            ? target.$transaction(
                (tx) => (arg as (t: unknown) => unknown)(wrapTx(tx)) as Promise<unknown>,
                opts as never,
              )
            : target.$transaction(arg as never, opts as never);
      }
      // The PATCH's reads before its round lock, outside a transaction.
      // `round.findUnique({ include: { pairings: true } })` is two statements
      // in Prisma (no relationJoins: the Round SELECT, then the Pairing
      // SELECT; checked in Postgres' statement log): run as such here, with
      // the one-shot hook between them. The team paths read their matches
      // with a separate `teamPairing.findMany` after the round: the hook runs
      // before it.
      if (preReadHook.fn && (prop === "round" || prop === "teamPairing")) {
        const delegate = Reflect.get(target, prop) as object;
        const takeHook = async () => {
          const fn = preReadHook.fn;
          preReadHook.fn = undefined;
          if (fn) await fn();
        };
        return new Proxy(delegate, {
          get(d, method) {
            const fn = Reflect.get(d, method) as unknown;
            if (typeof fn !== "function") return fn;
            if (prop === "round" && method === "findUnique") {
              return async (args: { include?: { pairings?: boolean } } & Record<string, unknown>) => {
                if (!args?.include?.pairings) return (fn as (a: unknown) => Promise<unknown>).call(d, args);
                const { include: _include, ...roundOnly } = args;
                void _include;
                const roundRow = (await (fn as (a: unknown) => Promise<unknown>).call(d, roundOnly)) as { id: string } | null;
                await takeHook();
                if (!roundRow) return null;
                const pairings = await target.pairing.findMany({ where: { roundId: roundRow.id } });
                return { ...roundRow, pairings };
              };
            }
            if (prop === "teamPairing" && method === "findMany") {
              return async (args: unknown) => {
                await takeHook();
                return (fn as (a: unknown) => Promise<unknown>).call(d, args);
              };
            }
            return (fn as (a: unknown) => Promise<unknown>).bind(d);
          },
        });
      }
      const v = Reflect.get(target, prop);
      return typeof v === "function" ? v.bind(target) : v;
    },
  });
  return { ...actual, db };
});

import { db } from "@/lib/db";
import { PATCH } from "../route";
import { PATCH as decideSubmission } from "@/app/api/tournaments/[id]/result-submissions/[submissionId]/route";
import { PATCH as resolveDisputeRoute } from "@/app/api/tournaments/[id]/disputes/[disputeId]/route";
import { POST as portalSubmitRoute } from "@/app/api/public/tournaments/[slugOrId]/results/route";
import { POST as portalConfirmRoute } from "@/app/api/public/tournaments/[slugOrId]/results/confirm/route";
import { POST as kioskSubmitRoute } from "@/app/api/public/tournaments/[slugOrId]/kiosk/submit-result/route";
import { POST as swapColorsRoute } from "../pairings/swap-colors/route";
import { PATCH as editPairingsRoute } from "../pairings/route";
import { PATCH as editTeamPairingsRoute } from "../team-pairings/route";
import { POST as resolveTiedMatchRoute } from "../resolve-tied-match/route";
import { POST as regenerateRoute } from "../regenerate/route";
import { POST as generateRoundRoute } from "../../route";
import { PUT as tournamentPutRoute } from "@/app/api/tournaments/[id]/route";
import { DELETE as deleteRoundRoute } from "../route";
import { POST as restoreRoute } from "@/app/api/tournaments/[id]/restore/route";
import { POST as movePlayersRoute } from "@/app/api/tournaments/[id]/players/move/route";
import { DELETE as deletePlayerRoute, PATCH as patchPlayerRoute } from "@/app/api/tournaments/[id]/players/[playerId]/route";
import { DELETE as deleteAllPlayersRoute } from "@/app/api/tournaments/[id]/players/route";
import { POST as resortRoute } from "@/app/api/tournaments/[id]/players/resort/route";
import { POST as resetRoute } from "@/app/api/tournaments/[id]/reset/route";
import { DELETE as deleteTournamentRoute } from "@/app/api/tournaments/[id]/route";
import { PATCH as seedingRoute } from "@/app/api/tournaments/[id]/players/seeding/route";
import { DELETE as deleteTeamRoute, PATCH as patchTeamRoute } from "@/app/api/tournaments/[id]/teams/[teamId]/route";
import { refreshTrfImportInput } from "@/lib/ingest/persist";
import { tournamentDefaults } from "@/lib/validations/tournament";
import { buildBackupJson } from "@/lib/backup";
import type { GameResult, RoundStatus } from "@/generated/prisma/client";

const haveDb = Boolean(process.env.DATABASE_URL);
const RUN = `zz-result-race-${Date.now()}`;
const WHITE_EMAIL = `${RUN}-white@example.invalid`;
const BLACK_EMAIL = `${RUN}-black@example.invalid`;
const tournamentIds: string[] = [];

type Res = { status: number; body: unknown };
const req = (body: unknown) => ({ json: () => Promise.resolve(body) }) as Request;
const call = (p: Promise<unknown>) => p as Promise<Res>;

function patch(tournamentId: string, roundNumber: number, body: unknown) {
  return call(
    PATCH(req(body), {
      params: Promise.resolve({ id: tournamentId, roundNumber: String(roundNumber) }),
    }),
  );
}
const decide = (tournamentId: string, submissionId: string, body: unknown) =>
  call(decideSubmission(req(body), { params: Promise.resolve({ id: tournamentId, submissionId }) }));
const resolveDispute = (tournamentId: string, disputeId: string, body: unknown) =>
  call(resolveDisputeRoute(req(body), { params: Promise.resolve({ id: tournamentId, disputeId }) }));
const portalSubmit = (tournamentId: string, body: unknown) =>
  call(portalSubmitRoute(req(body), { params: Promise.resolve({ slugOrId: tournamentId }) }));
const portalConfirm = (tournamentId: string, body: unknown) =>
  call(portalConfirmRoute(req(body), { params: Promise.resolve({ slugOrId: tournamentId }) }));
const kioskSubmit = (tournamentId: string, body: unknown) =>
  call(
    kioskSubmitRoute(
      { json: () => Promise.resolve(body), headers: new Headers({ "x-forwarded-for": "203.0.113.7" }) } as Request,
      { params: Promise.resolve({ slugOrId: tournamentId }) },
    ),
  );
const roundParams = (tournamentId: string) =>
  ({ params: Promise.resolve({ id: tournamentId, roundNumber: "1" }) }) as const;
const swapColors = (tournamentId: string, body: unknown) =>
  call(swapColorsRoute(req(body), roundParams(tournamentId)));
const editPairings = (tournamentId: string, body: unknown) =>
  call(editPairingsRoute(req(body), roundParams(tournamentId)));
const editTeamPairings = (tournamentId: string, body: unknown) =>
  call(editTeamPairingsRoute(req(body), roundParams(tournamentId)));
const generateManualRound = (tournamentId: string) =>
  call(
    generateRoundRoute(
      new Request(`http://localhost/api/tournaments/${tournamentId}/rounds?manual=1&force=1`, { method: "POST" }),
      { params: Promise.resolve({ id: tournamentId }) },
    ),
  );
const generateRound = (tournamentId: string) =>
  call(
    generateRoundRoute(
      new Request(`http://localhost/api/tournaments/${tournamentId}/rounds?force=1`, { method: "POST" }),
      { params: Promise.resolve({ id: tournamentId }) },
    ),
  );
const convertType = (tournamentId: string, targetType: string) =>
  call(
    tournamentPutRoute(req({ action: "convertType", targetType }), { params: Promise.resolve({ id: tournamentId }) }),
  );
const convertWith = (tournamentId: string, body: Record<string, unknown>) =>
  call(
    tournamentPutRoute(req({ action: "convertType", ...body }), { params: Promise.resolve({ id: tournamentId }) }),
  );
const regenerate = (tournamentId: string, body: unknown) =>
  call(
    regenerateRoute(
      { text: () => Promise.resolve(JSON.stringify(body)) } as Request,
      roundParams(tournamentId),
    ),
  );
const resolveTiedMatch = (tournamentId: string, body: unknown) =>
  call(resolveTiedMatchRoute(req(body), roundParams(tournamentId)));
const deleteRound = (tournamentId: string) => call(deleteRoundRoute(req({}), roundParams(tournamentId)));
const restore = (tournamentId: string, backup: unknown) =>
  call(restoreRoute(req(backup), { params: Promise.resolve({ id: tournamentId }) }));
const movePlayers = (sourceId: string, body: unknown) =>
  call(movePlayersRoute(req(body), { params: Promise.resolve({ id: sourceId }) }));

const deletePlayer = (tournamentId: string, playerId: string) =>
  call(deletePlayerRoute(req({}), { params: Promise.resolve({ id: tournamentId, playerId }) }));
const deleteAllPlayers = (tournamentId: string) =>
  call(deleteAllPlayersRoute(req({}), { params: Promise.resolve({ id: tournamentId }) }));
const resort = (tournamentId: string, body: unknown) =>
  call(resortRoute(req(body), { params: Promise.resolve({ id: tournamentId }) }));
const resetTournament = (tournamentId: string, publicSlug: string) =>
  call(resetRoute(req({ confirmSlug: publicSlug }), { params: Promise.resolve({ id: tournamentId }) }));
const deleteTournament = (tournamentId: string, publicSlug: string) =>
  call(
    deleteTournamentRoute(
      new Request(`http://localhost/api/tournaments/${tournamentId}?confirmSlug=${publicSlug}`, { method: "DELETE" }),
      { params: Promise.resolve({ id: tournamentId }) },
    ),
  );
const seed = (tournamentId: string, playerIds: string[]) =>
  call(seedingRoute(req({ playerIds }), { params: Promise.resolve({ id: tournamentId }) }));
const deleteTeam = (tournamentId: string, teamId: string) =>
  call(deleteTeamRoute(req({}), { params: Promise.resolve({ id: tournamentId, teamId }) }));
/** Resolves once the first transaction reached its point, or after `ms` (a writer without the point). */
const firstArrivalOr = (ms: number) => Promise.race([gate.firstArrival, new Promise<void>((r) => setTimeout(r, ms))]);
const deleteRoundN = (tournamentId: string, roundNumber: number) =>
  call(deleteRoundRoute(req({}), { params: Promise.resolve({ id: tournamentId, roundNumber: String(roundNumber) }) }));

const eventIds: string[] = [];

async function createTournament(
  type: "SWISS" | "KNOCKOUT" | "SWISS_TEAM" | "ROUND_ROBIN" | "RR_TEAM" | "KNOCKOUT_TEAM",
  extra: Record<string, unknown> = {},
) {
  const n = tournamentIds.length;
  const t = await db.tournament.create({
    data: {
      name: `${RUN} ${type} ${n}`,
      publicSlug: `${RUN}-${type.toLowerCase()}-${n}`,
      type,
      status: "IN_PROGRESS",
      rounds: 3,
      createdById: raceUser.id,
      ...extra,
    },
  });
  tournamentIds.push(t.id);
  return t;
}

/** Players P1..Pn; the first half carry WHITE_EMAIL, the rest BLACK_EMAIL (portal cases). */
async function createPlayers(tournamentId: string, count: number) {
  const players = [];
  for (let i = 0; i < count; i++) {
    players.push(
      await db.player.create({
        data: {
          tournamentId,
          name: `P${i + 1}`,
          startingRank: i + 1,
          email: i < count / 2 ? WHITE_EMAIL : BLACK_EMAIL,
        },
      }),
    );
  }
  return players;
}

/**
 * An individual round with two games: g1 = P1 (white) – P4, g2 = P2 (white) –
 * P3. Both NOT_PLAYED unless `results` says otherwise.
 */
async function individualRound(
  type: "SWISS" | "KNOCKOUT",
  opts: {
    status?: RoundStatus;
    results?: [GameResult, GameResult];
    tournament?: Record<string, unknown>;
  } = {},
) {
  const tournament = await createTournament(type, {
    ...(type === "KNOCKOUT" ? { koGamesPerMatch: 1 } : {}),
    ...opts.tournament,
  });
  const [a, b, c, d] = await createPlayers(tournament.id, 4);
  const round = await db.round.create({
    data: { tournamentId: tournament.id, roundNumber: 1, status: opts.status ?? "PAIRED" },
  });
  const ko = type === "KNOCKOUT";
  const p1 = await db.pairing.create({
    data: {
      roundId: round.id,
      boardNumber: 1,
      whitePlayerId: a.id,
      blackPlayerId: d.id,
      result: opts.results?.[0] ?? "NOT_PLAYED",
      ...(ko ? { koBracketSlot: 1, koMatchNumber: 1 } : {}),
    },
  });
  const p2 = await db.pairing.create({
    data: {
      roundId: round.id,
      boardNumber: 2,
      whitePlayerId: b.id,
      blackPlayerId: c.id,
      result: opts.results?.[1] ?? "NOT_PLAYED",
      ...(ko ? { koBracketSlot: 2, koMatchNumber: 1 } : {}),
    },
  });
  return { tournament, round, p1, p2, players: { a, b, c, d } };
}

/** A SWISS_TEAM round: two team matches × two boards, all NOT_PLAYED. */
async function teamRound() {
  const tournament = await createTournament("SWISS_TEAM", { boardCount: 2 });
  const players = await createPlayers(tournament.id, 8);
  const teams = [];
  for (let i = 0; i < 4; i++) {
    const team = await db.team.create({
      data: { tournamentId: tournament.id, name: `T${i + 1}`, startingRank: i + 1 },
    });
    for (let b = 0; b < 2; b++) {
      await db.teamMember.create({
        data: { teamId: team.id, playerId: players[i * 2 + b].id, boardNumber: b + 1 },
      });
    }
    teams.push(team);
  }
  const round = await db.round.create({
    data: { tournamentId: tournament.id, roundNumber: 1, status: "PAIRED" },
  });
  const boardsByMatch: string[][] = [];
  const whiteByBoard = new Map<string, string>();
  for (const [home, away] of [
    [0, 3],
    [1, 2],
  ]) {
    const tp = await db.teamPairing.create({
      data: { roundId: round.id, homeTeamId: teams[home].id, awayTeamId: teams[away].id, matchNumber: home + 1 },
    });
    const ids: string[] = [];
    for (let b = 0; b < 2; b++) {
      const bp = await db.boardPairing.create({
        data: {
          teamPairingId: tp.id,
          boardNumber: b + 1,
          whitePlayerId: players[home * 2 + b].id,
          blackPlayerId: players[away * 2 + b].id,
        },
      });
      ids.push(bp.id);
      whiteByBoard.set(bp.id, players[home * 2 + b].id);
    }
    boardsByMatch.push(ids);
  }
  return { tournament, round, boardsByMatch, whiteByBoard, players };
}

const roundStatus = async (roundId: string) =>
  (await db.round.findUniqueOrThrow({ where: { id: roundId } })).status;
const results = async (roundId: string) =>
  (await db.pairing.findMany({ where: { roundId }, orderBy: { boardNumber: "asc" } })).map((p) => p.result);

describe.skipIf(!haveDb)("concurrent writers on one round (real DB)", () => {
  beforeAll(async () => {
    const user = await db.user.create({
      data: { email: `${RUN}@example.invalid`, name: RUN },
    });
    raceUser.id = user.id;
  });

  afterAll(async () => {
    if (tournamentIds.length > 0) {
      // Rounds first: TeamPairing → Team is not a cascading relation.
      await db.round.deleteMany({ where: { tournamentId: { in: tournamentIds } } });
      await db.tournament.deleteMany({ where: { id: { in: tournamentIds } } });
    }
    if (eventIds.length > 0) await db.event.deleteMany({ where: { id: { in: eventIds } } });
    if (raceUser.id) await db.user.delete({ where: { id: raceUser.id } });
    await db.$disconnect();
  });

  beforeEach(() => {
    resetGate(["games", "boards"]);
    audits.length = 0;
    portal.email = "";
    for (const k of Object.keys(backupHooks)) delete backupHooks[k];
  });

  test.each(["SWISS", "KNOCKOUT"] as const)(
    "%s: two overlapping PATCHes for the two games complete the round",
    async (type) => {
      const { tournament, round, p1, p2 } = await individualRound(type);

      const [r1, r2] = await Promise.all([
        patch(tournament.id, 1, { results: [{ pairingId: p1.id, result: "WHITE_WIN" }] }),
        patch(tournament.id, 1, { results: [{ pairingId: p2.id, result: "BLACK_WIN" }] }),
      ]);
      expect([r1.status, r2.status]).toEqual([200, 200]);

      expect((await results(round.id)).every((r) => r !== "NOT_PLAYED")).toBe(true);
      expect(await roundStatus(round.id)).toBe("COMPLETED");
    },
  );

  test("SWISS_TEAM: two overlapping board-result PATCHes for the two matches complete the round", async () => {
    const { tournament, round, boardsByMatch } = await teamRound();

    const [r1, r2] = await Promise.all(
      boardsByMatch.map((ids) =>
        patch(tournament.id, 1, {
          boardResults: ids.map((boardPairingId) => ({ boardPairingId, result: "DRAW" })),
        }),
      ),
    );
    expect([r1.status, r2.status]).toEqual([200, 200]);

    expect(await roundStatus(round.id)).toBe("COMPLETED");
  });

  // S2: the COMPLETED guard and the status rule decide on the status read
  // under the lock. A completes the round while B (which read IN_PROGRESS
  // before its transaction) waits; B must get the guard's 400, not write an
  // open game into the COMPLETED round.
  test("SWISS: a PATCH that waited while another completed the round answers 400 and writes nothing", async () => {
    const { tournament, round, p1, p2 } = await individualRound("SWISS", {
      status: "IN_PROGRESS",
      results: ["WHITE_WIN", "NOT_PLAYED"],
    });

    const a = patch(tournament.id, 1, { results: [{ pairingId: p2.id, result: "DRAW" }] });
    await gate.firstArrival; // A holds the round lock, its write not yet committed
    const b = patch(tournament.id, 1, { results: [{ pairingId: p1.id, result: "NOT_PLAYED" }] });
    const [ra, rb] = await Promise.all([a, b]);

    expect(ra.status).toBe(200);
    expect(rb).toEqual({ status: 400, body: { error: "roundAlreadyCompleted" } });
    expect(await results(round.id)).toEqual(["WHITE_WIN", "DRAW"]);
    expect(await roundStatus(round.id)).toBe("COMPLETED");
  });

  // forceComplete (stuck-round recovery) is a result writer like any other:
  // round lock first, the open games re-read under it. Both orders against a
  // result entry on one of the open games.
  const FORCE = { action: "forceComplete", acknowledge: ["FORCE_COMPLETE_ROUND"] };

  test.each(["SWISS", "KNOCKOUT"] as const)(
    "%s forceComplete: a result entered first is kept, only the other open game is forced",
    async (type) => {
      const { tournament, round, p1 } = await individualRound(type, { status: "IN_PROGRESS" });

      const entry = patch(tournament.id, 1, { results: [{ pairingId: p1.id, result: "WHITE_WIN" }] });
      await gate.firstArrival; // the entry holds the round lock, its write not yet committed
      const force = patch(tournament.id, 1, FORCE);
      const [re, rf] = await Promise.all([entry, force]);

      expect(re.status).toBe(200);
      expect(rf.status).toBe(200);
      expect(await results(round.id)).toEqual(["WHITE_WIN", "DOUBLE_FORFEIT"]);
      expect(await roundStatus(round.id)).toBe("COMPLETED");
      expect(audits.filter((a) => a === "ROUND_STATUS_FORCED")).toHaveLength(1);
    },
  );

  test("SWISS forceComplete first: the waiting result entry answers 400 on the completed round", async () => {
    const { tournament, round, p1 } = await individualRound("SWISS", { status: "IN_PROGRESS" });

    const force = patch(tournament.id, 1, FORCE);
    await gate.firstArrival; // forceComplete holds the round lock
    const entry = patch(tournament.id, 1, { results: [{ pairingId: p1.id, result: "WHITE_WIN" }] });
    const [rf, re] = await Promise.all([force, entry]);

    expect(rf.status).toBe(200);
    expect(re).toEqual({ status: 400, body: { error: "roundAlreadyCompleted" } });
    expect(await results(round.id)).toEqual(["DOUBLE_FORFEIT", "DOUBLE_FORFEIT"]);
    expect(await roundStatus(round.id)).toBe("COMPLETED");
  });

  test("SWISS_TEAM forceComplete vs a board result on the same round: every board decided once", async () => {
    const { tournament, round, boardsByMatch } = await teamRound();

    const entry = patch(tournament.id, 1, {
      boardResults: boardsByMatch[0].map((boardPairingId) => ({ boardPairingId, result: "DRAW" })),
    });
    await gate.firstArrival;
    const force = patch(tournament.id, 1, FORCE);
    const [re, rf] = await Promise.all([entry, force]);

    expect([re.status, rf.status]).toEqual([200, 200]);
    const boards = await db.boardPairing.findMany({
      where: { teamPairing: { roundId: round.id } },
      select: { id: true, result: true },
    });
    const byId = new Map(boards.map((b) => [b.id, b.result]));
    expect(boardsByMatch[0].map((id) => byId.get(id))).toEqual(["DRAW", "DRAW"]);
    expect(boardsByMatch[1].map((id) => byId.get(id))).toEqual(["DOUBLE_FORFEIT", "DOUBLE_FORFEIT"]);
    expect(await roundStatus(round.id)).toBe("COMPLETED");
  });

  test("submission approval: two approvals for the two games of a round complete it", async () => {
    const { tournament, round, p1, p2, players } = await individualRound("SWISS");
    const s1 = await db.resultSubmission.create({
      data: { pairingId: p1.id, claimedResult: "WHITE_WIN", submittedByEmail: WHITE_EMAIL, submittedForPlayerId: players.a.id },
    });
    const s2 = await db.resultSubmission.create({
      data: { pairingId: p2.id, claimedResult: "BLACK_WIN", submittedByEmail: WHITE_EMAIL, submittedForPlayerId: players.b.id },
    });

    const [r1, r2] = await Promise.all([
      decide(tournament.id, s1.id, { action: "APPROVE" }),
      decide(tournament.id, s2.id, { action: "APPROVE" }),
    ]);

    expect([r1.status, r2.status]).toEqual([200, 200]);
    expect(await results(round.id)).toEqual(["WHITE_WIN", "BLACK_WIN"]);
    expect(await roundStatus(round.id)).toBe("COMPLETED");
  });

  test("submission approval: the same submission decided twice at once → one decision, one 409", async () => {
    const { tournament, round, p1, players } = await individualRound("SWISS");
    const s1 = await db.resultSubmission.create({
      data: { pairingId: p1.id, claimedResult: "WHITE_WIN", submittedByEmail: WHITE_EMAIL, submittedForPlayerId: players.a.id },
    });

    const responses = await Promise.all([
      decide(tournament.id, s1.id, { action: "APPROVE" }),
      decide(tournament.id, s1.id, { action: "OVERRIDE", result: "DRAW" }),
    ]);

    expect(responses.map((r) => r.status).sort()).toEqual([200, 409]);
    const winner = responses.find((r) => r.status === 200)!.body as { result: string };
    expect((await results(round.id))[0]).toBe(winner.result);
    expect(audits.filter((t) => t === "RESULT_SUBMISSION_DECIDED" || t === "RESULT_OVERRIDDEN")).toHaveLength(1);
  });

  // An individual dispute writes no round status itself; it must still
  // serialize with a writer that does, so that writer's status sees it.
  test("dispute (individual game) resolved while a PATCH enters the other game: the PATCH's status sees it", async () => {
    resetGate(["audit:DISPUTE_RESOLVED", "games"]);
    const { tournament, round, p1, p2, players } = await individualRound("SWISS");
    const dispute = await db.resultDispute.create({
      data: { pairingId: p1.id, raisedByPlayerId: players.a.id, claimedResult: "DRAW", reason: "r" },
    });

    const d = resolveDispute(tournament.id, dispute.id, {
      status: "RESOLVED",
      resolution: "agreed draw",
      finalResult: "DRAW",
    });
    await gate.firstArrival; // the dispute holds the round lock, result written
    const p = patch(tournament.id, 1, { results: [{ pairingId: p2.id, result: "WHITE_WIN" }] });
    const [rd, rp] = await Promise.all([d, p]);

    expect([rd.status, rp.status]).toEqual([200, 200]);
    expect(await results(round.id)).toEqual(["DRAW", "WHITE_WIN"]);
    expect(await roundStatus(round.id)).toBe("COMPLETED");
  });

  test("dispute (team board) and a board-result PATCH on the other match complete the round", async () => {
    const { tournament, round, boardsByMatch, whiteByBoard } = await teamRound();
    const [[m1b1, m1b2], match2] = boardsByMatch;
    await db.boardPairing.update({ where: { id: m1b1 }, data: { result: "DRAW" } });
    const dispute = await db.resultDispute.create({
      data: { boardPairingId: m1b2, raisedByPlayerId: whiteByBoard.get(m1b2)!, claimedResult: "WHITE_WIN", reason: "r" },
    });

    const [rd, rp] = await Promise.all([
      resolveDispute(tournament.id, dispute.id, { status: "RESOLVED", resolution: "r", finalResult: "WHITE_WIN" }),
      patch(tournament.id, 1, {
        boardResults: match2.map((boardPairingId) => ({ boardPairingId, result: "DRAW" })),
      }),
    ]);

    expect([rd.status, rp.status]).toEqual([200, 200]);
    expect(await roundStatus(round.id)).toBe("COMPLETED");
  });

  test("portal DIRECT_SUBMIT: two players submit the two games at once → the round completes", async () => {
    const { tournament, round, p1, p2, players } = await individualRound("SWISS", {
      tournament: { visibility: "PUBLISHED", resultEntryMode: "DIRECT_SUBMIT" },
    });
    portal.email = WHITE_EMAIL;

    const [r1, r2] = await Promise.all([
      portalSubmit(tournament.id, { pairingId: p1.id, claimedResult: "WHITE_WIN", playerId: players.a.id }),
      portalSubmit(tournament.id, { pairingId: p2.id, claimedResult: "DRAW", playerId: players.b.id }),
    ]);

    expect([r1.status, r2.status]).toEqual([201, 201]);
    expect(await results(round.id)).toEqual(["WHITE_WIN", "DRAW"]);
    expect(await roundStatus(round.id)).toBe("COMPLETED");
  });

  test("portal BOTH_CONFIRM: two opponents confirm the two games at once → the round completes", async () => {
    const { tournament, round, p1, p2, players } = await individualRound("SWISS", {
      tournament: { visibility: "PUBLISHED", resultEntryMode: "BOTH_CONFIRM" },
    });
    const s1 = await db.resultSubmission.create({
      data: { pairingId: p1.id, claimedResult: "WHITE_WIN", submittedByEmail: WHITE_EMAIL, submittedForPlayerId: players.a.id },
    });
    const s2 = await db.resultSubmission.create({
      data: { pairingId: p2.id, claimedResult: "DRAW", submittedByEmail: WHITE_EMAIL, submittedForPlayerId: players.b.id },
    });
    portal.email = BLACK_EMAIL;

    const [r1, r2] = await Promise.all([
      portalConfirm(tournament.id, { resultSubmissionId: s1.id }),
      portalConfirm(tournament.id, { resultSubmissionId: s2.id }),
    ]);

    expect([r1.status, r2.status]).toEqual([200, 200]);
    expect(await results(round.id)).toEqual(["WHITE_WIN", "DRAW"]);
    expect(await roundStatus(round.id)).toBe("COMPLETED");
  });

  // S1: the swap read game 1 as NOT_PLAYED before its transaction; the
  // result committed while it waited must be mirrored, not overwritten.
  test("colour swap waiting on a result PATCH for the same game mirrors the committed result", async () => {
    const { tournament, p1, players } = await individualRound("SWISS");

    const p = patch(tournament.id, 1, { results: [{ pairingId: p1.id, result: "WHITE_WIN" }] });
    await gate.firstArrival; // the PATCH holds the round lock, WHITE_WIN not committed yet
    const s = swapColors(tournament.id, { pairingIds: [p1.id] });
    const [rp, rs] = await Promise.all([p, s]);

    expect([rp.status, rs.status]).toEqual([200, 200]);
    const game = await db.pairing.findUniqueOrThrow({ where: { id: p1.id } });
    expect(game).toMatchObject({
      whitePlayerId: players.d.id,
      blackPlayerId: players.a.id,
      result: "BLACK_WIN",
    });
  });

  // S5: two tied slots resolved at once — both picks survive.
  test("KNOCKOUT: two tied matches resolved at once keep both picks", async () => {
    resetGate(["koMerge"]);
    const { tournament, round, players } = await individualRound("KNOCKOUT", {
      status: "COMPLETED",
      results: ["DRAW", "DRAW"],
    });

    const [r1, r2] = await Promise.all([
      resolveTiedMatch(tournament.id, { slotNumber: 1, winnerId: players.a.id }),
      resolveTiedMatch(tournament.id, { slotNumber: 2, winnerId: players.c.id }),
    ]);

    expect([r1.status, r2.status]).toEqual([200, 200]);
    const stored = (await db.round.findUniqueOrThrow({ where: { id: round.id } }))
      .koManualResolutions as Array<{ slotNumber: number; winnerId: string }>;
    expect([...stored].sort((x, y) => x.slotNumber - y.slotNumber)).toEqual([
      { slotNumber: 1, winnerId: players.a.id },
      { slotNumber: 2, winnerId: players.c.id },
    ]);
  });

  // S3(a): the manual pairing edit wrote game 1 and then stamped the
  // Chess960 ROUND position (round row) while a result PATCH held the round
  // row and wanted game 1 — a deadlock Postgres resolves by aborting one
  // side (a 500). With the round locked first, the two serialize.
  test("manual pairing edit (Chess960 ROUND, SP unset) vs a result PATCH on the same game: no 5xx", async () => {
    resetGate(["stamp"]);
    const { tournament, round, p1, players } = await individualRound("SWISS", {
      tournament: { chess960: true, chess960Mode: "ROUND" },
    });

    const e = editPairings(tournament.id, {
      updates: [{ pairingId: p1.id, whitePlayerId: players.d.id, blackPlayerId: players.a.id, boardNumber: 1 }],
      deletions: [],
      additions: [],
    });
    await gate.firstArrival; // the edit is at the stamp, game 1 already rewritten
    const p = patch(tournament.id, 1, { results: [{ pairingId: p1.id, result: "WHITE_WIN" }] });
    const [re, rp] = await Promise.all([e, p]);

    expect(re.status).toBeLessThan(500);
    expect(rp.status).toBeLessThan(500);
    expect([re.status, rp.status]).toEqual([200, 200]);
    expect((await db.round.findUniqueOrThrow({ where: { id: round.id } })).chess960Sp).not.toBeNull();
  });

  // G1: the kiosk submit re-checked for a duplicate without the round lock,
  // so it and a portal submission for the same game could both pass their
  // re-check and leave two PENDING submissions for one game. Both creators
  // now take the round lock first; the second sees the first's row.
  test("kiosk submit and portal submit for the same game at once → one submission, one 409", async () => {
    resetGate(["dupCheck"]);
    const { tournament, p1, players } = await individualRound("SWISS", {
      tournament: { visibility: "PUBLISHED", resultEntryMode: "ARBITER_APPROVE" },
    });
    portal.email = WHITE_EMAIL;

    const responses = await Promise.all([
      kioskSubmit(tournament.id, { pairingId: p1.id, claimedResult: "WHITE_WIN", playerId: players.d.id }),
      portalSubmit(tournament.id, { pairingId: p1.id, claimedResult: "WHITE_WIN", playerId: players.a.id }),
    ]);

    expect(responses.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(responses.find((r) => r.status === 409)!.body).toEqual({ error: "submissionExists" });
    expect(await db.resultSubmission.count({ where: { pairingId: p1.id } })).toBe(1);
  });

  // G2a: two manual edits of the same PAIRED round. The second validated
  // against the pairings it read before the first committed, so both passed
  // the duplicate-player check and P5 ended up on two boards. Under the lock
  // the second re-reads the pairings: the bye row it deletes is gone → 400.
  test("two manual pairing edits at once → no player on two boards, the second answers 400", async () => {
    resetGate(["audit:PAIRING_EDITED_MANUALLY"]);
    const { tournament, round, p1, p2, players } = await individualRound("SWISS");
    const p5 = await db.player.create({
      data: { tournamentId: tournament.id, name: "P5", startingRank: 5 },
    });
    const bye = await db.pairing.create({
      data: { roundId: round.id, boardNumber: 3, whitePlayerId: p5.id, result: "BYE", isManual: true },
    });

    const a = editPairings(tournament.id, {
      updates: [{ pairingId: p1.id, whitePlayerId: players.a.id, blackPlayerId: p5.id, boardNumber: 1 }],
      deletions: [bye.id],
      additions: [],
    });
    await gate.firstArrival; // A holds the round lock, its edit not yet committed
    const b = editPairings(tournament.id, {
      updates: [{ pairingId: p2.id, whitePlayerId: players.b.id, blackPlayerId: p5.id, boardNumber: 2 }],
      deletions: [bye.id],
      additions: [],
    });
    const [ra, rb] = await Promise.all([a, b]);

    expect(ra.status).toBe(200);
    expect(rb.status).toBe(400);
    const seats = (await db.pairing.findMany({ where: { roundId: round.id } })).flatMap((p) =>
      [p.whitePlayerId, p.blackPlayerId].filter(Boolean),
    );
    expect(seats.filter((id) => id === p5.id)).toHaveLength(1);
  });

  // G2b: "pair the rest automatically" reads the kept boards before the
  // engine run (seconds) and rebuilt the round from that selection under
  // the lock. A manual edit committed in between left the round PAIRED, so
  // the rebuild seated P2 twice. Under the lock the pairings must still be
  // the ones the engine ran on; otherwise 409 and nothing written.
  test("keepPaired while a manual edit commits during the engine run → 409, nobody double-seated", async () => {
    resetGate([]); // ordered by the backup hook, no rendezvous
    const { tournament, round, p1, p2, players } = await individualRound("SWISS");
    await db.pairing.delete({ where: { id: p2.id } });
    const byeB = await db.pairing.create({
      data: { roundId: round.id, boardNumber: 2, whitePlayerId: players.b.id, result: "BYE", isManual: true },
    });
    await db.pairing.create({
      data: { roundId: round.id, boardNumber: 3, whitePlayerId: players.c.id, result: "BYE", isManual: true },
    });
    let edit: Res | undefined;
    // After the engine run, before the keepPaired transaction (its backup).
    backupHooks.PAIRING_REGENERATED = async () => {
      edit = await editPairings(tournament.id, {
        updates: [{ pairingId: p1.id, whitePlayerId: players.a.id, blackPlayerId: players.b.id, boardNumber: 1 }],
        deletions: [byeB.id],
        additions: [],
      });
    };

    const res = await regenerate(tournament.id, { keepPaired: true });

    expect(edit?.status).toBe(200);
    expect(res.status).toBe(409);
    const seats = (await db.pairing.findMany({ where: { roundId: round.id } })).flatMap((p) =>
      [p.whitePlayerId, p.blackPlayerId].filter(Boolean),
    );
    expect(new Set(seats).size).toBe(seats.length);
  });

  // G2c: two overlapping entries on ONE game. Both read NOT_PLAYED before
  // their transactions; both were audited RESULT_ENTERED from NOT_PLAYED
  // although the second overwrote the first — an override without backup
  // and without RESULT_OVERRIDDEN. Under the lock the second sees the first's
  // result: 409, the client reloads and retries through the override path.
  test("two overlapping result PATCHes on one game → the second answers 409, one RESULT_ENTERED", async () => {
    const { tournament, round, p1 } = await individualRound("SWISS");

    const a = patch(tournament.id, 1, { results: [{ pairingId: p1.id, result: "WHITE_WIN" }] });
    await gate.firstArrival; // A holds the round lock, WHITE_WIN not committed yet
    const b = patch(tournament.id, 1, { results: [{ pairingId: p1.id, result: "BLACK_WIN" }] });
    const [ra, rb] = await Promise.all([a, b]);

    expect(ra.status).toBe(200);
    expect(rb).toEqual({ status: 409, body: { error: "resultAlreadyEntered" } });
    expect((await results(round.id))[0]).toBe("WHITE_WIN");
    expect(audits.filter((t) => t.startsWith("RESULT_"))).toEqual(["RESULT_ENTERED"]);
  });

  // G3 (i): a type conversion (Tournament row, then DELETE of the PENDING
  // rounds) and Swiss generation reusing the round-1 PENDING placeholder
  // (round row, then Tournament row SETUP → IN_PROGRESS) locked in opposite
  // orders: Postgres aborted one of them (a 500). Both now take the round
  // first (conversion: lockTournamentRounds; generation: lockRound on the
  // placeholder) and meet there.
  test.each(["conversion first", "generation first"] as const)(
    "type change vs generating round 1 on a PENDING placeholder (%s): no 5xx",
    async (order) => {
      resetGate(["discardPending", "startTournament"]);
      const tournament = await createTournament("SWISS", { status: "SETUP" });
      await createPlayers(tournament.id, 4);
      const stage = await db.stage.create({
        data: { tournamentId: tournament.id, index: 0, name: "Main", pairingSystem: "SWISS", rounds: 3, config: {} },
      });
      await db.round.create({
        data: { tournamentId: tournament.id, roundNumber: 1, status: "PENDING", stageId: stage.id },
      });

      const first = order === "conversion first" ? () => convertType(tournament.id, "ROUND_ROBIN") : () => generateManualRound(tournament.id);
      const second = order === "conversion first" ? () => generateManualRound(tournament.id) : () => convertType(tournament.id, "ROUND_ROBIN");
      const a = first();
      await gate.firstArrival; // the first holds its locks, not yet committed
      const b = second();
      const [ra, rb] = await Promise.all([a, b]);

      expect(ra.status).toBeLessThan(300);
      expect(rb.status).toBeGreaterThanOrEqual(400);
      expect(rb.status).toBeLessThan(500);
      const rounds = await db.round.findMany({ where: { tournamentId: tournament.id } });
      const after = await db.tournament.findUniqueOrThrow({ where: { id: tournament.id } });
      if (order === "conversion first") {
        expect(after.type).toBe("ROUND_ROBIN");
        expect(rounds).toEqual([]);
      } else {
        expect(after.type).toBe("SWISS");
        expect(rounds.map((r) => r.status)).toEqual(["PAIRED"]);
      }
    },
  );

  // A round DELETE committed between the PATCH's pre-transaction reads: the
  // round row was read, its games / team matches were not there any more. The
  // pre-check then found every id "not in this round" and answered 400
  // pairingNotInRound (seen in e2e altbach-day/09-concurrency: DELETE 200,
  // result 400). The round is gone: 404 roundNotFound, the answer of the lock
  // (ROUND_GONE) and of the round read before it.
  test.each(["results (SWISS)", "board results (SWISS_TEAM)", "lineup edit (SWISS_TEAM)"] as const)(
    "%s: the round deleted between the PATCH's round read and its games read → 404 roundNotFound, not 400",
    async (kind) => {
      let tournamentId: string;
      let body: unknown;
      if (kind === "results (SWISS)") {
        const { tournament, p1 } = await individualRound("SWISS");
        tournamentId = tournament.id;
        body = { results: [{ pairingId: p1.id, result: "BLACK_WIN" }] };
      } else {
        const { tournament, boardsByMatch, players } = await teamRound();
        tournamentId = tournament.id;
        const [[m1b1, m1b2]] = boardsByMatch;
        body =
          kind === "board results (SWISS_TEAM)"
            ? { boardResults: [{ boardPairingId: m1b1, result: "WHITE_WIN" }] }
            : {
                boardPlayerUpdates: [
                  { boardPairingId: m1b1, whitePlayerId: players[1].id, blackPlayerId: players[7].id },
                  { boardPairingId: m1b2, whitePlayerId: players[0].id, blackPlayerId: players[6].id },
                ],
              };
      }
      let deleted: Res | undefined;
      preReadHook.fn = async () => {
        deleted = await deleteRoundN(tournamentId, 1);
      };
      try {
        const res = await patch(tournamentId, 1, body);
        expect(preReadHook.fn, "the hook ran between the reads").toBeUndefined();
        expect(deleted?.status).toBe(200);
        expect(res).toEqual({ status: 404, body: { error: "roundNotFound" } });
        expect(await db.round.count({ where: { tournamentId } })).toBe(0);
      } finally {
        preReadHook.fn = undefined;
      }
    },
  );

  // A lineup edit validated its boards before the transaction; a result
  // entered on one of them while the edit waited must still refuse it (the
  // boards are re-validated under the round lock).
  test("lineup edit waiting on a result PATCH for the same board → 409 LINEUP_AFTER_RESULT", async () => {
    const { tournament, boardsByMatch, players } = await teamRound();
    const [[m1b1, m1b2]] = boardsByMatch;

    const r = patch(tournament.id, 1, { boardResults: [{ boardPairingId: m1b1, result: "WHITE_WIN" }] });
    await gate.firstArrival; // the result PATCH holds the round lock, not committed yet
    const l = patch(tournament.id, 1, {
      boardPlayerUpdates: [
        { boardPairingId: m1b1, whitePlayerId: players[1].id, blackPlayerId: players[7].id },
        { boardPairingId: m1b2, whitePlayerId: players[0].id, blackPlayerId: players[6].id },
      ],
    });
    const [rr, rl] = await Promise.all([r, l]);

    expect(rr.status).toBe(200);
    expect(rl.status).toBe(409);
    expect(rl.body).toMatchObject({
      error: "cannotChangeLineupAfterResult",
      code: "LINEUP_AFTER_RESULT",
      block: { code: "LINEUP_AFTER_RESULT", overridable: false },
    });
    const board = await db.boardPairing.findUniqueOrThrow({ where: { id: m1b1 } });
    expect(board).toMatchObject({ whitePlayerId: players[0].id, blackPlayerId: players[6].id, result: "WHITE_WIN" });
  });

  // Two reopens of one COMPLETED round at once: one reopens, the other
  // answers the pre-check's 400 under the lock — one ROUND_REOPENED entry.
  test("two reopens of one round at once → one 200, one 400 roundNotCompleted, one audit entry", async () => {
    resetGate(["audit:ROUND_REOPENED"]);
    const { tournament, round } = await individualRound("SWISS", {
      status: "COMPLETED",
      results: ["WHITE_WIN", "DRAW"],
    });

    const responses = await Promise.all([
      patch(tournament.id, 1, { action: "reopen" }),
      patch(tournament.id, 1, { action: "reopen" }),
    ]);

    expect(responses.map((r) => r.status).sort()).toEqual([200, 400]);
    expect(responses.find((r) => r.status === 400)!.body).toEqual({ error: "roundNotCompleted" });
    expect(audits.filter((t) => t === "ROUND_REOPENED")).toHaveLength(1);
    expect(await roundStatus(round.id)).toBe("IN_PROGRESS");
  });

  // X5: two deletions of one round at once (double click, two tabs). The
  // loser's delete matched no row (single scope: P2025) or no longer found
  // its round among the locked ones (package scope): a 500 before, now the
  // route's 404. ROUND_DELETED commits with the deletion, so a lost race
  // leaves no entry.
  test.each(["SWISS", "ROUND_ROBIN"] as const)(
    "%s: the same round deleted twice at once → one 200, one 404 roundNotFound, one audit entry",
    async (type) => {
      resetGate(["audit:ROUND_DELETED"]);
      const tournament = await createTournament(type, { status: "IN_PROGRESS", rrMode: "standard" });
      const [p1, p2] = await createPlayers(tournament.id, 4);
      const round = await db.round.create({
        data: { tournamentId: tournament.id, roundNumber: 1, status: "PAIRED" },
      });
      if (type === "ROUND_ROBIN") {
        // A Berger schedule: every round holds its pairings (an empty round
        // would be one made by hand, deleted on its own — Phase 3).
        const r2 = await db.round.create({ data: { tournamentId: tournament.id, roundNumber: 2, status: "PAIRED" } });
        for (const r of [round, r2]) {
          await db.pairing.create({
            data: { roundId: r.id, boardNumber: 1, whitePlayerId: p1.id, blackPlayerId: p2.id },
          });
        }
      }

      const a = deleteRound(tournament.id);
      await gate.firstArrival; // A deleted the round, not committed yet
      const b = deleteRound(tournament.id);
      const responses = await Promise.all([a, b]);

      expect(responses.map((r) => r.status).sort()).toEqual([200, 404]);
      expect(responses.find((r) => r.status === 404)!.body).toEqual({ error: "roundNotFound" });
      expect(audits.filter((t) => t === "ROUND_DELETED")).toHaveLength(1);
      expect(await db.round.findUnique({ where: { id: round.id } })).toBeNull();
      expect(await db.round.count({ where: { tournamentId: tournament.id } })).toBe(0);
    },
  );

  // R1: the rounds DELETE guards ran on the pre-transaction read only. A
  // result that completes the round while the delete waits for it must still
  // refuse the delete (COMPLETED rounds cannot be deleted in these types): the
  // round is locked first and the guards repeated on what the lock shows.
  test.each(["SWISS", "KNOCKOUT"] as const)(
    "%s: rounds DELETE waiting on a PATCH that completes the round → 400 cannotDeleteCompletedRound, nothing deleted",
    async (type) => {
      const { tournament, round, p1, p2 } = await individualRound(type);

      const p = patch(tournament.id, 1, {
        results: [
          { pairingId: p1.id, result: "WHITE_WIN" },
          { pairingId: p2.id, result: "BLACK_WIN" },
        ],
      });
      await gate.firstArrival; // the PATCH holds the round lock, its results not committed yet
      const d = deleteRound(tournament.id);
      const [rp, rd] = await Promise.all([p, d]);

      expect(rp.status).toBe(200);
      expect(rd).toEqual({ status: 400, body: { error: "cannotDeleteCompletedRound" } });
      expect(await roundStatus(round.id)).toBe("COMPLETED");
      expect(await results(round.id)).toEqual(["WHITE_WIN", "BLACK_WIN"]);
      expect(audits.filter((t) => t === "ROUND_DELETED")).toHaveLength(0);
    },
  );

  test("SWISS_TEAM: rounds DELETE waiting on a PATCH that completes the round → 400 cannotDeleteCompletedRound", async () => {
    const { tournament, round, boardsByMatch } = await teamRound();

    const p = patch(tournament.id, 1, {
      boardResults: boardsByMatch.flat().map((boardPairingId) => ({ boardPairingId, result: "WHITE_WIN" })),
    });
    await gate.firstArrival; // the PATCH holds the round lock, not committed yet
    const d = deleteRound(tournament.id);
    const [rp, rd] = await Promise.all([p, d]);

    expect(rp.status).toBe(200);
    expect(rd).toEqual({ status: 400, body: { error: "cannotDeleteCompletedRound" } });
    expect(await roundStatus(round.id)).toBe("COMPLETED");
    expect(audits.filter((t) => t === "ROUND_DELETED")).toHaveLength(0);
  });

  // R1, FIDE mode: deleting a round with recorded results needs the
  // break-glass confirmation. The pre-read saw none, so the client was never
  // asked; a result entered while the delete waited answers the 409 the
  // pre-check gives for that state (the client then offers the break-glass).
  test("FIDE mode: rounds DELETE waiting on the first recorded result → 409 FIDE_MODE_LOCKED, round and result kept", async () => {
    const { tournament, round, p1 } = await individualRound("SWISS", { tournament: { fideMode: "ACTIVE" } });

    const p = patch(tournament.id, 1, { results: [{ pairingId: p1.id, result: "WHITE_WIN" }] });
    await gate.firstArrival; // the PATCH holds the round lock, not committed yet
    const d = deleteRound(tournament.id);
    const [rp, rd] = await Promise.all([p, d]);

    expect(rp.status).toBe(200);
    expect(rd.status).toBe(409);
    expect(rd.body).toMatchObject({ error: "fideModeActionBlocked", code: "FIDE_MODE_LOCKED" });
    expect(await results(round.id)).toEqual(["WHITE_WIN", "NOT_PLAYED"]);
    const after = await db.tournament.findUniqueOrThrow({ where: { id: tournament.id } });
    expect(after.fideMode).toBe("ACTIVE");
    expect(audits.filter((t) => t === "ROUND_DELETED")).toHaveLength(0);
  });

  // X2: a restore deleted every round (scan order) and rewrote the tournament
  // without the rounds locked first. It now takes lockTournamentRounds first:
  // a result PATCH waiting on its round finds it gone (its 404) — never a
  // 5xx — and the restored state is the backup's.
  test("restore vs a result PATCH on its round: no 5xx, the restored state is the backup's", async () => {
    resetGate(["audit:TOURNAMENT_RESTORED"]);
    const { tournament, round, p1 } = await individualRound("SWISS");
    const backup = JSON.parse(JSON.stringify(await buildBackupJson(tournament.id)));

    const r = restore(tournament.id, backup);
    await gate.firstArrival; // the restore holds the round locks, nothing deleted yet
    const p = patch(tournament.id, 1, { results: [{ pairingId: p1.id, result: "WHITE_WIN" }] });
    const [rr, rp] = await Promise.all([r, p]);

    expect(rr.status).toBe(200);
    expect(rp.status).toBeLessThan(500);
    expect(rp).toEqual({ status: 404, body: { error: "roundNotFound" } });
    expect(await db.round.findUnique({ where: { id: round.id } })).toBeNull();
    const rounds = await db.round.findMany({
      where: { tournamentId: tournament.id },
      include: { pairings: { orderBy: { boardNumber: "asc" } } },
    });
    expect(rounds.map((x) => [x.roundNumber, x.status])).toEqual([[1, "PAIRED"]]);
    expect(rounds[0].pairings.map((x) => x.result)).toEqual(["NOT_PLAYED", "NOT_PLAYED"]);
    expect(audits.filter((t) => t === "TOURNAMENT_RESTORED")).toHaveLength(1);
  });

  // X4: the player move deleted the moved players' ExcludedRound rows and
  // then cleared the source's round-robin host (Tournament row) without a
  // round lock, while a type conversion of the same unstarted source locks
  // its rounds, updates the Tournament row and deletes the PENDING rounds
  // (with those ExcludedRound rows): a lock cycle, Postgres aborted one side.
  // The move now locks the source's rounds first.
  test("player move out of a tournament vs its type conversion: no 5xx, both applied", async () => {
    resetGate(["moveHost", "discardPending"]);
    const event = await db.event.create({
      data: { name: RUN, publicSlug: `${RUN}-event-${eventIds.length}`, createdById: raceUser.id },
    });
    eventIds.push(event.id);
    const source = await createTournament("SWISS", { status: "SETUP", eventId: event.id });
    const destination = await createTournament("SWISS", { status: "SETUP", eventId: event.id });
    const [a, b] = await createPlayers(source.id, 4);
    await db.tournament.update({ where: { id: source.id }, data: { rrHostPlayerId: a.id } });
    const stage = await db.stage.create({
      data: { tournamentId: source.id, index: 0, name: "Main", pairingSystem: "SWISS", rounds: 3, config: {} },
    });
    const placeholder = await db.round.create({
      data: { tournamentId: source.id, roundNumber: 1, status: "PENDING", stageId: stage.id },
    });
    await db.excludedRound.create({ data: { playerId: a.id, roundId: placeholder.id } });

    const m = movePlayers(source.id, { destinationTournamentId: destination.id, playerIds: [a.id, b.id] });
    await gate.firstArrival; // the move deleted the ExcludedRound row, the host update next
    const c = convertType(source.id, "ROUND_ROBIN");
    const [rm, rc] = await Promise.all([m, c]);

    expect(rm.status).toBeLessThan(500);
    expect(rc.status).toBeLessThan(500);
    expect([rm.status, rc.status]).toEqual([200, 200]);
    const moved = await db.player.findMany({ where: { id: { in: [a.id, b.id] } } });
    expect(moved.every((pl) => pl.tournamentId === destination.id)).toBe(true);
    const after = await db.tournament.findUniqueOrThrow({ where: { id: source.id } });
    expect(after.type).toBe("ROUND_ROBIN");
    expect(after.rrHostPlayerId).toBeNull();
    expect(await db.round.count({ where: { tournamentId: source.id } })).toBe(0);
    expect(await db.excludedRound.count({ where: { playerId: a.id } })).toBe(0);
  });

  /** Rated players P1..Pn and the implicit stage of an unstarted tournament. */
  async function seedField(tournamentId: string, type: "SWISS" | "SWISS_TEAM", count: number) {
    const players = await createPlayers(tournamentId, count);
    for (const [i, pl] of players.entries()) {
      await db.player.update({ where: { id: pl.id }, data: { ratingNational: 2200 - i * 20 } });
    }
    const stage = await db.stage.create({
      data: { tournamentId, index: 0, name: "Main", pairingSystem: type, rounds: 3, config: {} },
    });
    return { players, stage };
  }

  /**
   * Two SETUP tournaments of `type` in one event (a player move needs it);
   * the source has 8 rated players and its stage, the destination
   * `destPlayers` (with a stage when > 0). `chess960: "source" | "destination"`
   * gives that tournament the Chess960 ROUND stamp (the "stamp" point, after
   * generation's Tournament step).
   */
  async function moveSetup(
    type: "SWISS" | "SWISS_TEAM",
    opts: { destPlayers?: number; chess960?: "source" | "destination" } = {},
  ) {
    const event = await db.event.create({
      data: { name: RUN, publicSlug: `${RUN}-event-${eventIds.length}`, createdById: raceUser.id },
    });
    eventIds.push(event.id);
    const extra = { status: "SETUP", eventId: event.id, ...(type === "SWISS_TEAM" ? { boardCount: 2 } : {}) };
    const c960 = { chess960: true, chess960Mode: "ROUND" };
    const source = await createTournament(type, { ...extra, ...(opts.chess960 === "source" ? c960 : {}) });
    const destination = await createTournament(type, { ...extra, ...(opts.chess960 === "destination" ? c960 : {}) });
    const { players, stage } = await seedField(source.id, type, 8);
    const dest = opts.destPlayers ? await seedField(destination.id, type, opts.destPlayers) : null;
    if (type === "SWISS_TEAM") {
      for (let t = 0; t < 4; t++) {
        const team = await db.team.create({
          data: { tournamentId: source.id, name: `T${t + 1}`, startingRank: t + 1 },
        });
        for (let b = 0; b < 2; b++) {
          await db.teamMember.create({ data: { teamId: team.id, playerId: players[t * 2 + b].id, boardNumber: b + 1 } });
        }
      }
    }
    return { source, destination, players, stage, destPlayers: dest?.players ?? [] };
  }

  /** No pairing of the tournament references a player outside it. */
  async function expectNoForeignPairing(tournamentId: string) {
    const own = new Set((await db.player.findMany({ where: { tournamentId } })).map((p) => p.id));
    const foreign = [...(await pairedPlayerIds(tournamentId))].filter((id) => !own.has(id));
    expect(foreign).toEqual([]);
  }

  /** Every player referenced by a pairing or board pairing of the tournament's rounds. */
  async function pairedPlayerIds(tournamentId: string) {
    const rounds = await db.round.findMany({
      where: { tournamentId },
      include: { pairings: true, teamPairings: { include: { boardPairings: true } } },
    });
    const ids = new Set<string>();
    for (const r of rounds) {
      for (const p of r.pairings) [p.whitePlayerId, p.blackPlayerId].forEach((x) => x && ids.add(x));
      for (const tp of r.teamPairings) {
        for (const bp of tp.boardPairings) [bp.whitePlayerId, bp.blackPlayerId].forEach((x) => x && ids.add(x));
      }
    }
    return ids;
  }

  // R3: Swiss-team round-1 generation wrote every player's rating snapshot
  // and only then deleted the PENDING placeholder of its round, while a
  // player move locks the rounds (the placeholder) and then updates the
  // moved players: each waited on the other, Postgres aborted one (a 500).
  // The placeholder is now discarded before the snapshot (Round rows before
  // Player rows).
  test("player move vs Swiss-team round-1 generation on a PENDING placeholder: no 5xx", async () => {
    resetGate(["moveRecheck", "genDiscardPending"]);
    const { source, destination, players, stage } = await moveSetup("SWISS_TEAM");
    await db.round.create({ data: { tournamentId: source.id, roundNumber: 1, status: "PENDING", stageId: stage.id } });

    let m: Promise<Res> | undefined;
    // Between generation's pre-reads (engine input built) and its
    // transaction: the move starts and stops at its re-check, holding the
    // source's rounds.
    backupHooks.PAIRING_GENERATION = async () => {
      m = movePlayers(source.id, { destinationTournamentId: destination.id, playerIds: [players[0].id] });
      await gate.firstArrival;
    };
    const rg = await generateRound(source.id);
    const rm = await m!;

    expect(rg.status).toBeLessThan(500);
    expect(rm.status).toBeLessThan(500);
    // The move committed while generation waited for the placeholder; the
    // generation's Tournament step sees the changed field (R2).
    expect(rm.status).toBe(200);
    expect(rg).toEqual({
      status: 409,
      body: { error: "participantsChangedDuringGeneration", code: "PARTICIPANTS_CHANGED_DURING_GENERATION" },
    });
    await expectNoForeignPairing(source.id);
  });

  // R2: generating a brand-new round 1 (no placeholder) creates no round row
  // the move's round locks could meet, so the move's "source not started"
  // re-check could not see it. They now meet at the Tournament row (taken
  // last by both): the move re-checks both tournaments after locking their
  // rows, and generation re-reads the participants after locking its row.
  // "move first": generation stopped at the first statement of its
  // transaction (engine input already built), the move runs to its audit
  // entry and commits. "generation first": generation holds its Tournament
  // row (Chess960 ROUND stamp) when the move starts.
  test.each(["move first", "generation first"] as const)(
    "player move out of a tournament vs generating its round 1 without a placeholder (%s): no moved player paired, no 5xx",
    async (order) => {
      const { source, destination, players } = await moveSetup("SWISS", {
        chess960: order === "generation first" ? "source" : undefined,
      });
      const body = { destinationTournamentId: destination.id, playerIds: [players[0].id] };

      let rg: Res;
      let rm: Res;
      if (order === "move first") {
        resetGate(["genDiscardPending", "audit:PLAYER_MOVED"]);
        const g = generateRound(source.id);
        await gate.firstArrival; // generation's transaction started, nothing locked yet
        [rm, rg] = await Promise.all([movePlayers(source.id, body), g]);
        expect(rm.status).toBe(200);
        expect(rg).toEqual({
          status: 409,
          body: { error: "participantsChangedDuringGeneration", code: "PARTICIPANTS_CHANGED_DURING_GENERATION" },
        });
        expect(await db.round.count({ where: { tournamentId: source.id } })).toBe(0);
      } else {
        resetGate(["stamp"]);
        const g = generateRound(source.id);
        await gate.firstArrival; // generation holds the Tournament row and the players, not committed
        [rm, rg] = await Promise.all([movePlayers(source.id, body), g]);
        expect(rg.status).toBe(201);
        // The move decides its phase again: the source has started now — the
        // acknowledgeable MOVE_SOURCE_STARTED block (docs/plans/arbiter-flexibility.md, Phase 4).
        expect(rm).toMatchObject({ status: 409, body: { error: "reason.MOVE_SOURCE_STARTED", block: { code: "MOVE_SOURCE_STARTED" } } });
        expect((await db.player.findUniqueOrThrow({ where: { id: players[0].id } })).tournamentId).toBe(source.id);
      }
      expect(rg.status).toBeLessThan(500);
      expect(rm.status).toBeLessThan(500);
      await expectNoForeignPairing(source.id);
    },
  );

  // R2, destination side: a player moved INTO a tournament whose round 1 is
  // being generated would sit unpaired in a started tournament (the move's
  // "destination not started" guard). Same meeting point, same two orders.
  test.each(["move first", "generation first"] as const)(
    "player move into a tournament vs generating its round 1 without a placeholder (%s): never into a started tournament, no 5xx",
    async (order) => {
      const { source, destination, players } = await moveSetup("SWISS", {
        destPlayers: 4,
        chess960: order === "generation first" ? "destination" : undefined,
      });
      const body = { destinationTournamentId: destination.id, playerIds: [players[0].id] };

      let rg: Res;
      let rm: Res;
      if (order === "move first") {
        resetGate(["genDiscardPending", "audit:PLAYER_MOVED"]);
        const g = generateRound(destination.id);
        await gate.firstArrival; // generation's transaction started, nothing locked yet
        [rm, rg] = await Promise.all([movePlayers(source.id, body), g]);
        expect(rm.status).toBe(200);
        expect(rg).toEqual({
          status: 409,
          body: { error: "participantsChangedDuringGeneration", code: "PARTICIPANTS_CHANGED_DURING_GENERATION" },
        });
        expect(await db.round.count({ where: { tournamentId: destination.id } })).toBe(0);
      } else {
        resetGate(["stamp"]);
        const g = generateRound(destination.id);
        await gate.firstArrival; // generation holds the destination's Tournament row, not committed
        [rm, rg] = await Promise.all([movePlayers(source.id, body), g]);
        expect(rg.status).toBe(201);
        expect(rm).toMatchObject({ status: 409, body: { error: "reason.MOVE_DEST_STARTED", block: { code: "MOVE_DEST_STARTED" } } });
        expect((await db.player.findUniqueOrThrow({ where: { id: players[0].id } })).tournamentId).toBe(source.id);
      }
      expect(rg.status).toBeLessThan(500);
      expect(rm.status).toBeLessThan(500);
      await expectNoForeignPairing(destination.id);
    },
  );

  // X6: generating a brand-new round 1 (no PENDING placeholder) has no round
  // a type conversion could meet it at. They meet at the Tournament row:
  // generation's Tournament step (markStageActive) refuses a type changed
  // meanwhile (409), and the conversion repeats its "no started round" guard
  // after its writes (400). Never a Swiss round in a converted tournament.
  test.each(["conversion first", "generation first"] as const)(
    "type change vs generating round 1 without a placeholder (%s): one refuses, the state is consistent",
    async (order) => {
      // conversion first: it holds the Tournament row (at the PENDING discard)
      // when generation reaches its status update. generation first: it holds
      // the Tournament row (at its Chess960 ROUND stamp, after markStageActive)
      // when the conversion starts.
      resetGate(order === "conversion first" ? ["discardPending", "startTournament"] : ["stamp", "discardPending"]);
      const tournament = await createTournament("SWISS", {
        status: "SETUP",
        ...(order === "generation first" ? { chess960: true, chess960Mode: "ROUND" } : {}),
      });
      await createPlayers(tournament.id, 4);
      await db.stage.create({
        data: { tournamentId: tournament.id, index: 0, name: "Main", pairingSystem: "SWISS", rounds: 3, config: {} },
      });

      const first = order === "conversion first" ? () => convertType(tournament.id, "ROUND_ROBIN") : () => generateManualRound(tournament.id);
      const second = order === "conversion first" ? () => generateManualRound(tournament.id) : () => convertType(tournament.id, "ROUND_ROBIN");
      const a = first();
      await gate.firstArrival; // the first holds the Tournament row, not committed yet
      const b = second();
      const [ra, rb] = await Promise.all([a, b]);

      expect(ra.status).toBeLessThan(300);
      const rounds = await db.round.findMany({ where: { tournamentId: tournament.id } });
      const after = await db.tournament.findUniqueOrThrow({ where: { id: tournament.id } });
      if (order === "conversion first") {
        expect(rb).toEqual({ status: 409, body: { error: "typeChangedDuringGeneration", code: "TOURNAMENT_TYPE_CHANGED" } });
        expect(after.type).toBe("ROUND_ROBIN");
        expect(rounds).toEqual([]);
      } else {
        expect(rb).toEqual({ status: 400, body: { error: "cannotConvertWithRounds" } });
        expect(after.type).toBe("SWISS");
        expect(rounds.map((r) => r.status)).toEqual(["PAIRED"]);
      }
    },
  );
  // Mid-event type conversion (docs/plans/arbiter-flexibility.md, Phase 3).
  // A round robin with round 1 played and round 2 paired without results:
  // converting to Swiss deletes round 2. The conversion locks every round,
  // re-makes its plan from the rounds as they are under the lock and answers
  // 409 (nothing written) when a result arrived meanwhile; a result entry
  // waiting on the conversion finds its round deleted.
  async function roundRobinTwoRounds() {
    const tournament = await createTournament("ROUND_ROBIN", { rounds: 3 });
    const [a, b, c, d] = await createPlayers(tournament.id, 4);
    const stage = await db.stage.create({
      data: { tournamentId: tournament.id, index: 0, name: "Main", pairingSystem: "ROUND_ROBIN", rounds: 3, config: {}, status: "ACTIVE" },
    });
    const r1 = await db.round.create({
      data: { tournamentId: tournament.id, roundNumber: 1, status: "COMPLETED", stageId: stage.id },
    });
    await db.pairing.createMany({
      data: [
        { roundId: r1.id, boardNumber: 1, whitePlayerId: a.id, blackPlayerId: d.id, result: "WHITE_WIN" },
        { roundId: r1.id, boardNumber: 2, whitePlayerId: b.id, blackPlayerId: c.id, result: "DRAW" },
      ],
    });
    const r2 = await db.round.create({
      data: { tournamentId: tournament.id, roundNumber: 2, status: "PAIRED", stageId: stage.id },
    });
    const g = await db.pairing.create({
      data: { roundId: r2.id, boardNumber: 1, whitePlayerId: d.id, blackPlayerId: c.id },
    });
    await db.pairing.create({
      data: { roundId: r2.id, boardNumber: 2, whitePlayerId: a.id, blackPlayerId: b.id },
    });
    return { tournament, r2, g };
  }
  const patchRound2 = (tournamentId: string, pairingId: string) =>
    call(
      PATCH(req({ results: [{ pairingId, result: "WHITE_WIN" }] }), {
        params: Promise.resolve({ id: tournamentId, roundNumber: "2" }),
      }),
    );
  const toSwiss = (tournamentId: string) =>
    convertWith(tournamentId, { targetType: "SWISS", totalRounds: 4, acknowledge: ["CONVERT_AFTER_ROUNDS"] });

  test("conversion (round robin → Swiss) waiting on a result in the round it would delete → 409, nothing written", async () => {
    resetGate(["games", "convertLocked"]);
    const { tournament, r2, g } = await roundRobinTwoRounds();
    const result = patchRound2(tournament.id, g.id);
    await gate.firstArrival; // the result entry holds round 2
    const conversion = toSwiss(tournament.id);
    const [rr, rc] = await Promise.all([result, conversion]);

    expect(rr.status).toBe(200);
    expect(rc).toEqual({ status: 409, body: { error: "convertStateChanged", code: "CONVERSION_STATE_CHANGED" } });
    const after = await db.tournament.findUniqueOrThrow({ where: { id: tournament.id } });
    expect(after.type).toBe("ROUND_ROBIN");
    expect(await roundStatus(r2.id)).toBe("IN_PROGRESS");
    expect(audits).not.toContain("TOURNAMENT_TYPE_CONVERTED");
  });

  test("a result entry waiting on the conversion that deleted its round → no 5xx, no result written", async () => {
    resetGate(["convertLocked", "games"]);
    const { tournament, r2 } = await roundRobinTwoRounds();
    const g = await db.pairing.findFirstOrThrow({ where: { roundId: r2.id, boardNumber: 1 } });
    const conversion = toSwiss(tournament.id);
    await gate.firstArrival; // the conversion holds every round
    const result = patchRound2(tournament.id, g.id);
    const [rc, rr] = await Promise.all([conversion, result]);

    expect(rc.status).toBe(200);
    expect(rr.status).toBeGreaterThanOrEqual(400);
    expect(rr.status).toBeLessThan(500);
    const after = await db.tournament.findUniqueOrThrow({ where: { id: tournament.id } });
    expect(after.type).toBe("SWISS");
    const rounds = await db.round.findMany({ where: { tournamentId: tournament.id }, orderBy: { roundNumber: "asc" } });
    expect(rounds.map((r) => [r.roundNumber, r.status, r.pairingSystem])).toEqual([[1, "COMPLETED", "ROUND_ROBIN"]]);
    expect(audits).toContain("TOURNAMENT_TYPE_CONVERTED");
  });

  // Swiss → knockout appends a stage and keeps the type, so the generation's
  // type check alone does not see it: markStageActive re-reads the stage
  // after the Tournament lock (a transition rule appeared → 409).
  async function swissTwoRoundsPlayed(extra: Record<string, unknown> = {}) {
    const tournament = await createTournament("SWISS", { rounds: 3, ...extra });
    const [a, b, c, d] = await createPlayers(tournament.id, 4);
    const stage = await db.stage.create({
      data: { tournamentId: tournament.id, index: 0, name: "Main", pairingSystem: "SWISS", rounds: 3, config: {}, status: "ACTIVE" },
    });
    for (const [n, games] of [
      [1, [[a, d, "WHITE_WIN"], [b, c, "WHITE_WIN"]]],
      [2, [[a, b, "DRAW"], [c, d, "DRAW"]]],
    ] as const) {
      const r = await db.round.create({
        data: { tournamentId: tournament.id, roundNumber: n, status: "COMPLETED", stageId: stage.id, pairingSystem: "SWISS" },
      });
      let board = 1;
      for (const [w, bl, result] of games) {
        await db.pairing.create({
          data: { roundId: r.id, boardNumber: board++, whitePlayerId: w.id, blackPlayerId: bl.id, result },
        });
      }
    }
    return tournament;
  }
  const toKnockout = (tournamentId: string) =>
    convertWith(tournamentId, { targetType: "KNOCKOUT", cutSize: 4, acknowledge: ["CONVERT_AFTER_ROUNDS"] });

  test("Swiss → knockout first, round 3 generated meanwhile → the generation refuses, the bracket stage stands", async () => {
    resetGate(["appendStage"]);
    const tournament = await swissTwoRoundsPlayed();
    const conversion = toKnockout(tournament.id);
    await gate.firstArrival; // the conversion holds the Tournament row
    const generation = generateManualRound(tournament.id);
    const [rc, rg] = await Promise.all([conversion, generation]);

    expect(rc.status).toBe(200);
    expect(rg).toEqual({ status: 409, body: { error: "typeChangedDuringGeneration", code: "TOURNAMENT_TYPE_CHANGED" } });
    const rounds = await db.round.findMany({ where: { tournamentId: tournament.id } });
    expect(rounds.map((r) => r.roundNumber).sort()).toEqual([1, 2]);
    const stages = await db.stage.findMany({ where: { tournamentId: tournament.id }, orderBy: { index: "asc" } });
    expect(stages.map((s) => s.pairingSystem)).toEqual(["SWISS", "KNOCKOUT"]);
  });

  test("round 3 generated first, Swiss → knockout meanwhile → the conversion refuses after its writes, rolled back", async () => {
    resetGate(["stamp"]);
    const tournament = await swissTwoRoundsPlayed({ chess960: true, chess960Mode: "ROUND" });
    const generation = generateManualRound(tournament.id);
    await gate.firstArrival; // the generation holds the Tournament row (its Chess960 stamp)
    const conversion = toKnockout(tournament.id);
    const [rg, rc] = await Promise.all([generation, conversion]);

    expect(rg.status).toBe(201);
    expect(rc).toEqual({ status: 409, body: { error: "convertStateChanged", code: "CONVERSION_STATE_CHANGED" } });
    const rounds = await db.round.findMany({ where: { tournamentId: tournament.id } });
    expect(rounds.map((r) => r.roundNumber).sort()).toEqual([1, 2, 3]);
    expect(await db.stage.count({ where: { tournamentId: tournament.id } })).toBe(1);
    expect(audits).not.toContain("TOURNAMENT_TYPE_CONVERTED");
  });

  // Team pairing editor (docs/plans/arbiter-flexibility.md, Phase 2) racing a
  // result entry on the same round. The editor rewrites the round's matches
  // and boards only while the round is PAIRED, deciding on the status and the
  // matches as they are under the round lock.
  // Final review, finding 5: the round with a result stays editable, but the
  // match that got the result is locked (PAIRING_HAS_RESULT).
  test("team pairing edit waiting on a board result of its round → PAIRING_HAS_RESULT, the match and result untouched", async () => {
    const { tournament, round, boardsByMatch } = await teamRound();
    const [[m1b1]] = boardsByMatch;
    const match1 = await db.teamPairing.findFirstOrThrow({ where: { boardPairings: { some: { id: m1b1 } } } });

    const r = patch(tournament.id, 1, { boardResults: [{ boardPairingId: m1b1, result: "WHITE_WIN" }] });
    await gate.firstArrival; // the result PATCH holds the round lock, not committed yet
    const e = editTeamPairings(tournament.id, {
      updates: [{ teamPairingId: match1.id, homeTeamId: match1.awayTeamId, awayTeamId: match1.homeTeamId }],
    });
    const [rr, re] = await Promise.all([r, e]);

    expect(rr.status).toBe(200);
    expect(re.status).toBe(409);
    expect((re.body as { code: string }).code).toBe("PAIRING_HAS_RESULT");
    const after = await db.teamPairing.findUniqueOrThrow({ where: { id: match1.id } });
    expect([after.homeTeamId, after.awayTeamId]).toEqual([match1.homeTeamId, match1.awayTeamId]);
    expect((await db.boardPairing.findUniqueOrThrow({ where: { id: m1b1 } })).result).toBe("WHITE_WIN");
    expect(await roundStatus(round.id)).toBe("IN_PROGRESS");
  });

  test("a board result waiting on a team pairing edit that replaced its match: no 5xx, no result on a deleted board", async () => {
    resetGate(["audit:PAIRING_EDITED_MANUALLY"]);
    const { tournament, round, boardsByMatch } = await teamRound();
    const [[m1b1]] = boardsByMatch;
    const match1 = await db.teamPairing.findFirstOrThrow({ where: { boardPairings: { some: { id: m1b1 } } } });

    const e = editTeamPairings(tournament.id, {
      updates: [{ teamPairingId: match1.id, homeTeamId: match1.awayTeamId, awayTeamId: match1.homeTeamId }],
    });
    await gate.firstArrival; // the edit holds the round lock, its rows replaced but not committed
    const r = patch(tournament.id, 1, { boardResults: [{ boardPairingId: m1b1, result: "WHITE_WIN" }] });
    const [re, rr] = await Promise.all([e, r]);

    expect(re.status).toBe(200);
    expect(rr.status).toBeGreaterThanOrEqual(400);
    expect(rr.status).toBeLessThan(500);
    expect(await db.boardPairing.findUnique({ where: { id: m1b1 } })).toBeNull();
    const replaced = await db.teamPairing.findFirstOrThrow({
      where: { roundId: round.id, homeTeamId: match1.awayTeamId!, isManual: true },
      include: { boardPairings: true },
    });
    expect(replaced.awayTeamId).toBe(match1.homeTeamId);
    expect(replaced.boardPairings.map((b) => b.result)).toEqual(["NOT_PLAYED", "NOT_PLAYED"]);
    expect(await roundStatus(round.id)).toBe("PAIRED");
  });

  /**
   * A started Swiss tournament: round 1 COMPLETED (P1–P8 paired), P9 a late
   * entrant without a game (the stubbed engine gives P9 the round-2 bye).
   */
  async function startedSwiss(opts: { chess960?: boolean } = {}) {
    const tournament = await createTournament("SWISS", {
      status: "IN_PROGRESS",
      ...(opts.chess960 ? { chess960: true, chess960Mode: "ROUND" } : {}),
    });
    const { players, stage } = await seedField(tournament.id, "SWISS", 9);
    await db.stage.update({ where: { id: stage.id }, data: { status: "ACTIVE" } });
    const r1 = await db.round.create({
      data: { tournamentId: tournament.id, roundNumber: 1, status: "COMPLETED", stageId: stage.id },
    });
    for (let i = 0; i < 4; i++) {
      await db.pairing.create({
        data: {
          roundId: r1.id,
          boardNumber: i + 1,
          whitePlayerId: players[2 * i].id,
          blackPlayerId: players[2 * i + 1].id,
          result: "WHITE_WIN",
        },
      });
    }
    return { tournament, players, late: players[8], r1 };
  }

  /** The pairings of one round of the tournament; `null` when the round does not exist. */
  async function roundGames(tournamentId: string, roundNumber: number) {
    const round = await db.round.findUnique({
      where: { tournamentId_roundNumber: { tournamentId, roundNumber } },
      include: { pairings: true },
    });
    return round?.pairings ?? null;
  }

  const PARTICIPANTS_CHANGED = {
    status: 409,
    body: { error: "participantsChangedDuringGeneration", code: "PARTICIPANTS_CHANGED_DURING_GENERATION" },
  };

  // P1: the player DELETEs guarded with an unlocked pairing count. A
  // generation that inserted the player's pairings but had not committed was
  // invisible to it; the delete then waited on the player row and, once the
  // round committed, cascaded into it (a lost white game, a nulled black).
  // The deletes now take the round locks, the player row(s) FOR UPDATE and
  // the Tournament row, then count again: generation holds every player
  // from its round-1 rating snapshot (or the FK key share of its round-2
  // pairings) until it commits, so the count sees its pairings.
  test.each(["single", "all"] as const)(
    "player DELETE (%s) waiting on round-1 generation that paired the player → 409, the round keeps every game",
    async (scope) => {
      resetGate(["startTournament"]);
      const { source, players } = await moveSetup("SWISS");
      const g = generateRound(source.id);
      await gate.firstArrival; // generation holds every player (rating snapshot) and its pairings, not committed
      const d = scope === "single" ? deletePlayer(source.id, players[0].id) : deleteAllPlayers(source.id);
      const [rg, rd] = await Promise.all([g, d]);

      expect(rg.status).toBe(201);
      // The explained DELETE_PLAYER_WITH_GAMES / DELETE_ALL_PLAYERS_WITH_GAMES block.
      expect(rd).toMatchObject({
        status: 409,
        body: {
          error: scope === "single" ? "cannotDeletePlayerWithPairings" : "cannotDeleteAllPlayersWithPairings",
          code: scope === "single" ? "DELETE_PLAYER_WITH_GAMES" : "DELETE_ALL_PLAYERS_WITH_GAMES",
        },
      });
      const games = await roundGames(source.id, 1);
      expect(games).toHaveLength(4);
      expect(games!.every((p) => p.blackPlayerId !== null)).toBe(true);
      expect(await db.player.count({ where: { tournamentId: source.id } })).toBe(8);
    },
  );

  // P1, other order: the delete committed while generation, whose engine
  // input still held the player, inserted its pairings → the FK check
  // failed (a 500). Generation now refuses with its 409.
  test.each(["single", "all"] as const)(
    "player DELETE (%s) committing while round-1 generation pairs the deleted player → generation 409, no round, no 5xx",
    async (scope) => {
      resetGate([scope === "single" ? "audit:PLAYER_REMOVED" : "audit:PLAYER_BULK_REMOVED", "genDiscardPending"]);
      const { source, players } = await moveSetup("SWISS");
      const d = scope === "single" ? deletePlayer(source.id, players[0].id) : deleteAllPlayers(source.id);
      await gate.firstArrival; // the delete holds the player row(s), not committed
      const [rd, rg] = await Promise.all([d, generateRound(source.id)]);

      expect(rd.status).toBe(200);
      expect(rg).toEqual(PARTICIPANTS_CHANGED);
      expect(await db.round.count({ where: { tournamentId: source.id } })).toBe(0);
    },
  );

  test("player DELETE waiting on round-2 generation that paired the late entrant → 409, the round keeps the game", async () => {
    resetGate(["stamp"]);
    const { tournament, late } = await startedSwiss({ chess960: true });
    const g = generateRound(tournament.id);
    await gate.firstArrival; // generation holds its pairings (FK key share on the players) and the Tournament row
    const [rg, rd] = await Promise.all([g, deletePlayer(tournament.id, late.id)]);

    expect(rg.status).toBe(201);
    // The delete waited for the generation and judged its round: the late
    // entrant holds only round 2's bye (the stubbed engine's odd player out),
    // and a player whose rows are all byes is deleted with them — the guard
    // counts games with an opponent (DELETE_PLAYER_WITH_GAMES,
    // docs/plans/arbiter-flexibility.md, Phase 4). Every game of the round
    // stays; only the bye row goes.
    expect(rd).toEqual({ status: 200, body: { success: true } });
    const games = await roundGames(tournament.id, 2);
    expect(games).toHaveLength(4);
    expect(games!.every((p) => p.blackPlayerId !== null)).toBe(true);
    expect(games!.some((p) => p.whitePlayerId === late.id)).toBe(false);
  });

  test("player DELETE committing while round-2 generation pairs the late entrant → generation 409, no round 2, no 5xx", async () => {
    resetGate(["audit:PLAYER_REMOVED", "genDiscardPending"]);
    const { tournament, late } = await startedSwiss();
    const d = deletePlayer(tournament.id, late.id);
    await gate.firstArrival; // the delete holds the player row, not committed
    const [rd, rg] = await Promise.all([d, generateRound(tournament.id)]);

    expect(rd.status).toBe(200);
    expect(rg).toEqual(PARTICIPANTS_CHANGED);
    expect(await roundGames(tournament.id, 2)).toBeNull();
  });

  // P1, team tournaments: the guard counted Pairing rows only, so a player
  // with board games (BoardPairing) was deletable and the cascade removed
  // or nulled their boards.
  test.each(["single", "all"] as const)(
    "SWISS_TEAM: player DELETE (%s) of a player with board games → 409, every board kept",
    async (scope) => {
      const { tournament, round, players, boardsByMatch } = await teamRound();
      const rd = scope === "single" ? await deletePlayer(tournament.id, players[0].id) : await deleteAllPlayers(tournament.id);

      // The explained DELETE_PLAYER_WITH_GAMES / DELETE_ALL_PLAYERS_WITH_GAMES block.
      expect(rd).toMatchObject({
        status: 409,
        body: {
          error: scope === "single" ? "cannotDeletePlayerWithPairings" : "cannotDeleteAllPlayersWithPairings",
          code: scope === "single" ? "DELETE_PLAYER_WITH_GAMES" : "DELETE_ALL_PLAYERS_WITH_GAMES",
        },
      });
      const boards = await db.boardPairing.findMany({ where: { teamPairing: { roundId: round.id } } });
      expect(boards).toHaveLength(boardsByMatch.flat().length);
      expect(boards.every((b) => b.blackPlayerId !== null)).toBe(true);
    },
  );

  // P3: the players resort wrote the Tournament row (sortingDisplay) before
  // the players' startingRank while round-1 generation writes every player
  // (rating snapshot) and then the Tournament row: a lock cycle, Postgres
  // aborted one side (a 500). The resort now locks and writes the players
  // first and repeats its "not started" verdict after the player lock.
  test.each(["generation first", "resort first"] as const)(
    "players resort with a criterion change vs round-1 generation (%s): no 5xx, never a criterion change after round 1",
    async (order) => {
      const { source } = await moveSetup("SWISS");
      const body = { sortingDisplay: "INTERNATIONAL_RATING" };
      let rg: Res;
      let rs: Res;
      if (order === "generation first") {
        resetGate(["startTournament"]);
        const g = generateRound(source.id);
        await gate.firstArrival; // generation holds every player (rating snapshot), not the Tournament row yet
        [rs, rg] = await Promise.all([resort(source.id, body), g]);
        expect(rg.status).toBe(201);
        expect(rs).toEqual({
          status: 409,
          body: { code: "SORT_CRITERION_PRE_R1_ONLY", error: "sortCriterionChangeBeforeRoundOneOnly" },
        });
        const after = await db.tournament.findUniqueOrThrow({ where: { id: source.id } });
        expect(after.sortingDisplay).not.toBe("INTERNATIONAL_RATING");
      } else {
        resetGate(["audit:TOURNAMENT_SETTINGS_UPDATED", "genDiscardPending"]);
        const s = resort(source.id, body);
        await gate.firstArrival; // the resort holds the players and the Tournament row, not committed
        [rg, rs] = await Promise.all([generateRound(source.id), s]);
        expect(rs.status).toBe(200);
        expect(rg.status).toBe(201);
      }
      expect(rg.status).toBeLessThan(500);
      expect(rs.status).toBeLessThan(500);
    },
  );

  // P4: round N reopened and deleted while round N+1 is generated. The
  // delete's "latest round" re-read cannot see the uncommitted N+1, and
  // generation never locks round N. They now meet at the Tournament row:
  // the delete locks it after its round lock and re-reads the latest round
  // there; generation locks it at its Tournament step (markStageActive, now
  // in every round-creating transaction, knockout R2+ included) and then
  // checks that its predecessor round still exists.
  test.each(["generation first", "deletion first"] as const)(
    "round 1 reopened and deleted vs generating round 2 (SWISS, %s): never a round 2 without its round 1, no 5xx",
    async (order) => {
      const { tournament } = await startedSwiss({ chess960: order === "generation first" });
      resetGate(order === "generation first" ? ["stamp"] : ["genPairing", "audit:ROUND_DELETED"]);
      const g = generateRound(tournament.id);
      // generation first: it holds the Tournament row (after markStageActive).
      // deletion first: it created round 2, nothing of the Tournament row but
      // the FK key share is held yet.
      await gate.firstArrival;
      expect((await patch(tournament.id, 1, { action: "reopen" })).status).toBe(200);
      const [rg, rd] = await Promise.all([g, deleteRoundN(tournament.id, 1)]);

      expect(rg.status).toBeLessThan(500);
      expect(rd.status).toBeLessThan(500);
      const numbers = (
        await db.round.findMany({ where: { tournamentId: tournament.id }, orderBy: { roundNumber: "asc" } })
      ).map((r) => r.roundNumber);
      if (order === "generation first") {
        expect(rg.status).toBe(201);
        expect(rd).toEqual({ status: 400, body: { error: "canOnlyDeleteLatestRound" } });
        expect(numbers).toEqual([1, 2]);
      } else {
        expect(rd.status).toBe(200);
        expect(rg).toEqual({
          status: 409,
          body: { error: "roundsChangedDuringGeneration", code: "ROUNDS_CHANGED_DURING_GENERATION" },
        });
        expect(numbers).toEqual([]);
      }
    },
  );

  // FINDING-13: a player reinstated while round 2 is generated is seated, or
  // the generation refuses, or the reinstatement answers that the round was
  // paired without them. The window: the generation past its re-check of the
  // withdrawn players (it holds the Tournament row), not committed. The
  // reinstatement committed there and read its notice before the round was
  // visible: left out, no notice (altbach-day 09-concurrency, roster races).
  // It now takes the Tournament row last and waits for the generation.
  test("player reinstated while round 2 is generated (SWISS, generation holds the Tournament row): the answer carries REINSTATED_OPEN_ROUND", async () => {
    const { tournament, players } = await startedSwiss({ chess960: true });
    const comeback = players[0];
    await db.player.update({ where: { id: comeback.id }, data: { active: false } });
    resetGate(["stamp"]);
    const g = generateRound(tournament.id);
    await gate.firstArrival; // the generation holds the Tournament row (after markStageActive), not committed
    const reinstate = call(
      patchPlayerRoute(req({ active: true }), { params: Promise.resolve({ id: tournament.id, playerId: comeback.id }) }),
    );
    const [rg, rp] = await Promise.all([g, reinstate]);

    expect(rg.status).toBe(201);
    expect(rp.status).toBe(200);
    const games = (await roundGames(tournament.id, 2)) ?? [];
    expect(games.some((p) => p.whitePlayerId === comeback.id || p.blackPlayerId === comeback.id)).toBe(false);
    expect((rp.body as { notice?: { code: string } | null }).notice).toMatchObject({ code: "REINSTATED_OPEN_ROUND" });
  });

  test("round 1 reopened and deleted vs generating round 2 (KNOCKOUT, generation first): 400 canOnlyDeleteLatestRound, round 1 kept", async () => {
    resetGate(["stamp"]);
    const tournament = await createTournament("KNOCKOUT", {
      koGamesPerMatch: 1,
      koTotalRounds: 2,
      chess960: true,
      chess960Mode: "ROUND",
    });
    const [a, b, c, d] = await createPlayers(tournament.id, 4);
    const stage = await db.stage.create({
      data: { tournamentId: tournament.id, index: 0, name: "Main", pairingSystem: "KNOCKOUT", rounds: 0, status: "ACTIVE", config: {} },
    });
    const r1 = await db.round.create({
      data: { tournamentId: tournament.id, roundNumber: 1, status: "COMPLETED", stageId: stage.id, koBracketType: "WINNER", koRoundIndex: 0 },
    });
    await db.pairing.create({
      data: { roundId: r1.id, boardNumber: 1, whitePlayerId: a.id, blackPlayerId: d.id, result: "WHITE_WIN", koBracketSlot: 1, koMatchNumber: 1 },
    });
    await db.pairing.create({
      data: { roundId: r1.id, boardNumber: 2, whitePlayerId: b.id, blackPlayerId: c.id, result: "BLACK_WIN", koBracketSlot: 2, koMatchNumber: 1 },
    });

    const g = generateRound(tournament.id);
    await gate.firstArrival; // knockout round-2 generation holds the Tournament row, not committed
    expect((await patch(tournament.id, 1, { action: "reopen" })).status).toBe(200);
    const [rg, rd] = await Promise.all([g, deleteRoundN(tournament.id, 1)]);

    expect(rg.status).toBe(201);
    expect(rd).toEqual({ status: 400, body: { error: "canOnlyDeleteLatestRound" } });
    const numbers = (await db.round.findMany({ where: { tournamentId: tournament.id } })).map((r) => r.roundNumber).sort();
    expect(numbers).toEqual([1, 2]);
  });

  // L1: the reset locked the rounds, deleted them and only then wrote the
  // Tournament row; it never re-read the round set. A round-2 generation
  // that held the Tournament row (past markStageActive) committed while the
  // reset waited on that row → a SETUP tournament with an orphan round 2.
  // The reset now locks the rounds, the players and the Tournament row,
  // re-reads the round set and runs again when a round appeared.
  test.each(["generation first", "reset first"] as const)(
    "reset vs generating round 2 (SWISS, %s): never an orphan round, no 5xx",
    async (order) => {
      const { tournament } = await startedSwiss({ chess960: order === "generation first" });
      let rg: Res;
      let rr: Res;
      if (order === "generation first") {
        resetGate(["stamp"]);
        const g = generateRound(tournament.id);
        await gate.firstArrival; // generation holds the Tournament row, round 2 not committed
        [rr, rg] = await Promise.all([resetTournament(tournament.id, tournament.publicSlug), g]);
        expect(rg.status).toBe(201);
      } else {
        resetGate(["audit:TOURNAMENT_RESET", "genPairing"]);
        const r = resetTournament(tournament.id, tournament.publicSlug);
        await gate.firstArrival; // the reset holds the rounds, the players and the Tournament row
        [rg, rr] = await Promise.all([generateRound(tournament.id), r]);
        expect(rg).toEqual({
          status: 409,
          body: { error: "roundsChangedDuringGeneration", code: "ROUNDS_CHANGED_DURING_GENERATION" },
        });
      }
      expect(rr.status).toBe(200);
      expect(rg.status).toBeLessThan(500);
      expect(await db.round.count({ where: { tournamentId: tournament.id } })).toBe(0);
      expect((await db.tournament.findUniqueOrThrow({ where: { id: tournament.id } })).status).toBe("SETUP");
      expect(audits.filter((t) => t === "TOURNAMENT_RESET")).toHaveLength(1);
    },
  );

  // L1, round 1: a reset of a tournament without rounds deletes no round a
  // round-1 generation follows on and keeps its players, so the generation
  // that waited at its Tournament step proceeds. Set to IN_PROGRESS by hand
  // (the generator writes no status then), the reset's SETUP would leave a
  // round 1 in a SETUP tournament: markStageActive moves it to IN_PROGRESS.
  test("reset (first) vs generating round 1 of a tournament set IN_PROGRESS by hand: round 1 in an IN_PROGRESS tournament, no 5xx", async () => {
    const tournament = await createTournament("SWISS", { status: "IN_PROGRESS" });
    await seedField(tournament.id, "SWISS", 8);
    resetGate(["audit:TOURNAMENT_RESET", "genPairing"]);
    const r = resetTournament(tournament.id, tournament.publicSlug);
    await gate.firstArrival; // the reset holds the players and the Tournament row
    const [rg, rr] = await Promise.all([generateRound(tournament.id), r]);

    expect(rr.status).toBe(200);
    expect(rg.status).toBe(201);
    expect(await db.round.count({ where: { tournamentId: tournament.id } })).toBe(1);
    expect((await db.tournament.findUniqueOrThrow({ where: { id: tournament.id } })).status).toBe("IN_PROGRESS");
  });

  // L1: the restore locked the rounds, deleted them, the stages, teams and
  // players, and wrote the Tournament row last without re-reading the round
  // set: a round 2 committed while it waited survived (stage-less, its games
  // cascaded away). Now: rounds → players / stages / teams → Tournament row
  // → round set (re-run when a round appeared) → the deletes.
  test.each(["generation first", "restore first"] as const)(
    "restore vs generating round 2 (SWISS, %s): the restored state is the backup's, no 5xx",
    async (order) => {
      const { tournament } = await startedSwiss({ chess960: order === "generation first" });
      const backup = JSON.parse(JSON.stringify(await buildBackupJson(tournament.id)));
      let rg: Res;
      let rr: Res;
      if (order === "generation first") {
        resetGate(["stamp"]);
        const g = generateRound(tournament.id);
        await gate.firstArrival; // generation holds the Tournament row, round 2 not committed
        [rr, rg] = await Promise.all([restore(tournament.id, backup), g]);
        expect(rg.status).toBe(201);
      } else {
        resetGate(["audit:TOURNAMENT_RESTORED", "genPairing"]);
        const r = restore(tournament.id, backup);
        await gate.firstArrival; // the restore holds rounds, stage, players and the Tournament row
        [rg, rr] = await Promise.all([generateRound(tournament.id), r]);
        // Its Round insert waited on the stage and then failed its key, or
        // its Tournament step found the predecessor round gone.
        expect(rg.status).toBe(409);
        expect(["PARTICIPANTS_CHANGED_DURING_GENERATION", "ROUNDS_CHANGED_DURING_GENERATION"]).toContain(
          (rg.body as { code: string }).code,
        );
      }
      expect(rr.status).toBe(200);
      expect(rg.status).toBeLessThan(500);
      const rounds = await db.round.findMany({ where: { tournamentId: tournament.id }, include: { pairings: true } });
      expect(rounds.map((x) => [x.roundNumber, x.status])).toEqual([[1, "COMPLETED"]]);
      expect(rounds[0].pairings).toHaveLength(4);
      expect(rounds[0].stageId).not.toBeNull();
      expect(audits.filter((t) => t === "TOURNAMENT_RESTORED")).toHaveLength(1);
    },
  );

  // L1: the TRF re-sync deleted the pairings, rounds and players and wrote
  // the Tournament row without re-reading the round set: its player delete
  // waited on a round-2 generation's key shares and then cascaded away that
  // round's games (an orphan round). Now like the restore.
  function resyncInput() {
    return {
      tournament: { ...tournamentDefaults, name: `${RUN} resync`, type: "SWISS", rounds: 3 },
      players: Array.from({ length: 4 }, (_, i) => ({
        pairingNumber: i + 1,
        name: `R${i + 1}`,
        ratingNational: 2000 - i,
        ratingInternational: 0,
        fideId: null,
        federation: null,
        sex: null,
        title: null,
        birthDate: null,
        startingRank: i + 1,
      })),
      rounds: [],
      warnings: [],
      inferredStatus: "SETUP" as const,
    } as unknown as Parameters<typeof refreshTrfImportInput>[1];
  }
  test.each(["generation first", "re-sync first"] as const)(
    "TRF re-sync vs generating round 2 (SWISS, %s): no orphan round, no 5xx",
    async (order) => {
      const { tournament } = await startedSwiss({ chess960: order === "generation first" });
      let rg: Res;
      let resync: Promise<unknown>;
      if (order === "generation first") {
        resetGate(["stamp"]);
        const g = generateRound(tournament.id);
        await gate.firstArrival; // generation holds its pairings' key shares and the Tournament row
        resync = refreshTrfImportInput(tournament.id, resyncInput(), { sourceContentHash: "h" });
        rg = await g;
        expect(rg.status).toBe(201);
      } else {
        resetGate(["resyncDelete", "genPairing"]);
        resync = refreshTrfImportInput(tournament.id, resyncInput(), { sourceContentHash: "h" });
        await gate.firstArrival; // the re-sync holds rounds, players and the Tournament row
        rg = await generateRound(tournament.id);
        expect(rg.status).toBe(409);
      }
      await expect(resync).resolves.toMatchObject({ id: tournament.id });
      expect(rg.status).toBeLessThan(500);
      expect(await db.round.count({ where: { tournamentId: tournament.id } })).toBe(0);
      expect((await db.player.findMany({ where: { tournamentId: tournament.id } })).map((p) => p.name).sort()).toEqual([
        "R1",
        "R2",
        "R3",
        "R4",
      ]);
    },
  );

  // L4: the tournament DELETE took the Tournament row FOR UPDATE first and
  // cascaded into the rounds, while a rounds DELETE holds its round and then
  // waits for the Tournament row: a lock cycle, Postgres aborted one (a
  // 500). The tournament DELETE now locks the rounds (and players, stages,
  // teams) first.
  test.each(["rounds DELETE first", "tournament DELETE first"] as const)(
    "tournament DELETE vs rounds DELETE (%s): one clean outcome, no 5xx",
    async (order) => {
      const { tournament, round } = await individualRound("SWISS");
      let rt: Res;
      let rd: Res;
      if (order === "rounds DELETE first") {
        resetGate(["tournamentLock"]);
        const d = deleteRoundN(tournament.id, 1);
        await gate.firstArrival; // the rounds DELETE holds round 1, the Tournament row next
        [rt, rd] = await Promise.all([deleteTournament(tournament.id, tournament.publicSlug), d]);
        expect(rd.status).toBe(200);
      } else {
        resetGate(["tournamentDelete"]);
        const t = deleteTournament(tournament.id, tournament.publicSlug);
        await firstArrivalOr(2000); // the tournament DELETE holds every round, player, stage and team
        [rd, rt] = await Promise.all([deleteRoundN(tournament.id, 1), t]);
        expect(rd).toEqual({ status: 404, body: { error: "roundNotFound" } });
      }
      expect(rt).toEqual({ status: 200, body: { success: true } });
      expect(rd.status).toBeLessThan(500);
      expect(await db.tournament.findUnique({ where: { id: tournament.id } })).toBeNull();
      expect(await db.round.findUnique({ where: { id: round.id } })).toBeNull();
    },
  );

  /** A KNOCKOUT tournament in SETUP with manual seeding: P1..P4 and its stage. */
  async function manualSeedingKo() {
    const tournament = await createTournament("KNOCKOUT", { status: "SETUP", koGamesPerMatch: 1, koSeedingMethod: "MANUAL" });
    const players = await createPlayers(tournament.id, 4);
    for (const [i, pl] of players.entries()) {
      await db.player.update({ where: { id: pl.id }, data: { ratingNational: 2200 - i * 20 } });
    }
    await db.stage.create({
      data: { tournamentId: tournament.id, index: 0, name: "Main", pairingSystem: "KNOCKOUT", rounds: 0, config: {} },
    });
    return { tournament, players };
  }

  // L2: the manual seeding wrote the players one by one with no lock first:
  // holding one, it waited on a round-1 rating snapshot that held the others
  // and waited on it — a deadlock (a 500). Now it locks every player in one
  // statement first and repeats "no round" under that lock.
  test.each(["seeding first", "generation first"] as const)(
    "manual seeding vs KNOCKOUT round-1 generation (%s): no 5xx, never a seeding change after round 1",
    async (order) => {
      const { tournament, players } = await manualSeedingKo();
      const reversed = [...players].reverse().map((p) => p.id);
      let rs: Res;
      let rg: Res;
      if (order === "seeding first") {
        resetGate(["seedPark"]);
        const sd = seed(tournament.id, reversed);
        await gate.firstArrival; // the seeding holds the players (fixed: all of them; before: the first one written)
        [rg, rs] = await Promise.all([generateRound(tournament.id), sd]);
        expect(rs.status).toBe(200);
        expect(rg.status).toBe(201);
      } else {
        resetGate(["startTournament"]);
        const g = generateRound(tournament.id);
        await gate.firstArrival; // generation holds every player (rating snapshot), not committed
        [rs, rg] = await Promise.all([seed(tournament.id, reversed), g]);
        expect(rg.status).toBe(201);
        expect(rs).toMatchObject({ status: 409, body: { error: "manualSeedingAfterRoundsBlocked", code: "KO_SEEDING_AFTER_START" } });
        const ranks = await db.player.findMany({ where: { tournamentId: tournament.id }, orderBy: { startingRank: "asc" } });
        expect(ranks.map((p) => p.id)).toEqual(players.map((p) => p.id));
      }
      expect(rs.status).toBeLessThan(500);
      expect(rg.status).toBeLessThan(500);
    },
  );

  /**
   * A team tournament of `type` in SETUP: 4 teams × 2 rated players and its
   * stage. `withdrawnTeam`: a fifth team (2 players), withdrawn; `withdrawnReserve`:
   * a third member of team 1 (board 3, a reserve), withdrawn; `chess960`: the
   * Chess960 ROUND stamp (the "stamp" point, after the Tournament step).
   */
  async function teamSetup(
    type: "SWISS_TEAM" | "RR_TEAM" | "KNOCKOUT_TEAM",
    opts: { withdrawnTeam?: boolean; withdrawnReserve?: boolean; chess960?: boolean } = {},
  ) {
    const tournament = await createTournament(type, {
      status: "SETUP",
      boardCount: 2,
      ...(type === "KNOCKOUT_TEAM" ? { koGamesPerMatch: 1, rounds: 0 } : {}),
      ...(opts.chess960 ? { chess960: true, chess960Mode: "ROUND" } : {}),
    });
    const players = await createPlayers(tournament.id, 8 + (opts.withdrawnTeam ? 2 : 0) + (opts.withdrawnReserve ? 1 : 0));
    for (const [i, pl] of players.entries()) {
      await db.player.update({ where: { id: pl.id }, data: { ratingNational: 2200 - i * 20 } });
    }
    const teams = [];
    for (let t = 0; t < 4; t++) {
      const team = await db.team.create({ data: { tournamentId: tournament.id, name: `T${t + 1}`, startingRank: t + 1 } });
      for (let b = 0; b < 2; b++) {
        await db.teamMember.create({ data: { teamId: team.id, playerId: players[t * 2 + b].id, boardNumber: b + 1 } });
      }
      teams.push(team);
    }
    let comeback: (typeof teams)[number] | null = null;
    let next = 8;
    if (opts.withdrawnTeam) {
      comeback = await db.team.create({ data: { tournamentId: tournament.id, name: "T5", startingRank: 5, active: false } });
      for (let b = 0; b < 2; b++) {
        await db.teamMember.create({ data: { teamId: comeback.id, playerId: players[next++].id, boardNumber: b + 1 } });
      }
    }
    let reserve: (typeof players)[number] | null = null;
    if (opts.withdrawnReserve) {
      reserve = players[next++];
      await db.player.update({ where: { id: reserve.id }, data: { active: false } });
      await db.teamMember.create({ data: { teamId: teams[0].id, playerId: reserve.id, boardNumber: 3 } });
    }
    await db.stage.create({
      data: {
        tournamentId: tournament.id,
        index: 0,
        name: "Main",
        pairingSystem: type,
        rounds: type === "KNOCKOUT_TEAM" ? 0 : 3,
        config: {},
      },
    });
    return { tournament, teams, comeback, reserve };
  }

  /** Every team match of the tournament has both teams (no match silently turned into a bye). */
  async function teamMatches(tournamentId: string) {
    return db.teamPairing.findMany({ where: { round: { tournamentId } } });
  }

  // D3: the team DELETE counted the team's matches before its transaction
  // without any lock: a round-1 generation that committed in between was
  // invisible to it; deleting the home team then failed its RESTRICT key (a
  // 500) and deleting the away team silently turned the committed match
  // into a bye. Now: rounds → players → team FOR UPDATE → Tournament row →
  // round set (re-run when a round appeared) → the guard → the delete.
  test.each(["SWISS_TEAM", "RR_TEAM", "KNOCKOUT_TEAM"] as const)(
    "%s: team DELETE waiting on round-1 generation that paired the team → 409, every match keeps both teams, no 5xx",
    async (type) => {
      const { tournament, teams } = await teamSetup(type);
      resetGate(["startTournament"]);
      const g = generateRound(tournament.id);
      await gate.firstArrival; // generation holds the players and its team matches, not committed
      // Delete an away team when there is one (the silent bye), else the last team.
      const victim = teams[teams.length - 1];
      const [rd, rg] = await Promise.all([deleteTeam(tournament.id, victim.id), g]);

      expect(rg.status).toBe(201);
      expect(rd).toMatchObject({ status: 409, body: { error: "cannotDeleteTeamWithPairings", code: "DELETE_TEAM_WITH_GAMES" } });
      expect(await db.team.findUnique({ where: { id: victim.id } })).not.toBeNull();
      const matches = await teamMatches(tournament.id);
      expect(matches.length).toBeGreaterThan(0);
      expect(matches.some((m) => m.homeTeamId === victim.id || m.awayTeamId === victim.id)).toBe(true);
    },
  );

  test.each(["SWISS_TEAM", "RR_TEAM", "KNOCKOUT_TEAM"] as const)(
    "%s: team DELETE committing while round-1 generation pairs the team → generation 409, no round, no 5xx",
    async (type) => {
      const { tournament, teams } = await teamSetup(type);
      resetGate(["audit:TEAM_REMOVED"]);
      const victim = teams[teams.length - 1];
      let d: Promise<Res> | undefined;
      // Between generation's pre-reads (the deleted team is in its engine
      // input) and its transaction: the delete holds its locks, uncommitted.
      backupHooks.PAIRING_GENERATION = async () => {
        d = deleteTeam(tournament.id, victim.id);
        await gate.firstArrival;
      };
      const rg = await generateRound(tournament.id);
      const rd = await d!;

      expect(rd.status).toBe(200);
      expect(rg).toEqual({
        status: 409,
        body: { error: "participantsChangedDuringGeneration", code: "PARTICIPANTS_CHANGED_DURING_GENERATION" },
      });
      expect(await db.round.count({ where: { tournamentId: tournament.id } })).toBe(0);
    },
  );

  // FINDING-13, the team twin: a team reinstated while a team round is
  // generated is seated, or the generation refuses, or the reinstatement
  // answers that the round was paired without it. The team PATCH took no
  // Tournament-row lock and the generation re-checked only withdrawn
  // players: a reinstatement in flight was left out of the round silently
  // (and, committed while the generation held the Tournament row, read its
  // notice before the round was visible). Now the PATCH takes the Tournament
  // row after the Team row, and every team generator's Tournament step
  // (markStageActive) re-reads the teams withdrawn at the prelude's read.
  const ENTRANTS_CHANGED = {
    status: 409,
    body: { error: "entrantsChangedDuringGeneration", code: "ENTRANTS_CHANGED_DURING_GENERATION" },
  };
  const TEAM_GENERATIONS = ["SWISS_TEAM", "RR_TEAM", "KNOCKOUT_TEAM", "SWISS_TEAM by hand", "RR_TEAM by hand", "KNOCKOUT_TEAM by hand"] as const;
  type TeamGeneration = (typeof TEAM_GENERATIONS)[number];
  const teamTypeOf = (g: TeamGeneration) => g.replace(" by hand", "") as "SWISS_TEAM" | "RR_TEAM" | "KNOCKOUT_TEAM";
  const generateTeamRound = (g: TeamGeneration, tournamentId: string) =>
    g.endsWith(" by hand") ? generateManualRound(tournamentId) : generateRound(tournamentId);
  const reinstateTeam = (tournamentId: string, teamId: string) =>
    call(patchTeamRoute(req({ active: true }), { params: Promise.resolve({ id: tournamentId, teamId }) }));
  /** Runs `start` between the generation's auto-backup and its prelude reads (whichever backup the generation takes). */
  function beforeGenerationReads(start: () => Promise<void>) {
    backupHooks.PAIRING_GENERATION = start;
    backupHooks.BLOCK_OVERRIDE = start;
  }

  test.each(TEAM_GENERATIONS)(
    "%s: a team reinstated while round 1 is generated without it (the reinstatement holds the Tournament row) → generation 409, no round",
    async (g) => {
      const { tournament, comeback } = await teamSetup(teamTypeOf(g), { withdrawnTeam: true });
      resetGate(["audit:TEAM_UPDATED"]);
      let reinstate: Promise<Res> | undefined;
      beforeGenerationReads(async () => {
        reinstate = reinstateTeam(tournament.id, comeback!.id);
        await gate.firstArrival; // the reinstatement holds the Team and Tournament rows, uncommitted
      });
      const rg = await generateTeamRound(g, tournament.id);
      const rp = await reinstate!;

      expect(rp.status).toBe(200);
      expect(rg).toEqual(ENTRANTS_CHANGED);
      expect(await db.round.count({ where: { tournamentId: tournament.id } })).toBe(0);
      expect((await db.team.findUniqueOrThrow({ where: { id: comeback!.id } })).active).toBe(true);
    },
  );

  test.each(TEAM_GENERATIONS)(
    "%s: a team reinstated while the generation holds the Tournament row → the round without it; the reinstatement waits and answers (Swiss team: REINSTATED_OPEN_ROUND)",
    async (g) => {
      const { tournament, comeback } = await teamSetup(teamTypeOf(g), { withdrawnTeam: true, chess960: true });
      resetGate(["stamp"]);
      const generation = generateTeamRound(g, tournament.id);
      await gate.firstArrival; // the generation is past its Tournament step, not committed
      const [rg, rp] = await Promise.all([generation, reinstateTeam(tournament.id, comeback!.id)]);

      expect(rg.status).toBe(201);
      expect(rp.status).toBe(200);
      const matches = await teamMatches(tournament.id);
      expect(matches.some((m) => m.homeTeamId === comeback!.id || m.awayTeamId === comeback!.id)).toBe(false);
      const notice = (rp.body as { notice?: { code: string; params?: Record<string, unknown> } | null }).notice ?? null;
      if (teamTypeOf(g) === "SWISS_TEAM") {
        // The round was visible to the notice read: it waited for the commit.
        expect(notice).toMatchObject({ code: "REINSTATED_OPEN_ROUND" });
      } else {
        // A team round robin / bracket keeps its schedule: no notice, as for
        // a player reinstated there (late-entry/reinstated.ts, Swiss only).
        expect(notice).toBeNull();
      }
    },
  );

  // A roster member is a Player row of the tournament: the player path
  // (withdrawnParticipantIds, the player PATCH's Tournament lock) covers it.
  test("SWISS_TEAM: a roster player reinstated while round 1 is generated (the reinstatement holds the Tournament row) → generation 409, no round", async () => {
    const { tournament, reserve } = await teamSetup("SWISS_TEAM", { withdrawnReserve: true });
    resetGate(["audit:PLAYER_REINSTATED"]);
    let reinstate: Promise<Res> | undefined;
    beforeGenerationReads(async () => {
      reinstate = call(
        patchPlayerRoute(req({ active: true }), { params: Promise.resolve({ id: tournament.id, playerId: reserve!.id }) }),
      );
      await gate.firstArrival; // the reinstatement holds the Player and Tournament rows, uncommitted
    });
    const rg = await generateRound(tournament.id);
    const rp = await reinstate!;

    expect(rp.status).toBe(200);
    expect(rg).toEqual(ENTRANTS_CHANGED);
    expect(await db.round.count({ where: { tournamentId: tournament.id } })).toBe(0);
  });
});
