/**
 * The hand-made round for all seven tournament types —
 * POST /api/tournaments/[id]/rounds?manual=1 (docs/plans/arbiter-flexibility.md,
 * Phase 2). KNOCKOUT appears in its three configurations (single elimination;
 * double elimination with SINGLE_FINAL and with BRACKET_RESET).
 *
 * Per type: what the round is (bye rows / an empty round / a bracket round
 * with the next koRoundIndex), and every block a hand-made round may accept —
 * refused without the acknowledgement (409, overridable, the manual
 * consequence), accepted with it (BLOCK_OVERRIDE backup before the writes,
 * BLOCK_OVERRIDDEN audit, ROUND_GENERATED with the type's manual mode). A
 * pending stage transition and a type changed meanwhile are never lifted.
 */
import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({
      body,
      status: init?.status ?? 200,
    })),
  },
}));
vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentAccess: vi.fn(),
}));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));
vi.mock("@/lib/backup", () => ({ createAutoBackup: vi.fn() }));
vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn(),
  userActor: vi.fn(() => ({ kind: "USER", id: "u1" })),
}));
vi.mock("@/lib/notify/round-published", () => ({
  notifyRoundPublished: vi.fn(async () => undefined),
}));
vi.mock("@/lib/pairing/preflight-sort-check", () => ({
  checkPairingOrder: vi.fn(async () => null),
}));
vi.mock("@/lib/pairing/rating-snapshot", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/pairing/rating-snapshot")>()),
  snapshotTournamentRatings: vi.fn(async () => undefined),
}));

const generatePairings = vi.fn();
vi.mock("@/lib/pairing/engine", () => ({
  getPairingEngine: vi.fn(() => ({ generatePairings, generatePairingsWithTrf: generatePairings })),
}));

interface FakeRound {
  id: string;
  roundNumber: number;
  status: string;
  koBracketType?: string | null;
  koRoundIndex?: number | null;
  koTiebreakStage?: string | null;
}

let rounds: FakeRound[] = [];

const tournamentFindUnique = vi.fn();
const roundFindUnique = vi.fn();
const playerFindMany = vi.fn();
const playerCount = vi.fn();
const teamCount = vi.fn();
const excludedRoundFindMany = vi.fn();
const stageFindMany = vi.fn();
const stageUpdate = vi.fn();
const stageGroupFindMany = vi.fn(async () => []);
const transaction = vi.fn();
const txRoundCreate = vi.fn();
const txRoundUpdate = vi.fn();
const txPairingCreate = vi.fn();
const txTournamentUpdate = vi.fn();
let queryRawType: string | null = null;

/** round.findFirst, answered from `rounds` by the shape of the query. */
async function roundFindFirst(args: { where: Record<string, unknown>; orderBy?: Record<string, string> }) {
  const where = args.where;
  const status = where.status as unknown;
  if (status === "PENDING") return null; // no placeholder
  if (status && typeof status === "object" && "notIn" in (status as object)) {
    const open = rounds
      .filter((r) => r.status !== "COMPLETED" && r.status !== "PENDING")
      .sort((a, b) => a.roundNumber - b.roundNumber);
    return open[0] ?? null;
  }
  if (where.koBracketType) {
    const side = rounds
      .filter((r) => r.koBracketType === where.koBracketType && !r.koTiebreakStage)
      .sort((a, b) => (b.koRoundIndex ?? 0) - (a.koRoundIndex ?? 0));
    return side[0] ?? null;
  }
  const paired = rounds.filter((r) => r.status !== "PENDING").sort((a, b) => b.roundNumber - a.roundNumber);
  return paired[0] ?? null;
}

vi.mock("@/lib/db", () => ({
  db: {
    // No further stages, no groups (src/lib/follow-up, swiss-groups).
    tournamentFollowUp: { findUnique: async () => null, findFirst: async () => null, findMany: async () => [], count: async () => 0 },
    stage: {
      findMany: (...a: unknown[]) => stageFindMany(...a),
      update: (...a: unknown[]) => stageUpdate(...a),
    },
    stageGroup: { findMany: () => stageGroupFindMany(), count: async () => 0 },
    tournament: { findUnique: (...a: unknown[]) => tournamentFindUnique(...a) },
    round: {
      findFirst: (a: never) => roundFindFirst(a),
      findMany: vi.fn(async () => []),
      findUnique: (...a: unknown[]) => roundFindUnique(...a),
      count: vi.fn(async () => 0),
    },
    excludedRound: { findMany: (...a: unknown[]) => excludedRoundFindMany(...a) },
    player: {
      findMany: (...a: unknown[]) => playerFindMany(...a),
      count: (...a: unknown[]) => playerCount(...a),
    },
    team: {
      count: (...a: unknown[]) => teamCount(...a),
      // The prelude's read of the withdrawn teams (team types): none here.
      findMany: vi.fn(async () => []),
    },
    $transaction: (...a: unknown[]) => transaction(...a),
  },
}));

import { wireStageMirror } from "./helpers/stage-mock";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { createAutoBackup } from "@/lib/backup";
import { logAudit } from "@/lib/audit";
import { withCreateMany } from "@/test/create-many-adapter";

const mockAuth = vi.mocked(requireTournamentAccess);
const mockBackup = vi.mocked(createAutoBackup);
const mockLogAudit = vi.mocked(logAudit);

type BlockBody = {
  error: string;
  code: string;
  block: { code: string; overridable: boolean; ack: string | null; consequence: string | null; workarounds: { id: string }[] };
};

const BASE = {
  id: "t1",
  status: "IN_PROGRESS",
  rounds: 3,
  pointsForBye: 1,
  pointsForRequestedBye: 0.5,
  pairingEngine: "BBP_PAIRINGS",
  sortingDisplay: "NATIONAL_RATING",
  unratedHandling: "KEEP",
  unratedDefaultRating: null,
  fideRatingType: "STANDARD",
  fideMode: "OFF",
  chess960: false,
  rrMode: "standard",
  koBracketFormat: "SINGLE_ELIMINATION",
  koGrandFinalMode: null,
  koTotalRounds: 2,
  boardCount: 2,
};

interface TypeCase {
  label: string;
  tournament: Record<string, unknown>;
  team: boolean;
  /** The round's extra columns. */
  roundData: Record<string, unknown>;
  mode: string;
  /** Rounds played so far: the next one is round 3. */
  played: FakeRound[];
  /** ?bracket= for double elimination. */
  query?: string;
  /** Round robin / WAM: the schedule is finished. */
  schedule: boolean;
}

const KO_PLAYED: FakeRound[] = [
  { id: "r1", roundNumber: 1, status: "COMPLETED", koBracketType: "WINNER", koRoundIndex: 0 },
  { id: "r2", roundNumber: 2, status: "COMPLETED", koBracketType: "WINNER", koRoundIndex: 1 },
];
const PLAIN_PLAYED: FakeRound[] = [
  { id: "r1", roundNumber: 1, status: "COMPLETED" },
  { id: "r2", roundNumber: 2, status: "COMPLETED" },
];

const CASES: TypeCase[] = [
  { label: "SWISS", tournament: { type: "SWISS", rounds: 5 }, team: false, roundData: {}, mode: "swiss-manual", played: PLAIN_PLAYED, schedule: false },
  { label: "ROUND_ROBIN", tournament: { type: "ROUND_ROBIN", rounds: 2 }, team: false, roundData: {}, mode: "round-robin-manual", played: PLAIN_PLAYED, schedule: true },
  { label: "WAM", tournament: { type: "WAM", rounds: 2 }, team: false, roundData: { wamPhase: "GROUP" }, mode: "wam-manual", played: PLAIN_PLAYED, schedule: true },
  { label: "KNOCKOUT single elimination", tournament: { type: "KNOCKOUT" }, team: false, roundData: { koBracketType: "WINNER", koRoundIndex: 2 }, mode: "knockout-manual", played: KO_PLAYED, schedule: false },
  {
    label: "KNOCKOUT double elimination, single final",
    tournament: { type: "KNOCKOUT", koBracketFormat: "DOUBLE_ELIMINATION", koGrandFinalMode: "SINGLE_FINAL" },
    team: false,
    roundData: { koBracketType: "LOSER", koRoundIndex: 0 },
    mode: "knockout-manual",
    played: KO_PLAYED,
    query: "&bracket=LOSER",
    schedule: false,
  },
  {
    label: "KNOCKOUT double elimination, bracket reset",
    tournament: { type: "KNOCKOUT", koBracketFormat: "DOUBLE_ELIMINATION", koGrandFinalMode: "BRACKET_RESET" },
    team: false,
    roundData: { koBracketType: "WINNER", koRoundIndex: 2 },
    mode: "knockout-manual",
    played: KO_PLAYED,
    query: "&bracket=WINNER",
    schedule: false,
  },
  { label: "SWISS_TEAM", tournament: { type: "SWISS_TEAM", rounds: 5 }, team: true, roundData: {}, mode: "swiss-team-manual", played: PLAIN_PLAYED, schedule: false },
  { label: "RR_TEAM", tournament: { type: "RR_TEAM", rounds: 2 }, team: true, roundData: {}, mode: "rr-team-manual", played: PLAIN_PLAYED, schedule: true },
  { label: "KNOCKOUT_TEAM", tournament: { type: "KNOCKOUT_TEAM" }, team: true, roundData: { koBracketType: "WINNER", koRoundIndex: 2 }, mode: "knockout-team-manual", played: KO_PLAYED, schedule: false },
];

function setup(c: TypeCase, overrides: Record<string, unknown> = {}, played: FakeRound[] = c.played) {
  rounds = played.map((r) => ({ ...r }));
  tournamentFindUnique.mockResolvedValue({ ...BASE, ...c.tournament, ...overrides });
}

beforeEach(() => {
  vi.clearAllMocks();
  queryRawType = null;
  wireStageMirror(stageFindMany, tournamentFindUnique);
  mockAuth.mockResolvedValue({ permission: "OWNER", session: { user: { id: "u1" } } } as never);
  playerFindMany.mockResolvedValue([
    { id: "pA", active: true },
    { id: "pB", active: true },
    { id: "pC", active: false },
  ]);
  playerCount.mockResolvedValue(4);
  teamCount.mockResolvedValue(4);
  excludedRoundFindMany.mockResolvedValue([]);
  txRoundCreate.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ id: "r-new", ...data }));
  txPairingCreate.mockResolvedValue({ id: "p-new" });
  roundFindUnique.mockImplementation(async () => ({ id: "r-new", roundNumber: 3, status: "PAIRED", pairings: [], teamPairings: [] }));
  transaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) =>
    cb(withCreateMany({
      $queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
        const sql = strings.join("?");
        if (sql.includes('FROM "Tournament"')) {
          const t = (await tournamentFindUnique.mock.results.at(-1)?.value) as { type: string };
          return [{ type: queryRawType ?? t.type }];
        }
        // markStageActive's predecessor-round re-read (round 2+): the round still exists.
        if (/^SELECT "id" FROM "Round" WHERE "id" = \?$/.test(sql.trim())) return [{ id: values[0] }];
        return [];
      },
      // markStageActive's participant re-read (round 1): the field the prelude read.
      player: { findMany: (...a: unknown[]) => playerFindMany(...a) },
      stage: { update: stageUpdate, findMany: stageFindMany },
      round: { create: txRoundCreate, update: txRoundUpdate, deleteMany: vi.fn() },
      pairing: { create: txPairingCreate, deleteMany: vi.fn(), count: vi.fn(async () => 0) },
      teamPairing: { deleteMany: vi.fn() },
      tournament: { update: txTournamentUpdate },
    })),
  );
});

function callPost(query: string, body?: unknown) {
  return import("../route").then(({ POST }) =>
    POST(
      new Request(
        `http://x/api/tournaments/t1/rounds${query}`,
        body === undefined
          ? { method: "POST" }
          : { method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json" } },
      ),
      { params: Promise.resolve({ id: "t1" }) },
    ) as Promise<{ body: unknown; status: number }>,
  );
}

function auditsOfType(type: string) {
  return mockLogAudit.mock.calls
    .map(([entry]) => entry as { type: string; meta?: Record<string, unknown>; before?: unknown; after?: unknown })
    .filter((e) => e.type === type);
}

describe.each(CASES)("hand-made round — $label", (c) => {
  const manual = `?manual=1${c.query ?? ""}`;
  // A round robin / WAM past round 1 always has its schedule: every hand-made
  // round there is the acknowledged extra round (pinned on its own below).
  const call = c.schedule ? `${manual}&ack=SCHEDULE_ALREADY_GENERATED` : manual;
  const backupTrigger = c.schedule ? "BLOCK_OVERRIDE" : "PAIRING_GENERATION";
  const overridden = (code: string) =>
    auditsOfType("BLOCK_OVERRIDDEN").filter((e) => e.meta?.block === code);

  test("creates the next round as the type's hand-made round, backed up and audited", async () => {
    setup(c);
    const res = await callPost(call);
    expect(res.status).toBe(201);
    expect(generatePairings).not.toHaveBeenCalled();
    expect(txRoundCreate).toHaveBeenCalledTimes(1);
    expect(txRoundCreate.mock.calls[0][0].data).toMatchObject({
      roundNumber: 3,
      status: "PAIRED",
      tournamentId: "t1",
      stageId: "stage-0",
      ...c.roundData,
    });
    if (c.label === "SWISS") {
      // One bye row per ACTIVE player, marked manual.
      expect(txPairingCreate.mock.calls.map(([a]) => (a as { data: { whitePlayerId: string; isManual: boolean } }).data)).toEqual([
        expect.objectContaining({ whitePlayerId: "pA", blackPlayerId: null, isManual: true, boardNumber: 1 }),
        expect.objectContaining({ whitePlayerId: "pB", blackPlayerId: null, isManual: true, boardNumber: 2 }),
      ]);
    } else {
      expect(txPairingCreate).not.toHaveBeenCalled();
    }
    expect(mockBackup).toHaveBeenCalledTimes(1);
    expect(mockBackup).toHaveBeenCalledWith("t1", backupTrigger);
    expect(auditsOfType("ROUND_GENERATED")).toEqual([
      expect.objectContaining({ meta: expect.objectContaining({ roundNumber: 3, mode: c.mode }) }),
    ]);
    // The views read the created round: team matches for the team systems.
    const include = (roundFindUnique.mock.calls.at(-1)?.[0] as { include: Record<string, unknown> }).include;
    expect(Object.keys(include)).toEqual([c.team ? "teamPairings" : "pairings"]);
  });

  test("an unfinished earlier round: refused without the acknowledgement, as an acceptable block", async () => {
    setup(c, {}, [c.played[0], { ...c.played[1], status: "IN_PROGRESS" }]);
    const res = await callPost(call);
    expect(res.status).toBe(409);
    const body = res.body as BlockBody;
    expect(body.code).toBe("PREVIOUS_ROUND_INCOMPLETE");
    expect(body.block).toMatchObject({
      overridable: true,
      ack: "PREVIOUS_ROUND_INCOMPLETE",
      consequence: "consequenceManual.PREVIOUS_ROUND_INCOMPLETE",
    });
    expect(txRoundCreate).not.toHaveBeenCalled();
    expect(mockBackup).not.toHaveBeenCalled();
  });

  test("an unfinished earlier round: accepted with the acknowledgement, the round stays open", async () => {
    setup(c, {}, [c.played[0], { ...c.played[1], status: "IN_PROGRESS" }]);
    const res = await callPost(`${call}&ack=PREVIOUS_ROUND_INCOMPLETE`);
    expect(res.status).toBe(201);
    expect(txRoundCreate).toHaveBeenCalledTimes(1);
    expect(mockBackup).toHaveBeenCalledTimes(1);
    expect(mockBackup).toHaveBeenCalledWith("t1", "BLOCK_OVERRIDE");
    expect(mockBackup.mock.invocationCallOrder[0]).toBeLessThan(txRoundCreate.mock.invocationCallOrder[0]);
    expect(overridden("PREVIOUS_ROUND_INCOMPLETE")).toEqual([
      expect.objectContaining({
        meta: expect.objectContaining({ block: "PREVIOUS_ROUND_INCOMPLETE", action: "generateRound", roundNumber: 2, next: 3 }),
      }),
    ]);
    // Nothing about the open round is written.
    expect(txTournamentUpdate).not.toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: expect.anything() }) }));
  });

  test("an engine round over the same unfinished round stays refused", async () => {
    setup(c, {}, [c.played[0], { ...c.played[1], status: "IN_PROGRESS" }]);
    const res = await callPost("?ack=PREVIOUS_ROUND_INCOMPLETE");
    expect(res.status).toBe(409);
    expect((res.body as BlockBody).block.overridable).toBe(false);
    expect(txRoundCreate).not.toHaveBeenCalled();
  });

  test("a completed tournament: refused, then reopened with the acknowledgement", async () => {
    setup(c, { status: "COMPLETED" });
    const refused = await callPost(call);
    expect(refused.status).toBe(409);
    expect((refused.body as BlockBody).code).toBe("TOURNAMENT_COMPLETED");
    expect(txRoundCreate).not.toHaveBeenCalled();

    const res = await callPost(`${call}&ack=TOURNAMENT_COMPLETED`);
    expect(res.status).toBe(201);
    expect(txTournamentUpdate).toHaveBeenCalledWith({ where: { id: "t1" }, data: { status: "IN_PROGRESS", completedAt: null } });
    expect(mockBackup).toHaveBeenCalledWith("t1", "BLOCK_OVERRIDE");
    expect(overridden("TOURNAMENT_COMPLETED")).toHaveLength(1);
  });

  if (c.schedule) {
    test("a finished schedule: refused without the acknowledgement, as an acceptable extra round", async () => {
      setup(c);
      const res = await callPost(manual);
      expect(res.status).toBe(409);
      const body = res.body as BlockBody;
      expect(body.code).toBe("SCHEDULE_ALREADY_GENERATED");
      expect(body.block).toMatchObject({
        overridable: true,
        ack: "SCHEDULE_ALREADY_GENERATED",
        consequence: "consequenceManual.SCHEDULE_ALREADY_GENERATED",
      });
      expect(txRoundCreate).not.toHaveBeenCalled();
      expect(mockBackup).not.toHaveBeenCalled();
    });

    test("a finished schedule: the extra round is appended, rounds and the stage grow by one", async () => {
      setup(c);
      const res = await callPost(`${manual}&ack=SCHEDULE_ALREADY_GENERATED`);
      expect(res.status).toBe(201);
      expect(txTournamentUpdate).toHaveBeenCalledWith({ where: { id: "t1" }, data: { rounds: 3 } });
      expect(stageUpdate).toHaveBeenCalledWith({ where: { id: "stage-0" }, data: { rounds: 3 } });
      expect(mockBackup).toHaveBeenCalledWith("t1", "BLOCK_OVERRIDE");
      expect(mockBackup.mock.invocationCallOrder[0]).toBeLessThan(txTournamentUpdate.mock.invocationCallOrder[0]);
      expect(auditsOfType("BLOCK_OVERRIDDEN")).toEqual([
        expect.objectContaining({
          before: { rounds: 2 },
          after: { rounds: 3 },
          meta: expect.objectContaining({ block: "SCHEDULE_ALREADY_GENERATED", next: 3, rounds: 3 }),
        }),
      ]);
      expect(txRoundCreate.mock.calls[0][0].data).toMatchObject({ roundNumber: 3, ...c.roundData });
    });

    test("an engine round over the finished schedule stays refused", async () => {
      setup(c);
      const res = await callPost("?ack=SCHEDULE_ALREADY_GENERATED");
      expect(res.status).toBe(409);
      expect((res.body as BlockBody).block.overridable).toBe(false);
    });
  } else if (!c.label.startsWith("KNOCKOUT")) {
    test("the round budget: refused, then raised by one with the acknowledgement", async () => {
      setup(c, { rounds: 2 });
      const refused = await callPost(manual);
      expect(refused.status).toBe(409);
      expect((refused.body as BlockBody).code).toBe("ROUNDS_LIMIT_REACHED");
      const res = await callPost(`${manual}&ack=ROUNDS_LIMIT_REACHED`);
      expect(res.status).toBe(201);
      expect(txTournamentUpdate).toHaveBeenCalledWith({ where: { id: "t1" }, data: { rounds: 3 } });
    });
  }

  test("a type changed while the round was created is never lifted", async () => {
    setup(c);
    queryRawType = c.label === "SWISS" ? "ROUND_ROBIN" : "SWISS";
    const res = await callPost(`${manual}&ack=PREVIOUS_ROUND_INCOMPLETE,TOURNAMENT_COMPLETED,SCHEDULE_ALREADY_GENERATED`);
    expect(res.status).toBe(409);
    expect((res.body as { code: string }).code).toBe("TOURNAMENT_TYPE_CHANGED");
  });
});

describe("hand-made knockout rounds", () => {
  const single = CASES[3];
  const double = CASES[4];

  test("double elimination needs the bracket side", async () => {
    setup(double);
    const res = await callPost("?manual=1");
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "koBracketSideRequired", code: "KO_BRACKET_SIDE_REQUIRED" });
    expect(txRoundCreate).not.toHaveBeenCalled();
  });

  test("double elimination: the loser side continues its own index", async () => {
    setup(double, {}, [
      ...KO_PLAYED,
      { id: "r3", roundNumber: 3, status: "COMPLETED", koBracketType: "LOSER", koRoundIndex: 0 },
      { id: "r4", roundNumber: 4, status: "COMPLETED", koBracketType: "LOSER", koRoundIndex: 1, koTiebreakStage: null },
      { id: "r5", roundNumber: 5, status: "COMPLETED", koBracketType: "LOSER", koRoundIndex: 1, koTiebreakStage: "RAPID" },
    ]);
    const res = await callPost("?manual=1&bracket=LOSER");
    expect(res.status).toBe(201);
    expect(txRoundCreate.mock.calls[0][0].data).toMatchObject({ roundNumber: 6, koBracketType: "LOSER", koRoundIndex: 2 });
    expect(auditsOfType("ROUND_GENERATED")[0].meta).toMatchObject({ mode: "knockout-manual", bracket: "LOSER", koRoundIndex: 2 });
  });

  test("single elimination ignores ?bracket and stays in the winner bracket", async () => {
    setup(single);
    const res = await callPost("?manual=1&bracket=LOSER");
    expect(res.status).toBe(201);
    expect(txRoundCreate.mock.calls[0][0].data).toMatchObject({ koBracketType: "WINNER", koRoundIndex: 2 });
  });

  test("the first bracket round by hand fixes koTotalRounds from the active field", async () => {
    setup(single, { status: "SETUP", koTotalRounds: null }, []);
    playerCount.mockResolvedValue(5);
    const res = await callPost("?manual=1");
    expect(res.status).toBe(201);
    expect(txRoundCreate.mock.calls[0][0].data).toMatchObject({ roundNumber: 1, koBracketType: "WINNER", koRoundIndex: 0 });
    expect(txTournamentUpdate).toHaveBeenCalledWith({ where: { id: "t1" }, data: { status: "IN_PROGRESS", koTotalRounds: 3 } });
  });

  test("team knockout counts active teams for its first round", async () => {
    setup(CASES[8], { status: "SETUP", koTotalRounds: null }, []);
    teamCount.mockResolvedValue(2);
    const res = await callPost("?manual=1");
    expect(res.status).toBe(201);
    expect(txTournamentUpdate).toHaveBeenCalledWith({ where: { id: "t1" }, data: { status: "IN_PROGRESS", koTotalRounds: 1 } });
  });
});
