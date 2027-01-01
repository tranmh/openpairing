/**
 * Characterization of PATCH /api/tournaments/[id]/disputes/[disputeId]
 * (docs/plans/maintainability-refactoring.md, Issue 4, step D0) before it is
 * rewired onto the shared result writers of src/lib/results/.
 *
 * route.test.ts pins the IDOR checks, two team-score scenarios, the COMPLETED
 * reopen and the sync calls; state-machine.test.ts pins the status/finalResult
 * combinations and that the individual path never touches the round. This
 * file adds the parts a shared writer must reproduce: the dispute's OWN
 * round-status rule for a team board (all eight cases), the recompute from the
 * written boards, the audit shape, and the statement order of every
 * transaction shape.
 *
 * The dispute's team-board rule differs from both other writers:
 *  - every board decided (bye boards excluded)  → COMPLETED (written even if
 *    the round already was COMPLETED);
 *  - otherwise PAIRED with any result           → IN_PROGRESS;
 *  - otherwise COMPLETED                        → IN_PROGRESS (reopen);
 *  - otherwise (IN_PROGRESS, or no round row)   → no write.
 * An individual-game dispute never reads or writes the round.
 *
 * Type coverage: the route never reads the tournament or its type. A dispute
 * names either a `pairing` (SWISS, ROUND_ROBIN, WAM, KNOCKOUT) or a
 * `boardPairing` (SWISS_TEAM, RR_TEAM, KNOCKOUT_TEAM); neither path is
 * knockout-aware.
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
vi.mock("@/lib/db", async () =>
  (await import("@/app/api/tournaments/[id]/__tests__/helpers/tx-recorder")).recordingDbModule(),
);
// The knockout later-round guard (FINDING-05) has its own tests
// (src/lib/results/__tests__/ko-later-round.test.ts): no later round here.
vi.mock("@/lib/results/ko-later-round", () => ({
  snapshotKoOutcome: vi.fn(async () => null),
  koOutcomeChangeBlock: vi.fn(async () => null),
}));
vi.mock("@/lib/audit", async () => {
  const { recorder } = await import("@/app/api/tournaments/[id]/__tests__/helpers/tx-recorder");
  return {
    logAudit: vi.fn(async (args: unknown, tx?: unknown) => recorder.recordAudit(args, tx)),
    userActor: vi.fn(() => ({ kind: "USER", id: "u1" })),
  };
});
vi.mock("@/lib/tournament-status", async () => {
  const { recorder } = await import("@/app/api/tournaments/[id]/__tests__/helpers/tx-recorder");
  return {
    syncTournamentStatus: vi.fn(async (...a: unknown[]) => {
      recorder.record("syncTournamentStatus", a);
      return null;
    }),
  };
});

// The next round's push after a completing write (src/lib/push/next-round.ts).
vi.mock("@/lib/push/next-round", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/push/next-round")>()),
  fireNextRoundPaired: vi.fn(),
}));

import { requireTournamentAccess } from "@/lib/auth-helpers";
import { fireNextRoundPaired } from "@/lib/push/next-round";
import { logAudit } from "@/lib/audit";
import { recorder } from "@/app/api/tournaments/[id]/__tests__/helpers/tx-recorder";
import {
  createTeamRoundStore,
  wireTeamRoundStore,
  type TeamRoundStore,
} from "@/app/api/tournaments/[id]/__tests__/helpers/team-round-store";

const H = ["h1", "h2", "h3", "h4"];
const A = ["a1", "a2", "a3", "a4"];

/**
 * One 4-board match (home white on boards 1+3) plus, optionally, a bye team.
 * The disputed board is bp4 (white a4 = away, black h4 = home).
 */
function makeStore(opts: { status: string; results?: Record<string, string>; withBye?: boolean }) {
  const store = createTeamRoundStore({
    status: opts.status,
    teamPairings: [
      {
        id: "tp1",
        home: { id: "team-h", members: H },
        away: { id: "team-a", members: A },
        boards: [0, 1, 2, 3].map((i) => ({
          id: `bp${i + 1}`,
          boardNumber: i + 1,
          white: i % 2 === 0 ? H[i] : A[i],
          black: i % 2 === 0 ? A[i] : H[i],
          result: opts.results?.[`bp${i + 1}`] ?? "NOT_PLAYED",
        })),
      },
      ...(opts.withBye
        ? [
            {
              id: "tpBye",
              home: { id: "team-b", members: ["b1"] },
              away: null,
              boards: [{ id: "bb1", boardNumber: 1, white: "b1", black: null, result: "BYE" }],
              homeScore: 4,
              awayScore: 0,
            },
          ]
        : []),
    ],
  });
  return store;
}

let store: TeamRoundStore;

function boardDispute(status = "PENDING") {
  return {
    id: "d1",
    pairingId: null,
    boardPairingId: "bp4",
    raisedByPlayerId: "h4",
    status,
    pairing: null,
    boardPairing: {
      id: "bp4",
      teamPairingId: "tp1",
      teamPairing: { id: "tp1", roundId: "round-1", round: { tournamentId: "t1", roundNumber: 2 } },
    },
  };
}

function pairingDispute() {
  return {
    id: "d1",
    pairingId: "pr1",
    boardPairingId: null,
    raisedByPlayerId: "p1",
    status: "PENDING",
    pairing: { id: "pr1", roundId: "round-1", round: { tournamentId: "t1", roundNumber: 2 } },
    boardPairing: null,
  };
}

function setupTeam(s: TeamRoundStore, dispute: unknown = boardDispute()) {
  store = s;
  recorder.reset();
  wireTeamRoundStore(recorder, store);
  recorder.on("db.resultDispute.findUnique", () => dispute);
  recorder.on("tx.round.findUnique", () => ({ status: store.round.status }));
  // Under the round lock the dispute still exists, as read before.
  recorder.on("tx.resultDispute.findUnique", () => ({ status: (dispute as { status?: string }).status ?? "PENDING" }));
}

type Res = { body: unknown; status: number };

async function resolve(body: unknown): Promise<Res> {
  const { PATCH } = await import("../route");
  return (await PATCH({ json: () => Promise.resolve(body) } as Request, {
    params: Promise.resolve({ id: "t1", disputeId: "d1" }),
  })) as unknown as Res;
}

const roundWrites = () => recorder.log.filter((l) => l.startsWith("tx.round.update"));

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireTournamentAccess).mockResolvedValue({
    permission: "OWNER",
    session: { user: { id: "u1" } },
  } as never);
  setupTeam(makeStore({ status: "IN_PROGRESS" }));
});

describe("dispute on a team board — round-status rule", () => {
  test.each([
    // [label, round status, other boards, finalResult, bye team, expected status, round written?]
    ["PAIRED, boards still open, a result lands", "PAIRED", {}, "DRAW", false, "IN_PROGRESS", true],
    ["PAIRED, nothing decided, NOT_PLAYED lands", "PAIRED", {}, "NOT_PLAYED", false, "PAIRED", false],
    // Decision D7-8: a bye board is decided from the pairing on; it alone does not start the round.
    ["PAIRED + bye team, NOT_PLAYED lands: the bye board alone does not start the round", "PAIRED", {}, "NOT_PLAYED", true, "PAIRED", false],
    ["IN_PROGRESS, boards still open", "IN_PROGRESS", { bp1: "DRAW" }, "DRAW", false, "IN_PROGRESS", false],
    ["IN_PROGRESS, the disputed board was the last open one", "IN_PROGRESS", { bp1: "DRAW", bp2: "DRAW", bp3: "DRAW" }, "DRAW", true, "COMPLETED", true],
    ["COMPLETED, NOT_PLAYED reopens it", "COMPLETED", { bp1: "DRAW", bp2: "DRAW", bp3: "DRAW" }, "NOT_PLAYED", false, "IN_PROGRESS", true],
    ["MARKED PIN: COMPLETED stays complete — COMPLETED is written again", "COMPLETED", { bp1: "DRAW", bp2: "DRAW", bp3: "DRAW" }, "BLACK_WIN", false, "COMPLETED", true],
    ["PAIRED, every board decided at once → COMPLETED", "PAIRED", { bp1: "DRAW", bp2: "DRAW", bp3: "DRAW" }, "DOUBLE_FORFEIT", false, "COMPLETED", true],
  ] as const)("%s", async (_label, status, others, finalResult, withBye, expected, written) => {
    setupTeam(makeStore({ status, results: { ...others, bp4: "WHITE_WIN" }, withBye }));
    // The disputed board's current result is irrelevant to the rule; reset it
    // to what the other boards imply before the write.
    store.teamPairings[0].boards[3].result = status === "COMPLETED" ? "WHITE_WIN" : "NOT_PLAYED";
    const res = await resolve({ status: "RESOLVED", resolution: "r", finalResult });
    expect(res.status).toBe(200);
    expect(store.round.status).toBe(expected);
    expect(roundWrites().length > 0).toBe(written);
  });

  test("a missing round row with boards open writes no status", async () => {
    recorder.on("tx.round.findUnique", () => null);
    await resolve({ status: "RESOLVED", resolution: "r", finalResult: "DRAW" });
    expect(roundWrites()).toEqual([]);
  });

  test("MARKED PIN: not knockout-aware — a KNOCKOUT_TEAM 2:2 with every board in COMPLETES the round (the tournament is never read)", async () => {
    setupTeam(
      makeStore({ status: "IN_PROGRESS", results: { bp1: "WHITE_WIN", bp2: "WHITE_WIN", bp3: "BLACK_WIN" } }),
    );
    await resolve({ status: "RESOLVED", resolution: "r", finalResult: "BLACK_WIN" });
    // bp1 H · bp2 A · bp3 A · bp4 black h4 wins → H — 2:2.
    expect(store.scores().tp1).toEqual([2, 2]);
    expect(store.round.status).toBe("COMPLETED");
    expect(recorder.log.some((l) => l.includes("tournament."))).toBe(false);
  });
});

describe("dispute on a team board — score recompute and statement order", () => {
  test("recomputes the disputed match from the written boards (forfeits, double forfeit 0:0); other matches untouched", async () => {
    setupTeam(
      makeStore({
        status: "IN_PROGRESS",
        withBye: true,
        results: { bp1: "WHITE_WIN_FORFEIT", bp2: "BLACK_WIN_FORFEIT", bp3: "DOUBLE_FORFEIT", bp4: "WHITE_WIN" },
      }),
    );
    await resolve({ status: "RESOLVED", resolution: "r", finalResult: "DRAW_FORFEIT" });
    // bp1 H 1 · bp2 (h2 black) H 1 · bp3 0:0 · bp4 ½:½ → 2.5 : 0.5
    expect(store.scores()).toEqual({ tp1: [2.5, 0.5], tpBye: [4, 0] });
  });

  test("statement order of a RESOLVED team-board dispute", async () => {
    setupTeam(makeStore({ status: "COMPLETED", results: { bp1: "DRAW", bp2: "DRAW", bp3: "DRAW", bp4: "WHITE_WIN" } }));
    await resolve({ status: "RESOLVED", resolution: "replay ordered", finalResult: "NOT_PLAYED" });
    // resolvedAt / revokedAt are wall-clock dates → "<Date>". The highlight
    // revoke is keyed by the player only, not by tournament.
    expect(recorder.log).toMatchInlineSnapshot(`
      [
        "db.resultDispute.findUnique {"include":["boardPairing","pairing"],"where":{"id":"d1"}}",
        "db.$transaction:begin",
        "tx.$queryRaw SELECT "status" FROM "Round" WHERE "id" = ? FOR NO KEY UPDATE ["round-1"]",
        "tx.resultDispute.findUnique {"select":["status"],"where":{"id":"d1"}}",
        "tx.resultDispute.update {"data":{"resolution":"replay ordered","resolvedAt":"<Date>","resolvedByUserId":"u1","status":"RESOLVED"},"where":{"id":"d1"}}",
        "tx.boardPairing.update {"data":{"result":"NOT_PLAYED"},"where":{"id":"bp4"}}",
        "tx.highlight.updateMany {"data":{"revokedAt":"<Date>"},"where":{"playerId":"h4","revokedAt":null}}",
        "tx.teamPairing.findMany {"include":["awayTeam","boardPairings","homeTeam"],"where":{"id":"tp1"}}",
        "tx.boardPairing.findMany {"where":{"teamPairingId":"tp1"}}",
        "tx.teamPairing.update {"data":{"awayScore":1.5,"homeScore":1.5},"where":{"id":"tp1"}}",
        "tx.boardPairing.findMany {"where":{"teamPairing":{"roundId":"round-1"}}}",
        "tx.round.findUnique {"select":["status","tournament"],"where":{"id":"round-1"}}",
        "tx.round.update {"data":{"status":"IN_PROGRESS"},"where":{"id":"round-1"}}",
        "logAudit DISPUTE_RESOLVED (tx)",
        "db.$transaction:commit",
        "syncTournamentStatus ["t1"]",
      ]
    `);
  });

  test("a board whose team pairing cannot be loaded skips the score update but still applies the status rule", async () => {
    setupTeam(makeStore({ status: "PAIRED" }));
    recorder.on("tx.teamPairing.findMany", () => []);
    await resolve({ status: "RESOLVED", resolution: "r", finalResult: "DRAW" });
    expect(recorder.log.some((l) => l.startsWith("tx.teamPairing.update"))).toBe(false);
    expect(store.round.status).toBe("IN_PROGRESS");
  });

  test("statement order of a REJECTED dispute (no result write, no sync)", async () => {
    await resolve({ status: "REJECTED", resolution: "no evidence" });
    expect(recorder.log).toMatchInlineSnapshot(`
      [
        "db.resultDispute.findUnique {"include":["boardPairing","pairing"],"where":{"id":"d1"}}",
        "db.$transaction:begin",
        "tx.$queryRaw SELECT "status" FROM "Round" WHERE "id" = ? FOR NO KEY UPDATE ["round-1"]",
        "tx.resultDispute.findUnique {"select":["status"],"where":{"id":"d1"}}",
        "tx.resultDispute.update {"data":{"resolution":"no evidence","resolvedAt":"<Date>","resolvedByUserId":"u1","status":"REJECTED"},"where":{"id":"d1"}}",
        "logAudit DISPUTE_RESOLVED (tx)",
        "db.$transaction:commit",
      ]
    `);
  });

  test("statement order of a RESOLVED dispute without finalResult (closes, writes nothing, no sync)", async () => {
    await resolve({ status: "RESOLVED", resolution: "settled" });
    expect(recorder.log).toMatchInlineSnapshot(`
      [
        "db.resultDispute.findUnique {"include":["boardPairing","pairing"],"where":{"id":"d1"}}",
        "db.$transaction:begin",
        "tx.$queryRaw SELECT "status" FROM "Round" WHERE "id" = ? FOR NO KEY UPDATE ["round-1"]",
        "tx.resultDispute.findUnique {"select":["status"],"where":{"id":"d1"}}",
        "tx.resultDispute.update {"data":{"resolution":"settled","resolvedAt":"<Date>","resolvedByUserId":"u1","status":"RESOLVED"},"where":{"id":"d1"}}",
        "logAudit DISPUTE_RESOLVED (tx)",
        "db.$transaction:commit",
      ]
    `);
  });
});

describe("dispute on an individual game", () => {
  // Decision D7-7: the individual path now decides the round status too
  // (disputeIndividualRoundStatus) — here the last open game is decided.
  test("statement order: pairing write + highlight revoke, then the round status from all its games, then sync", async () => {
    recorder.reset();
    recorder.on("db.resultDispute.findUnique", () => pairingDispute());
    recorder.on("tx.$queryRaw", () => [{ status: "IN_PROGRESS" }]);
    recorder.on("tx.resultDispute.findUnique", () => ({ status: "PENDING" }));
    recorder.on("tx.pairing.findUnique", () => ({ roundId: "round-1" }));
    recorder.on("tx.round.findUnique", () => ({ status: "IN_PROGRESS", tournamentId: "t1", stageId: null, pairingSystem: null, koRoundIndex: null, koTiebreakStage: null, koBracketType: null, wamPhase: null }));
    recorder.on("tx.tournament.findUnique", () => ({ type: "SWISS", koGamesPerMatch: 1 }));
    recorder.on("tx.pairing.findMany", () => [
      { result: "BLACK_WIN", whitePlayerId: "w", blackPlayerId: "b", boardNumber: 1, koBracketSlot: null, koMatchNumber: null },
      { result: "BYE", whitePlayerId: "c", blackPlayerId: null, boardNumber: 2, koBracketSlot: null, koMatchNumber: null },
    ]);
    await resolve({ status: "RESOLVED", resolution: "corrected", finalResult: "BLACK_WIN" });
    expect(recorder.log).toMatchInlineSnapshot(`
      [
        "db.resultDispute.findUnique {"include":["boardPairing","pairing"],"where":{"id":"d1"}}",
        "db.$transaction:begin",
        "tx.$queryRaw SELECT "status" FROM "Round" WHERE "id" = ? FOR NO KEY UPDATE ["round-1"]",
        "tx.resultDispute.findUnique {"select":["status"],"where":{"id":"d1"}}",
        "tx.resultDispute.update {"data":{"resolution":"corrected","resolvedAt":"<Date>","resolvedByUserId":"u1","status":"RESOLVED"},"where":{"id":"d1"}}",
        "tx.pairing.update {"data":{"result":"BLACK_WIN"},"where":{"id":"pr1"}}",
        "tx.highlight.updateMany {"data":{"revokedAt":"<Date>"},"where":{"playerId":"p1","revokedAt":null}}",
        "tx.pairing.findUnique {"select":["roundId"],"where":{"id":"pr1"}}",
        "tx.round.findUnique {"select":["koBracketType","koRoundIndex","koTiebreakStage","pairingSystem","stageId","status","tournamentId","wamPhase"],"where":{"id":"round-1"}}",
        "tx.tournament.findUnique {"select":["koGamesPerMatch","koPlayAllGames","koRoundGames","koRoundSections","koTotalRounds","matchSections","type"],"where":{"id":"t1"}}",
        "tx.pairing.findMany {"where":{"roundId":"round-1"}}",
        "tx.round.update {"data":{"status":"COMPLETED"},"where":{"id":"round-1"}}",
        "logAudit DISPUTE_RESOLVED (tx)",
        "db.$transaction:commit",
        "syncTournamentStatus ["t1"]",
        "db.tournament.findUnique {"where":{"id":"t1"}}",
      ]
    `);
  });
});

describe("dispute audit", () => {
  test.each([
    ["RESOLVED with a result", { status: "RESOLVED", finalResult: "DRAW" }, { status: "RESOLVED", finalResult: "DRAW" }],
    ["RESOLVED without a result", { status: "RESOLVED" }, { status: "RESOLVED", finalResult: null }],
    ["REJECTED", { status: "REJECTED" }, { status: "REJECTED", finalResult: null }],
  ] as const)("%s → DISPUTE_RESOLVED on the tx, resolution cut to 200 chars", async (_label, body, after) => {
    const resolution = "x".repeat(250);
    await resolve({ ...body, resolution });
    expect(logAudit).toHaveBeenCalledTimes(1);
    const [args, tx] = vi.mocked(logAudit).mock.calls[0];
    expect(recorder.isTx(tx)).toBe(true);
    expect(args).toEqual({
      tournamentId: "t1",
      actor: { kind: "USER", id: "u1" },
      type: "DISPUTE_RESOLVED",
      entity: { type: "dispute", id: "d1" },
      before: { status: "PENDING" },
      after,
      meta: { resolution: "x".repeat(200) },
    });
  });
});

describe("dispute resolution — concurrent writers on one round", () => {
  // A dispute's result write must serialize with every other result writer
  // of the round (rounds PATCH, submission approval, another dispute): the
  // round row is locked before the result is written.
  const LOCK = 'tx.$queryRaw SELECT "status" FROM "Round" WHERE "id" = ? FOR NO KEY UPDATE ["round-1"]';

  test("team board: the round row is locked before the board write", async () => {
    await resolve({ status: "RESOLVED", resolution: "r", finalResult: "DRAW" });
    const lock = recorder.log.indexOf(LOCK);
    const write = recorder.log.findIndex((l) => l.startsWith("tx.boardPairing.update"));
    expect(lock).toBeGreaterThanOrEqual(0);
    expect(write).toBeGreaterThan(lock);
  });

  test("individual game: the round row is locked before the game write", async () => {
    setupTeam(makeStore({ status: "IN_PROGRESS" }), pairingDispute());
    await resolve({ status: "RESOLVED", resolution: "r", finalResult: "DRAW" });
    const lock = recorder.log.indexOf(LOCK);
    const write = recorder.log.findIndex((l) => l.startsWith("tx.pairing.update"));
    expect(lock).toBeGreaterThanOrEqual(0);
    expect(write).toBeGreaterThan(lock);
  });

  test("a dispute closed without a final result takes the lock too (the dispute row lives under the round)", async () => {
    await resolve({ status: "REJECTED", resolution: "r" });
    expect(recorder.log.filter((l) => l === LOCK)).toHaveLength(1);
  });
});

describe("dispute resolution — the round lock first, the dispute re-read under it", () => {
  // The dispute row lives under the round (global lock order,
  // src/lib/rounds/lock.ts): every decision takes the round lock as its
  // first statement — before the dispute update, also for a decision that
  // writes no result — so two arbiters deciding the same dispute serialize,
  // and the second one's audit `before` is the status the first committed
  // (re-resolution stays allowed; see state-machine.test.ts).
  const LOCK = 'tx.$queryRaw SELECT "status" FROM "Round" WHERE "id" = ? FOR NO KEY UPDATE ["round-1"]';
  const afterBegin = (n: number) => recorder.log[recorder.log.indexOf("db.$transaction:begin") + n];

  test.each([
    ["team board, RESOLVED with a result", () => boardDispute(), { status: "RESOLVED", finalResult: "DRAW" }],
    ["individual game, RESOLVED with a result", () => pairingDispute(), { status: "RESOLVED", finalResult: "DRAW" }],
    ["team board, REJECTED", () => boardDispute(), { status: "REJECTED" }],
    ["individual game, RESOLVED without a result", () => pairingDispute(), { status: "RESOLVED" }],
  ] as const)("%s: lock, then the dispute re-read, then the dispute update", async (_label, dispute, body) => {
    setupTeam(makeStore({ status: "IN_PROGRESS" }), dispute());
    const res = await resolve({ ...body, resolution: "r" });
    expect(res.status).toBe(200);
    expect(afterBegin(1)).toBe(LOCK);
    expect(afterBegin(2)).toMatch(/^tx\.resultDispute\.findUnique /);
    expect(afterBegin(3)).toMatch(/^tx\.resultDispute\.update /);
    expect(recorder.log.filter((l) => l === LOCK)).toHaveLength(1);
  });

  test("the audit's before is the dispute status read under the lock (a concurrent resolve committed first)", async () => {
    recorder.on("tx.resultDispute.findUnique", () => ({ status: "RESOLVED" }));
    await resolve({ status: "REJECTED", resolution: "r" });
    expect(vi.mocked(logAudit).mock.calls[0][0]).toMatchObject({ before: { status: "RESOLVED" } });
  });
});

describe("push: the next round of a schedule is announced when a resolution completes the round", () => {
  const ALL_BUT_BP4 = { bp1: "WHITE_WIN", bp2: "DRAW", bp3: "BLACK_WIN" };

  test("a team board resolution that completes the round fires it once, after the commit", async () => {
    setupTeam(makeStore({ status: "IN_PROGRESS", results: ALL_BUT_BP4 }));
    vi.mocked(fireNextRoundPaired).mockImplementation((...a) => recorder.record("fireNextRoundPaired", a));
    const res = await resolve({ status: "RESOLVED", resolution: "ok", finalResult: "DRAW" });
    expect(res.status).toBe(200);
    expect(fireNextRoundPaired).toHaveBeenCalledTimes(1);
    expect(fireNextRoundPaired).toHaveBeenCalledWith("t1", 2);
    expect(recorder.log.indexOf('fireNextRoundPaired ["t1",2]')).toBeGreaterThan(recorder.log.indexOf("db.$transaction:commit"));
  });

  test("a team round that was already COMPLETED does not fire it again", async () => {
    setupTeam(makeStore({ status: "COMPLETED", results: { ...ALL_BUT_BP4, bp4: "WHITE_WIN" } }));
    await resolve({ status: "RESOLVED", resolution: "ok", finalResult: "DRAW" });
    expect(fireNextRoundPaired).not.toHaveBeenCalled();
  });

  test("a resolution that leaves a board open, a rejection, an individual game: no push", async () => {
    await resolve({ status: "RESOLVED", resolution: "ok", finalResult: "DRAW" });
    setupTeam(makeStore({ status: "IN_PROGRESS", results: ALL_BUT_BP4 }));
    await resolve({ status: "REJECTED", resolution: "no" });
    setupTeam(makeStore({ status: "IN_PROGRESS" }), pairingDispute());
    await resolve({ status: "RESOLVED", resolution: "ok", finalResult: "DRAW" });
    expect(fireNextRoundPaired).not.toHaveBeenCalled();
  });
});
