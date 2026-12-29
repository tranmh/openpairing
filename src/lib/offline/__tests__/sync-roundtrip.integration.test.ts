/**
 * The round-trip property of the offline sync (docs/plans/offline-single-
 * binary.md, quality gate rule 3; Phase 3a) — two real PostgreSQL databases:
 *
 * - B, the laptop: `@/lib/db` (DATABASE_URL). Every change is made through
 *   the REAL routes and lib writers, driven in-process by the e2e ApiDriver
 *   (helpers/in-process-api.ts) with the e2e data builders.
 * - A, the server: a second client on SYNC_SERVER_DATABASE_URL.
 *
 * Per tournament configuration — all seven types, both knockout grand-final
 * variants and double elimination, stage pipelines (Swiss and WAM with an
 * appended knockout stage), a WAM with groups, team types with rosters:
 *
 *  1. seed it on B and move it to A id-keeping (`importSyncPayload`): the
 *     server's tournament;
 *  2. check it out on A (`checkoutTx`) and import the checkout's payload on B
 *     (what the binary does): B's backup equals A's, ids included;
 *  3. change B through the routes (results, rounds generated, a withdrawal,
 *     a late entry, a round deleted and generated again, a conversion);
 *  4. push B's payload to A (`runPush`), then check in without changes;
 *  5. `buildBackupJson(…, { syncIds: true })` of A and of B are equal,
 *     including every row id (modulo `exportedAt`).
 *
 * Results are seeded random; the seed is printed (and again on failure).
 * Runs only under `npm run test:integration` with DATABASE_URL and
 * SYNC_SERVER_DATABASE_URL set to two throwaway databases with the
 * migrations applied.
 */
import "dotenv/config";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";

const session = { user: { id: "", role: "ADMIN" } };
vi.mock("@/lib/auth", () => ({ auth: vi.fn(async () => (session.user.id ? { ...session, expires: "2099-01-01" } : null)) }));
vi.mock("next/cache", () => ({
  revalidateTag: vi.fn(),
  revalidatePath: vi.fn(),
  unstable_cache: (fn: unknown) => fn,
  updateTag: vi.fn(),
}));
vi.mock("next/headers", () => ({
  headers: vi.fn(async () => new Headers()),
  cookies: vi.fn(async () => ({ get: () => undefined, getAll: () => [], has: () => false, set: () => {}, delete: () => {} })),
}));

import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { buildBackupJson } from "@/lib/backup";
import { deleteTournamentChildren } from "@/lib/backup-restore";
import { checkoutTx } from "../checkout";
import { importSyncPayload } from "../import-sync";
import { runPush } from "../push-apply";
import { buildSyncPayload, overTheWire, readSyncVersion, type SyncPayload } from "../sync-payload";
import { SYNC_COLUMNS_OMIT } from "../sync-columns";
import { inProcessDriver } from "./helpers/in-process-api";
import { TournamentBuilder } from "../../../../e2e/data/tournament-builder";
import { generatePlayers } from "../../../../e2e/data/player-builder";
import { generateTeams } from "../../../../e2e/data/team-builder";
import type { PairingData, RoundData, TeamPairingData } from "../../../../e2e/drivers/tournament-driver";

const haveDbs = Boolean(process.env.DATABASE_URL && process.env.SYNC_SERVER_DATABASE_URL);
const RUN = `zz-sync-rt-${Date.now()}`;
const SEED = Number(process.env.SYNC_RT_SEED ?? Date.now() % 100000);

let server: PrismaClient;
let serverUserId = "";
const created: string[] = [];
const driver = inProcessDriver();

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Rng = () => number;

const raw = (method: string, path: string, body?: unknown) => driver.rawRequest(method, path, body);

/** POST …/rounds (generation), asserted 201. */
async function generate(tid: string, query = ""): Promise<RoundData[]> {
  const res = await raw("POST", `/api/tournaments/${tid}/rounds${query}`);
  expect(res.status, `generate ${tid}: ${JSON.stringify(res.body)}`).toBe(201);
  return Array.isArray(res.body) ? (res.body as RoundData[]) : [res.body as RoundData];
}

/** Enter a result on every open game of the round (decisive for brackets). */
async function play(tid: string, n: number, rng: Rng, decisive: boolean | "stronger" = false): Promise<void> {
  const round = await driver.getRound(tid, n);
  if (decisive === "stronger") {
    // No tie in a group table: the higher seed always wins (a cut needs no override).
    const rank = new Map((await driver.getPlayers(tid)).map((p) => [p.id, p.startingRank]));
    const results = ((round.pairings ?? []) as PairingData[])
      .filter((p) => p.blackPlayerId && (!p.result || p.result === "NOT_PLAYED"))
      .map((p) => ({
        pairingId: p.id,
        result: (rank.get(p.whitePlayerId) ?? 0) < (rank.get(p.blackPlayerId!) ?? 0) ? "WHITE_WIN" : "BLACK_WIN",
      }));
    if (results.length) await driver.submitResults(tid, n, results);
    return;
  }
  const options = decisive ? ["WHITE_WIN", "BLACK_WIN"] : ["WHITE_WIN", "BLACK_WIN", "DRAW"];
  if (round.teamPairings && round.teamPairings.length > 0) {
    // A knockout team match must not end level: board 1 decides, the others random.
    const boardResults = (round.teamPairings as TeamPairingData[])
      .filter((tp) => tp.awayTeam)
      .flatMap((tp) =>
        tp.boardPairings
          .filter((bp) => bp.blackPlayerId !== null && (!bp.result || bp.result === "NOT_PLAYED"))
          .map((bp, i) => ({ boardPairingId: bp.id, result: decisive && i === 0 ? "WHITE_WIN" : decisive ? "DRAW" : options[Math.floor(rng() * options.length)] })),
      );
    if (boardResults.length) await driver.submitBoardResults(tid, n, boardResults);
    return;
  }
  const results = ((round.pairings ?? []) as PairingData[])
    .filter((p) => p.blackPlayerId && (!p.result || p.result === "NOT_PLAYED"))
    .map((p) => ({ pairingId: p.id, result: options[Math.floor(rng() * options.length)] }));
  if (results.length) await driver.submitResults(tid, n, results);
  if (process.env.SYNC_RT_DEBUG) {
    const after = await driver.getRound(tid, n);
    console.log(JSON.stringify({ n, status: (after as { status?: string }).status, results, pairings: after.pairings?.map((p) => [p.id, p.result, p.blackPlayerId]) }));
  }
}

/** Play every round that is not completed (a double elimination pairs two brackets at once). */
async function playOpen(tid: string, rng: Rng, decisive: boolean | "stronger" = false): Promise<void> {
  for (let n = 1; n <= 20; n++) {
    const res = await raw("GET", `/api/tournaments/${tid}/rounds/${n}`);
    if (res.status === 404) return;
    if ((res.body as { status?: string }).status !== "COMPLETED") await play(tid, n, rng, decisive);
  }
}

async function setUpTeams(tid: string, teamCount: number, perTeam: number) {
  await driver.addPlayersBulk(tid, generatePlayers(teamCount * perTeam));
  const players = await driver.getPlayers(tid);
  for (const team of generateTeams(teamCount, perTeam, players)) {
    const t = await driver.createTeam(tid, { name: team.name, shortName: team.shortName });
    await driver.assignMembers(tid, t.id, team.memberAssignments);
  }
}

async function convertToKnockout(tid: string, cutSize: number) {
  const res = await raw("PUT", `/api/tournaments/${tid}`, {
    action: "convertType",
    targetType: "KNOCKOUT",
    cutSize,
    acknowledge: ["CONVERT_AFTER_ROUNDS"],
  });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
}

/** The backup of a tournament with ids, without its export time. */
async function snapshot(client: PrismaClient, tid: string) {
  const json = await buildBackupJson(tid, { syncIds: true, client });
  if (!json) throw new Error(`tournament ${tid} not found`);
  const { exportedAt: _e, ...rest } = json as unknown as Record<string, unknown>;
  void _e;
  return rest;
}


/** The first path where two JSON values differ ("" when equal), for a readable failure. */
function firstDifference(a: unknown, b: unknown, path = "$"): string {
  if (Object.is(a, b)) return "";
  if (typeof a !== typeof b || a === null || b === null || typeof a !== "object") {
    return `${path}: ${JSON.stringify(a)?.slice(0, 120)} ≠ ${JSON.stringify(b)?.slice(0, 120)}`;
  }
  if (Array.isArray(a) !== Array.isArray(b)) return `${path}: array ≠ object`;
  if (Array.isArray(a) && Array.isArray(b) && a.length !== b.length) return `${path}.length: ${a.length} ≠ ${b.length}`;
  const keys = [...new Set([...Object.keys(a as object), ...Object.keys(b as object)])].sort();
  for (const k of keys) {
    const d = firstDifference((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], Array.isArray(a) ? `${path}[${k}]` : `${path}.${k}`);
    if (d) return d;
  }
  return "";
}

/** Laptop and server hold the same tournament, ids included (the backup with ids). */
async function expectSameTournament(laptop: PrismaClient, srv: PrismaClient, tid: string, when: string): Promise<void> {
  const [l, r] = await Promise.all([snapshot(laptop, tid), snapshot(srv, tid)]);
  const diff = firstDifference(l, r);
  expect(diff, `${when}: first difference (laptop ≠ server)`).toBe("");
}

/** A result on every open game of round `n` from `results` (cycled), via the rounds PATCH. */
async function playWith(tid: string, n: number, results: string[]): Promise<void> {
  const round = await driver.getRound(tid, n);
  const open = ((round.pairings ?? []) as PairingData[]).filter((p) => p.blackPlayerId && (!p.result || p.result === "NOT_PLAYED"));
  if (open.length) await driver.submitResults(tid, n, open.map((p, i) => ({ pairingId: p.id, result: results[i % results.length] })));
}

interface Scenario {
  name: string;
  seed: (rng: Rng) => Promise<string>;
  mutate: (tid: string, rng: Rng) => Promise<void>;
}

const knockout = (
  name: string,
  ko: Parameters<TournamentBuilder["knockout"]>[0],
): Scenario => ({
  name,
  seed: async (rng) => {
    const t = await driver.createTournament(new TournamentBuilder().knockout(ko).build());
    await driver.addPlayersBulk(t.id, generatePlayers(8));
    await generate(t.id);
    await play(t.id, 1, rng, true);
    return t.id;
  },
  mutate: async (tid, rng) => {
    for (let step = 0; step < 2; step++) {
      await generate(tid);
      await playOpen(tid, rng, true);
    }
  },
});

const SCENARIOS: Scenario[] = [
  {
    name: "SWISS: withdrawal, late entry, a round deleted and generated again",
    seed: async (rng) => {
      const t = await driver.createTournament(new TournamentBuilder().swiss().withRounds(6).build());
      await driver.addPlayersBulk(t.id, generatePlayers(10));
      for (let n = 1; n <= 2; n++) {
        await generate(t.id);
        await play(t.id, n, rng);
      }
      return t.id;
    },
    mutate: async (tid, rng) => {
      const players = await driver.getPlayers(tid);
      const withdrawn = await raw("PATCH", `/api/tournaments/${tid}/players/${players[3].id}`, { active: false });
      expect(withdrawn.status, JSON.stringify(withdrawn.body)).toBe(200);
      await generate(tid);
      await play(tid, 3, rng);
      const late = await raw("POST", `/api/tournaments/${tid}/players`, {
        name: "Late, Laura",
        ratingNational: 1500,
        missedRounds: [1, 2, 3].map((roundNumber) => ({ roundNumber, result: "ZERO_POINT_BYE" })),
      });
      expect(late.status, JSON.stringify(late.body)).toBeLessThan(300);
      await generate(tid);
      await driver.deleteRound(tid, 4);
      await generate(tid);
      // A pairing edit by hand: board 1's colours swapped (an explained block accepted).
      const [first] = (await driver.getRound(tid, 4)).pairings as PairingData[];
      const edit = { updates: [{ pairingId: first.id, whitePlayerId: first.blackPlayerId, blackPlayerId: first.whitePlayerId, boardNumber: first.boardNumber }] };
      let edited = await raw("PATCH", `/api/tournaments/${tid}/rounds/4/pairings`, edit);
      const blockCode = (edited.body as { block?: { code?: string; overridable?: boolean } }).block;
      if (edited.status === 409 && blockCode?.overridable) {
        edited = await raw("PATCH", `/api/tournaments/${tid}/rounds/4/pairings?ack=${blockCode.code}`, edit);
      }
      expect(edited.status, JSON.stringify(edited.body)).toBe(200);
      await play(tid, 4, rng);
    },
  },
  {
    name: "ROUND_ROBIN: the schedule played on",
    seed: async (rng) => {
      const t = await driver.createTournament(new TournamentBuilder().roundRobin().withRounds(5).build());
      await driver.addPlayersBulk(t.id, generatePlayers(6));
      await generate(t.id);
      await play(t.id, 1, rng);
      return t.id;
    },
    mutate: async (tid, rng) => {
      for (let n = 2; n <= 4; n++) await play(tid, n, rng);
    },
  },
  {
    name: "WAM with groups → appended knockout stage (stage pipeline)",
    seed: async (rng) => {
      const t = await driver.createTournament(new TournamentBuilder().wam().build());
      await driver.addPlayersBulk(t.id, generatePlayers(8, { groupSplit: ["A", "A", "A", "A", "B", "B", "B", "B"] }));
      await generate(t.id, "?force=1");
      await play(t.id, 1, rng, "stronger");
      return t.id;
    },
    mutate: async (tid, rng) => {
      for (let n = 2; n <= 3; n++) await play(tid, n, rng, "stronger");
      await convertToKnockout(tid, 4);
      await generate(tid);
      await play(tid, 4, rng, true);
    },
  },
  {
    name: "SWISS → appended knockout stage after rounds (stage pipeline)",
    seed: async (rng) => {
      const t = await driver.createTournament(new TournamentBuilder().swiss().withRounds(5).build());
      await driver.addPlayersBulk(t.id, generatePlayers(8));
      await generate(t.id);
      // Decisive rounds: 8 players after three of them score 3 / 2 2 2 / 1 1 1 / 0,
      // so the cut of 4 has no tie to settle (a random draw made the cut wait
      // for the arbiter, STAGE_TRANSITION_PENDING, with about a third of the seeds).
      await play(t.id, 1, rng, true);
      return t.id;
    },
    mutate: async (tid, rng) => {
      for (let n = 2; n <= 3; n++) {
        await generate(tid);
        await play(tid, n, rng, true);
      }
      await convertToKnockout(tid, 4);
      await generate(tid);
      await play(tid, 4, rng, true);
    },
  },
  {
    name: "SWISS (JaVaFo): forfeits, a requested bye, withdrawal and reinstatement, a colour swap, a full regenerate, a reopen",
    seed: async (rng) => {
      const t = await driver.createTournament(new TournamentBuilder().swiss().withEngine("JAVAFO").withRounds(6).build());
      await driver.addPlayersBulk(t.id, generatePlayers(9));
      await generate(t.id);
      await play(t.id, 1, rng);
      return t.id;
    },
    mutate: async (tid, rng) => {
      const players = await driver.getPlayers(tid);
      // A requested half-point bye for round 2, then forfeits.
      await generate(tid);
      const excl = await raw("PUT", `/api/tournaments/${tid}/rounds/2/exclusions`, { playerIds: [players[5].id] });
      expect(excl.status, JSON.stringify(excl.body)).toBe(200);
      const regen2 = await raw("POST", `/api/tournaments/${tid}/rounds/2/regenerate`, {});
      expect(regen2.status, JSON.stringify(regen2.body)).toBeLessThan(300);
      await playWith(tid, 2, ["WHITE_WIN_FORFEIT", "BLACK_WIN_FORFEIT", "DOUBLE_FORFEIT", "DRAW"]);
      // Withdrawn for round 3, reinstated for round 4.
      expect((await raw("PATCH", `/api/tournaments/${tid}/players/${players[2].id}`, { active: false })).status).toBe(200);
      await generate(tid);
      // Board 1's colours swapped, then the whole round paired again (no result yet).
      const [b1] = (await driver.getRound(tid, 3)).pairings as PairingData[];
      let swap = await raw("POST", `/api/tournaments/${tid}/rounds/3/pairings/swap-colors`, { pairingIds: [b1.id] });
      const swapBlock = (swap.body as { block?: { code?: string; overridable?: boolean } }).block;
      if (swap.status === 409 && swapBlock?.overridable) {
        swap = await raw("POST", `/api/tournaments/${tid}/rounds/3/pairings/swap-colors?ack=${swapBlock.code}`, { pairingIds: [b1.id] });
      }
      expect(swap.status, JSON.stringify(swap.body)).toBeLessThan(300);
      // The swap made the round hand-made: the regenerate asks for the acknowledgement.
      const regen = await raw("POST", `/api/tournaments/${tid}/rounds/3/regenerate?ack=REGENERATE_HAND_MADE_ROUND`, {});
      expect(regen.status, JSON.stringify(regen.body)).toBeLessThan(300);
      await play(tid, 3, rng);
      expect((await raw("PATCH", `/api/tournaments/${tid}/players/${players[2].id}`, { active: true })).status).toBe(200);
      // Round 3 reopened, one result changed, completed again.
      const reopened = await raw("PATCH", `/api/tournaments/${tid}/rounds/3`, { action: "reopen" });
      expect(reopened.status, JSON.stringify(reopened.body)).toBe(200);
      const [first] = ((await driver.getRound(tid, 3)).pairings as PairingData[]).filter((p) => p.blackPlayerId);
      await driver.submitResults(tid, 3, [{ pairingId: first.id, result: first.result === "DRAW" ? "WHITE_WIN" : "DRAW" }]);
      await generate(tid);
      await play(tid, 4, rng);
    },
  },
  {
    name: "SWISS converted to ROUND_ROBIN before round 1, then played; tiebreaks, categories and prizes edited",
    seed: async () => {
      const t = await driver.createTournament(new TournamentBuilder().swiss().withRounds(5).build());
      await driver.addPlayersBulk(t.id, generatePlayers(6));
      return t.id;
    },
    mutate: async (tid, rng) => {
      const conv = await raw("PUT", `/api/tournaments/${tid}`, { action: "convertType", targetType: "ROUND_ROBIN" });
      expect(conv.status, JSON.stringify(conv.body)).toBe(200);
      await driver.setTiebreaks(tid, [
        { type: "POINTS", priority: 1 },
        { type: "SONNEBORN_BERGER", priority: 2 },
      ]);
      await driver.setCategories(tid, [{ type: "RATING", name: "U2000", maxValue: 2000, priority: 1 }]);
      await driver.setPrizes(tid, [
        { place: 1, amount: 100 },
        { place: 2, amount: 50 },
      ]);
      await generate(tid);
      for (let n = 1; n <= 2; n++) await play(tid, n, rng);
    },
  },
  {
    name: "KNOCKOUT single with a tiebreak sub-round (blitz / Armageddon)",
    seed: async () => {
      const t = await driver.createTournament({ ...new TournamentBuilder().knockout().build(), koTiebreakPolicy: "BLITZ_ARMAGEDDON" });
      await driver.addPlayersBulk(t.id, generatePlayers(4));
      return t.id;
    },
    mutate: async (tid, rng) => {
      await generate(tid);
      // Board 1 drawn: its match goes to a tiebreak sub-round.
      await playWith(tid, 1, ["DRAW", "WHITE_WIN"]);
      await generate(tid);
      await playOpen(tid, rng, true);
      await generate(tid);
      await playOpen(tid, rng, true);
    },
  },
  {
    name: "SWISS_TEAM: a lineup edit (a reserve on board 1), then played on",
    seed: async (rng) => {
      const t = await driver.createTournament(new TournamentBuilder().swissTeam(2).withRounds(4).build());
      await setUpTeams(t.id, 4, 3);
      await generate(t.id);
      await play(t.id, 1, rng);
      return t.id;
    },
    mutate: async (tid, rng) => {
      await generate(tid);
      const round = await driver.getRound(tid, 2);
      const teams = await driver.getTeams(tid);
      const match = (round.teamPairings as TeamPairingData[]).find((tp) => tp.awayTeam)!;
      const home = teams.find((t) => t.id === (match as unknown as { homeTeamId: string }).homeTeamId)!;
      const seated = new Set(match.boardPairings.flatMap((bp) => [bp.whitePlayerId, bp.blackPlayerId]));
      const reserve = home.members.map((m) => m.playerId).find((id) => !seated.has(id));
      const board = match.boardPairings.find((bp) => home.members.some((m) => m.playerId === bp.whitePlayerId));
      if (reserve && board && board.blackPlayerId) {
        const res = await raw("PATCH", `/api/tournaments/${tid}/rounds/2`, {
          boardPlayerUpdates: [{ boardPairingId: board.id, whitePlayerId: reserve, blackPlayerId: board.blackPlayerId }],
        });
        expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
      }
      await play(tid, 2, rng);
      await generate(tid);
      await play(tid, 3, rng);
    },
  },
  knockout("KNOCKOUT single elimination with third place", { bracketFormat: "SINGLE_ELIMINATION", thirdPlaceMatch: true }),
  knockout("KNOCKOUT double elimination, single final", { bracketFormat: "DOUBLE_ELIMINATION", grandFinalMode: "SINGLE_FINAL" }),
  knockout("KNOCKOUT double elimination, bracket reset", { bracketFormat: "DOUBLE_ELIMINATION", grandFinalMode: "BRACKET_RESET" }),
  {
    name: "SWISS_TEAM with a reserve on each roster",
    seed: async (rng) => {
      const t = await driver.createTournament(new TournamentBuilder().swissTeam(2).withRounds(4).build());
      await setUpTeams(t.id, 4, 3);
      await generate(t.id);
      await play(t.id, 1, rng);
      return t.id;
    },
    mutate: async (tid, rng) => {
      for (let n = 2; n <= 3; n++) {
        await generate(tid);
        await play(tid, n, rng);
      }
    },
  },
  {
    name: "RR_TEAM",
    seed: async (rng) => {
      const t = await driver.createTournament(new TournamentBuilder().rrTeam(2).withRounds(3).build());
      await setUpTeams(t.id, 4, 2);
      await generate(t.id);
      await play(t.id, 1, rng);
      return t.id;
    },
    mutate: async (tid, rng) => {
      for (let n = 2; n <= 3; n++) await play(tid, n, rng);
    },
  },
  {
    name: "KNOCKOUT_TEAM",
    seed: async (rng) => {
      const t = await driver.createTournament(new TournamentBuilder().knockoutTeam(2).build());
      await setUpTeams(t.id, 4, 2);
      await generate(t.id);
      await play(t.id, 1, rng, true);
      return t.id;
    },
    mutate: async (tid, rng) => {
      await generate(tid);
      await play(tid, 2, rng, true);
    },
  },
];

describe.skipIf(!haveDbs)("offline sync round trip (two real databases)", () => {
  beforeAll(async () => {
    server = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.SYNC_SERVER_DATABASE_URL }), omit: SYNC_COLUMNS_OMIT }) as unknown as PrismaClient;
    const localUser = await db.user.create({ data: { email: `${RUN}@example.invalid`, name: "Laptop owner", role: "ADMIN" } });
    session.user.id = localUser.id;
    serverUserId = (await server.user.create({ data: { email: `${RUN}@example.invalid`, name: "Arbiter", role: "ARBITER" } })).id;
    console.log(`[sync-roundtrip] seed ${SEED} (rerun with SYNC_RT_SEED=${SEED})`);
  });

  afterAll(async () => {
    for (const id of created) {
      await server.tournament.deleteMany({ where: { id } }).catch(() => {});
      await db.tournament.deleteMany({ where: { id } }).catch(() => {});
    }
    await server?.user.deleteMany({ where: { email: `${RUN}@example.invalid` } }).catch(() => {});
    await db.user.deleteMany({ where: { email: `${RUN}@example.invalid` } }).catch(() => {});
    await server?.$disconnect();
  });

  test.each(SCENARIOS.map((s, i) => [s.name, s, i] as const))("%s", async (_name, scenario, index) => {
    const rng = mulberry32(SEED + index);
    try {
      // 1. The server's tournament: seeded on B, moved to A with its ids.
      const tid = await scenario.seed(rng);
      created.push(tid);
      const seeded = overTheWire(await buildSyncPayload(tid));
      await importSyncPayload(server, seeded as SyncPayload, { createdById: serverUserId, healStages: false });
      await db.$transaction(async (tx) => {
        await deleteTournamentChildren(tx, tid);
        await tx.tournament.delete({ where: { id: tid } });
      });

      // 2. Checkout on A, imported on B as the binary does.
      const checkout = await server.$transaction((tx) => checkoutTx(tx, { tournamentId: tid, userId: serverUserId, device: "rt-laptop" }));
      if (checkout.kind !== "checkedOut") throw new Error(`checkout refused: ${JSON.stringify(checkout)}`);
      await importSyncPayload(db, overTheWire(checkout.payload), { createdById: session.user.id });
      await expectSameTournament(db, server, tid, "after the checkout import");

      // 3. The laptop's work, through the real routes.
      await scenario.mutate(tid, rng);

      // 4. Push.
      const client = await readSyncVersion(server);
      const payload = overTheWire(await buildSyncPayload(tid));
      const pushed = await runPush(server, {
        tournamentId: tid,
        payload: payload as SyncPayload,
        userId: serverUserId,
        pushId: `rt-push-${index}-${SEED}`,
        baseRevision: checkout.syncRevision,
        client,
        release: false,
      });
      expect(pushed.kind, JSON.stringify(pushed)).toBe("applied");

      // 5. The server holds exactly the laptop's tournament, ids included.
      await expectSameTournament(db, server, tid, "after the push");

      // Check in without changes: only the lock goes.
      const checkin = await runPush(server, {
        tournamentId: tid,
        payload: null,
        userId: serverUserId,
        pushId: `rt-in-${index}-${SEED}`,
        baseRevision: checkout.syncRevision + 1,
        client,
        release: true,
      });
      expect(checkin.kind, JSON.stringify(checkin)).toBe("applied");
      expect((await server.tournament.findUniqueOrThrow({ where: { id: tid }, select: { checkedOutAt: true } })).checkedOutAt).toBeNull();
      await expectSameTournament(db, server, tid, "after the check-in");
    } catch (err) {
      console.error(`[sync-roundtrip] "${scenario.name}" failed with seed ${SEED} (SYNC_RT_SEED=${SEED})`);
      throw err;
    }
  }, 180_000);
});
