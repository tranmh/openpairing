/**
 * GET /api/tournaments/[id]/rounds/next/readiness — the why-blocked panel's
 * source. Same guards as the POST prelude (explainGenerationBlockers), read
 * only, open to foreign arbiters (requireTournamentReadAccess).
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
  requireTournamentReadAccess: vi.fn(),
}));
vi.mock("@/lib/pairing/preflight-sort-check", () => ({
  checkPairingOrder: vi.fn(async () => null),
}));
// The generator's own refusals (altbach-day FINDING-03 / 09 / 24 / 29) come
// from the planner in check mode, behind the prelude: stubbed here (the
// planners have their own tests); the wiring is pinned below.
const checkGenerator = vi.fn();
vi.mock("@/lib/pairing/round-generation/readiness", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/pairing/round-generation/readiness")>()),
  checkNextRoundGenerator: (...a: unknown[]) => checkGenerator(...a),
}));

const tournamentFindUnique = vi.fn();
const stageFindMany = vi.fn();
const stageCreate = vi.fn();
const roundFindFirst = vi.fn();
const roundCount = vi.fn();
const stageSlotCount = vi.fn();
const stageGroupFindMany = vi.fn();
const transaction = vi.fn();
const roundFindMany = vi.fn();
const playerFindMany = vi.fn();
const teamFindMany = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    tournament: { findUnique: (...a: unknown[]) => tournamentFindUnique(...a) },
    stage: {
      findMany: (...a: unknown[]) => stageFindMany(...a),
      create: (...a: unknown[]) => stageCreate(...a),
    },
    round: {
      findFirst: (...a: unknown[]) => roundFindFirst(...a),
      count: (...a: unknown[]) => roundCount(...a),
      findMany: (...a: unknown[]) => roundFindMany(...a),
    },
    player: { findMany: (...a: unknown[]) => playerFindMany(...a) },
    team: { findMany: (...a: unknown[]) => teamFindMany(...a) },
    stageSlot: { count: (...a: unknown[]) => stageSlotCount(...a) },
    stageGroup: { findMany: (...a: unknown[]) => stageGroupFindMany(...a) },
    $transaction: (...a: unknown[]) => transaction(...a),
  },
}));

import { requireTournamentAccess, requireTournamentReadAccess } from "@/lib/auth-helpers";
import { checkPairingOrder } from "@/lib/pairing/preflight-sort-check";
import { stageRowFor } from "../../../__tests__/helpers/stage-mock";

const mockReadAccess = vi.mocked(requireTournamentReadAccess);

const swiss = {
  id: "t1",
  type: "SWISS",
  status: "IN_PROGRESS",
  rounds: 5,
  sortingDisplay: "NATIONAL_RATING",
  fideRatingType: "STANDARD",
  fideMode: "NONE",
  rrMode: null,
};

type Notice = {
  code: string;
  teams: { id: string; name: string; missingBoards?: number }[];
  block: { code: string; overridable: boolean; workarounds: { id: string }[] };
};

type Body = {
  notices: Notice[];
  ready: boolean;
  nextRoundNumber: number | null;
  pairingSystem: string | null;
  pairingSystemLabel: string | null;
  blocks: { error: string; code: string; block: { code: string; overridable: boolean; workarounds: { id: string }[] } }[];
  /** What a round made by hand (`?manual=1`) would meet. */
  manual: {
    ready: boolean;
    blocks: { code: string; block: { code: string; overridable: boolean; consequence: string | null } }[];
  };
};

let incomplete: { roundNumber: number } | null;
let lastPaired: { roundNumber: number } | null;

beforeEach(() => {
  vi.clearAllMocks();
  incomplete = null;
  lastPaired = null;
  mockReadAccess.mockResolvedValue({
    session: { user: { id: "foreign-arbiter" } },
    tournament: { id: "t1", createdById: "owner" },
    access: { kind: "READ_ONLY" },
  } as never);
  tournamentFindUnique.mockResolvedValue({ ...swiss });
  stageFindMany.mockImplementation(async () => {
    const t = await tournamentFindUnique.mock.results.at(-1)?.value;
    return t ? [stageRowFor(t)] : [];
  });
  roundFindFirst.mockImplementation(async (args: { where: { status: unknown } }) => {
    const status = args.where.status as Record<string, unknown>;
    if ("notIn" in status) return incomplete;
    return lastPaired;
  });
  roundCount.mockResolvedValue(0);
  stageSlotCount.mockResolvedValue(0);
  stageGroupFindMany.mockResolvedValue([]);
  roundFindMany.mockResolvedValue([]);
  playerFindMany.mockResolvedValue([]);
  teamFindMany.mockResolvedValue([]);
  vi.mocked(checkPairingOrder).mockResolvedValue(null as never);
  checkGenerator.mockResolvedValue(null);
});

async function callGet() {
  const { GET } = await import("../route");
  return (await GET(new Request("http://x/api/tournaments/t1/rounds/next/readiness"), {
    params: Promise.resolve({ id: "t1" }),
  })) as unknown as { body: Body; status: number };
}

describe("GET /rounds/next/readiness", () => {
  test("a foreign arbiter may read it (read guard, never the mutation guard)", async () => {
    const res = await callGet();
    expect(res.status).toBe(200);
    expect(mockReadAccess).toHaveBeenCalledWith("t1");
    expect(vi.mocked(requireTournamentAccess)).not.toHaveBeenCalled();
  });

  test("the guard's error is answered verbatim", async () => {
    const denied = { body: { error: "forbidden" }, status: 403 };
    mockReadAccess.mockResolvedValue({ error: denied } as never);
    const res = await callGet();
    expect(res).toBe(denied);
    expect(tournamentFindUnique).not.toHaveBeenCalled();
  });

  test("404 for a missing tournament", async () => {
    tournamentFindUnique.mockResolvedValue(null);
    const res = await callGet();
    expect(res.status).toBe(404);
  });

  test("ready: no blocks, the next round and the system it is paired as", async () => {
    lastPaired = { roundNumber: 2 };
    const res = await callGet();
    expect(res.body).toEqual({
      ready: true,
      nextRoundNumber: 3,
      pairingSystem: "SWISS",
      pairingSystemLabel: "tournamentType.SWISS",
      blocks: [],
      manual: { ready: true, blocks: [] },
      notices: [],
    });
  });

  test("the hand-made round's own answer: an unfinished round is acceptable for it", async () => {
    incomplete = { roundNumber: 2 };
    lastPaired = { roundNumber: 2 };
    const res = await callGet();
    expect(res.body.ready).toBe(false);
    expect(res.body.blocks[0].block.overridable).toBe(false);
    expect(res.body.manual.ready).toBe(true);
    expect(res.body.manual.blocks).toEqual([
      expect.objectContaining({
        code: "PREVIOUS_ROUND_INCOMPLETE",
        block: expect.objectContaining({
          overridable: true,
          consequence: "blocks.consequenceManual.PREVIOUS_ROUND_INCOMPLETE",
        }),
      }),
    ]);
  });

  test("a finished round-robin schedule: an engine round is impossible, an extra round by hand is acceptable", async () => {
    tournamentFindUnique.mockResolvedValue({ ...swiss, type: "ROUND_ROBIN", rrMode: "standard", rounds: 3 });
    lastPaired = { roundNumber: 3 };
    const res = await callGet();
    expect(res.body.ready).toBe(false);
    expect(res.body.manual).toEqual({
      ready: true,
      blocks: [expect.objectContaining({ code: "SCHEDULE_ALREADY_GENERATED", block: expect.objectContaining({ overridable: true }) })],
    });
  });

  test("a knockout bracket whose hand-made round advancement cannot read → KO_MANUAL_LAYOUT", async () => {
    tournamentFindUnique.mockResolvedValue({
      ...swiss,
      type: "KNOCKOUT",
      rounds: 0,
      koBracketFormat: "SINGLE_ELIMINATION",
      koTotalRounds: 2,
    });
    lastPaired = { roundNumber: 1 };
    const game = (w: string, b: string, slot: number) => ({
      whitePlayerId: w,
      blackPlayerId: b,
      result: "WHITE_WIN",
      koBracketSlot: slot,
      koMatchNumber: 1,
      isManual: true,
    });
    roundFindMany.mockResolvedValue([
      {
        roundNumber: 1,
        status: "COMPLETED",
        koBracketType: "WINNER",
        koRoundIndex: 0,
        koTiebreakStage: null,
        koParentRoundNumber: null,
        koManualResolutions: null,
        pairings: [game("a", "b", 1), game("c", "d", 2), game("e", "f", 3)],
        teamPairings: [],
      },
    ]);
    playerFindMany.mockResolvedValue(["a", "b", "c", "d", "e", "f"].map((id) => ({ id })));
    const res = await callGet();
    expect(res.body.ready).toBe(false);
    expect(res.body.blocks).toEqual([
      expect.objectContaining({
        code: "KO_MANUAL_LAYOUT",
        block: expect.objectContaining({ overridable: false, workarounds: [expect.objectContaining({ id: "pairManually" })] }),
      }),
    ]);
    // A round made by hand is still possible.
    expect(res.body.manual.ready).toBe(true);
  });

  test("names the ACTIVE STAGE's system, not tournament.type (last Saturday's incident)", async () => {
    // A tournament whose type says ROUND_ROBIN while its started stage pairs
    // Swiss: the panel must say what the engine will actually do.
    tournamentFindUnique.mockResolvedValue({ ...swiss, type: "ROUND_ROBIN" });
    stageFindMany.mockResolvedValue([{ ...stageRowFor(swiss), pairingSystem: "SWISS" }]);
    roundCount.mockResolvedValue(1); // started: the stage is history, never healed
    lastPaired = { roundNumber: 1 };
    const res = await callGet();
    expect(res.body.pairingSystem).toBe("SWISS");
  });

  test("every block in prelude order, each in the POST's explained-block shape", async () => {
    tournamentFindUnique.mockResolvedValue({ ...swiss, status: "COMPLETED", rounds: 3 });
    incomplete = { roundNumber: 3 };
    lastPaired = { roundNumber: 3 };
    const res = await callGet();
    expect(res.body.ready).toBe(false);
    expect(res.body.blocks.map((b) => b.code)).toEqual([
      "TOURNAMENT_COMPLETED",
      "PREVIOUS_ROUND_INCOMPLETE",
      "ROUNDS_LIMIT_REACHED",
    ]);
    const [completed, previous] = res.body.blocks;
    expect(completed).toMatchObject({
      error: "tournamentApi.tournamentAlreadyCompleted",
      block: { code: "TOURNAMENT_COMPLETED", overridable: true },
    });
    expect(previous.block.workarounds.map((w) => w.id)).toEqual([
      "enterResults",
      "forceCompleteRound",
      "pairManually",
    ]);
  });

  test("the unfinished round named is the EARLIEST one (a round robin has every round PAIRED)", async () => {
    incomplete = { roundNumber: 1 };
    lastPaired = { roundNumber: 5 };
    await callGet();
    const query = roundFindFirst.mock.calls
      .map(([args]) => args as { where: { status: Record<string, unknown> }; orderBy?: unknown })
      .find((args) => "notIn" in args.where.status);
    expect(query?.orderBy).toEqual({ roundNumber: "asc" });
  });

  test("an unsorted round-1 list shows up (the check runs) with its dialog fields", async () => {
    vi.mocked(checkPairingOrder).mockResolvedValue({ players: true } as never);
    const res = await callGet();
    expect(res.body.blocks).toEqual([
      expect.objectContaining({ code: "PARTICIPANTS_NOT_SORTED", violations: { players: true } }),
    ]);
  });

  test("FIDE mode with an unsorted Swiss start: the sort block and, after it, FIDE_UNSORTED_START (class ii)", async () => {
    tournamentFindUnique.mockResolvedValue({ ...swiss, fideMode: "ACTIVE" });
    vi.mocked(checkPairingOrder).mockResolvedValue({ players: true } as never);
    const res = await callGet();
    expect(res.body.blocks.map((b) => b.code)).toEqual(["PARTICIPANTS_NOT_SORTED", "FIDE_MODE_LOCKED"]);
    expect(res.body.blocks[1].block).toMatchObject({ code: "FIDE_UNSORTED_START", overridable: false });
    // Not even a round made by hand gets past it.
    expect(res.body.manual.ready).toBe(false);
  });

  test("a round-robin schedule that exists is reported for every rrMode but manual", async () => {
    tournamentFindUnique.mockResolvedValue({ ...swiss, type: "ROUND_ROBIN", rrMode: "standard", rounds: 3 });
    lastPaired = { roundNumber: 3 };
    const res = await callGet();
    expect(res.body.blocks.map((b) => b.code)).toEqual(["SCHEDULE_ALREADY_GENERATED"]);
    expect(res.body.pairingSystemLabel).toBe("tournamentType.ROUND_ROBIN");
  });

  test("writes nothing: a stage-less tournament is previewed, never materialized", async () => {
    stageFindMany.mockResolvedValue([]);
    const res = await callGet();
    expect(res.status).toBe(200);
    expect(res.body.pairingSystem).toBe("SWISS");
    expect(stageCreate).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });

  test("a stale implicit stage of a converted, unstarted tournament is previewed as its new system", async () => {
    tournamentFindUnique.mockResolvedValue({ ...swiss, type: "SWISS", status: "SETUP" });
    stageFindMany.mockResolvedValue([{ ...stageRowFor(swiss), pairingSystem: "ROUND_ROBIN", status: "PENDING" }]);
    roundCount.mockResolvedValue(0);
    const res = await callGet();
    expect(res.body.pairingSystem).toBe("SWISS");
    expect(transaction).not.toHaveBeenCalled();
  });

  test("an every-stage-completed pipeline is a class-ii block, nothing else judged", async () => {
    stageFindMany.mockResolvedValue([
      { ...stageRowFor(swiss), id: "s0", index: 0, status: "COMPLETED" },
      { ...stageRowFor(swiss), id: "s1", index: 1, status: "COMPLETED", pairingSystem: "KNOCKOUT" },
    ]);
    const res = await callGet();
    expect(res.body).toMatchObject({ ready: false, nextRoundNumber: null, pairingSystem: null });
    expect(res.body.blocks).toEqual([
      expect.objectContaining({ code: "STAGE_ALL_STAGES_COMPLETED", block: expect.objectContaining({ code: "STAGES_ALL_COMPLETED" }) }),
    ]);
  });

  test("a knockout has no round budget: no limit block whatever tournament.rounds says", async () => {
    tournamentFindUnique.mockResolvedValue({ ...swiss, type: "KNOCKOUT", rounds: 0 });
    lastPaired = { roundNumber: 4 };
    const res = await callGet();
    expect(res.body).toMatchObject({ ready: true, pairingSystem: "KNOCKOUT", nextRoundNumber: 5 });
  });
});

// Final review, finding 1: the "Saturday state" — type SWISS, its single
// implicit stage still a round robin, rounds played (the heal only runs
// before round 1). Generation would answer SCHEDULE_ALREADY_GENERATED and the
// convert dialog SAME_TYPE; the panel explains the mismatch instead and names
// the way out.
describe("GET /rounds/next/readiness — type and stage system disagree", () => {
  beforeEach(() => {
    tournamentFindUnique.mockResolvedValue({ ...swiss, type: "SWISS", rounds: 7 });
    stageFindMany.mockResolvedValue([{ ...stageRowFor(swiss), pairingSystem: "ROUND_ROBIN", rounds: 7 }]);
    // Started (the stage is history, never healed); no round of another system.
    roundCount.mockImplementation(async (args: { where: Record<string, unknown> }) => ("AND" in args.where ? 0 : 7));
    incomplete = { roundNumber: 3 };
    lastPaired = { roundNumber: 7 };
  });

  test("STAGE_TYPE_MISMATCH alone (it wins over the open round and the finished schedule), naming both systems", async () => {
    const res = await callGet();
    expect(res.body.ready).toBe(false);
    expect(res.body.pairingSystem).toBe("ROUND_ROBIN");
    expect(res.body.blocks).toHaveLength(1);
    expect(res.body.blocks[0]).toMatchObject({
      code: "STAGE_TYPE_MISMATCH",
      error: "tournamentApi.stageTypeMismatch",
      block: { code: "STAGE_TYPE_MISMATCH", overridable: false },
    });
    expect(res.body.blocks[0].block.workarounds).toEqual([
      expect.objectContaining({ id: "repairTypeMismatch", kind: "link", href: "/tournaments/t1?convert=repair" }),
      expect.objectContaining({ id: "pairManually", kind: "action" }),
    ]);
  });

  test("a round made by hand stays possible", async () => {
    incomplete = null;
    const res = await callGet();
    expect(res.body.manual.blocks.map((b) => b.code)).not.toContain("STAGE_TYPE_MISMATCH");
    expect(res.body.manual.ready).toBe(true);
  });

  test("an authored lone stage is the arbiter's format: no mismatch", async () => {
    stageFindMany.mockResolvedValue([
      { ...stageRowFor(swiss), pairingSystem: "ROUND_ROBIN", rounds: 7, config: { pairingSystem: "ROUND_ROBIN" } },
    ]);
    const res = await callGet();
    expect(res.body.blocks.map((b) => b.code)).not.toContain("STAGE_TYPE_MISMATCH");
  });
});

/**
 * Final review, finding 12: a team that cannot staff every board is paired
 * anyway (each empty board lost by forfeit), a Swiss / round-robin team
 * without any active player is not paired. Neither blocks the round; the
 * readiness answer names them as notices with the ways out.
 */
describe("GET /rounds/next/readiness — teams short of boards", () => {
  const member = (team: string, board: number, active = true) => ({ boardNumber: board, player: { active } });
  const teamRow = (id: string, members: { boardNumber: number; player: { active: boolean } }[], active = true) => ({
    id,
    name: `Team ${id}`,
    active,
    members,
  });
  const TEAMS = [
    teamRow("A", [member("A", 1), member("A", 2)]),
    teamRow("B", [member("B", 1), member("B", 2, false)]),
    teamRow("C", [member("C", 1, false)]),
    teamRow("W", [member("W", 1)], false),
  ];

  test("SWISS_TEAM: the short team is named (paired anyway), the team without players too; the round stays ready", async () => {
    tournamentFindUnique.mockResolvedValue({ ...swiss, type: "SWISS_TEAM", boardCount: 2 });
    teamFindMany.mockResolvedValue(TEAMS);
    const res = await callGet();
    expect(res.body.ready).toBe(true);
    expect(res.body.blocks).toEqual([]);
    expect(res.body.notices.map((n) => n.code)).toEqual(["TEAM_SHORT_OF_BOARDS", "TEAM_NO_ACTIVE_PLAYERS"]);
    expect(res.body.notices[0].teams).toEqual([{ id: "B", name: "Team B", missingBoards: 1 }]);
    expect(res.body.notices[1].teams).toEqual([{ id: "C", name: "Team C" }]);
    for (const n of res.body.notices) {
      expect(n.block.overridable).toBe(false);
      expect(n.block.workarounds.map((w) => w.id)).toEqual(["openTeams", "openPlayers"]);
    }
  });

  test("RR_TEAM: the same notices", async () => {
    tournamentFindUnique.mockResolvedValue({ ...swiss, type: "RR_TEAM", rrMode: "standard", boardCount: 2 });
    teamFindMany.mockResolvedValue(TEAMS);
    const res = await callGet();
    expect(res.body.notices.map((n) => n.code)).toEqual(["TEAM_SHORT_OF_BOARDS", "TEAM_NO_ACTIVE_PLAYERS"]);
  });

  test("KNOCKOUT_TEAM: a team without players stays in the bracket — it is short of every board", async () => {
    tournamentFindUnique.mockResolvedValue({ ...swiss, type: "KNOCKOUT_TEAM", rounds: 0, boardCount: 2 });
    teamFindMany.mockResolvedValue(TEAMS);
    const res = await callGet();
    expect(res.body.notices.map((n) => n.code)).toEqual(["TEAM_SHORT_OF_BOARDS"]);
    expect(res.body.notices[0].teams).toEqual([
      { id: "B", name: "Team B", missingBoards: 1 },
      { id: "C", name: "Team C", missingBoards: 2 },
    ]);
  });

  test("full teams and individual tournaments: no notices", async () => {
    tournamentFindUnique.mockResolvedValue({ ...swiss, type: "SWISS_TEAM", boardCount: 2 });
    teamFindMany.mockResolvedValue([TEAMS[0]]);
    expect((await callGet()).body.notices).toEqual([]);
    tournamentFindUnique.mockResolvedValue({ ...swiss });
    teamFindMany.mockResolvedValue(TEAMS);
    expect((await callGet()).body.notices).toEqual([]);
  });
});

describe("GET /rounds/next/readiness — what the generator would refuse (altbach-day FINDING-03 / 09 / 24 / 29)", () => {
  const groupsIncomplete = {
    code: "GROUPS_INCOMPLETE",
    error: { ns: "tournamentApi", key: "wamPlayersNeedGroup" },
    workarounds: ["openPlayers", "pairManually"],
  };

  test("a generator refusal is a block of the answer: not ready, in the POST's explained shape", async () => {
    checkGenerator.mockResolvedValue(groupsIncomplete);
    const res = await callGet();
    expect(res.body.ready).toBe(false);
    expect(res.body.blocks).toEqual([
      expect.objectContaining({
        code: "GROUPS_INCOMPLETE",
        error: "tournamentApi.wamPlayersNeedGroup",
        block: expect.objectContaining({ code: "GROUPS_INCOMPLETE", overridable: false }),
      }),
    ]);
    // Asked with the request, the reader's session and the guard blocks so far.
    expect(checkGenerator).toHaveBeenCalledWith(
      expect.objectContaining({ id: "t1", session: { user: { id: "foreign-arbiter" } }, blocks: [] }),
    );
  });

  test("asked behind blocks the arbiter can accept (with them), after the prelude's own blocks", async () => {
    vi.mocked(checkPairingOrder).mockResolvedValue({ violations: [{ playerId: "p1" }] } as never);
    checkGenerator.mockResolvedValue(groupsIncomplete);
    const res = await callGet();
    expect(res.body.blocks.map((b) => b.code)).toEqual(["PARTICIPANTS_NOT_SORTED", "GROUPS_INCOMPLETE"]);
    const asked = checkGenerator.mock.calls[0][0] as { blocks: { code: string }[] };
    expect(asked.blocks.map((b) => b.code)).toEqual(["PARTICIPANTS_NOT_SORTED"]);
  });

  test("not asked while a block the arbiter cannot accept stops the round first", async () => {
    incomplete = { roundNumber: 2 };
    lastPaired = { roundNumber: 2 };
    checkGenerator.mockResolvedValue(groupsIncomplete);
    const res = await callGet();
    expect(checkGenerator).not.toHaveBeenCalled();
    expect(res.body.blocks.map((b) => b.code)).toEqual(["PREVIOUS_ROUND_INCOMPLETE"]);
  });

  test("nothing refused: ready as before", async () => {
    const res = await callGet();
    expect(checkGenerator).toHaveBeenCalledTimes(1);
    expect(res.body.ready).toBe(true);
    expect(res.body.blocks).toEqual([]);
  });
});
