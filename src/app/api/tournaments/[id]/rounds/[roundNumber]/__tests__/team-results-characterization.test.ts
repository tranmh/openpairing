/**
 * Characterization of the TEAM branches of PATCH /api/tournaments/[id]/rounds/[roundNumber]
 * (docs/plans/maintainability-refactoring.md, Issue 4, step D0): board result
 * entry and lineup edit, before they move to src/lib/results/.
 *
 * Pins today's behaviour, including the odd parts (marked "MARKED PIN"). The
 * board / team-pairing / round state lives in an in-memory store
 * (helpers/team-round-store.ts), so the match scores asserted below are the ones
 * the route itself computes from the boards it just wrote. Every transaction
 * body is pinned by its full statement sequence (helpers/tx-recorder.ts).
 *
 * Type coverage: the team branch is chosen by `isTeamTournament(type)`, so it
 * runs for SWISS_TEAM, RR_TEAM and KNOCKOUT_TEAM (identically — nothing in it
 * branches on the type; KNOCKOUT_TEAM is NOT knockout-aware here). SWISS,
 * ROUND_ROBIN, WAM and KNOCKOUT never reach it: a team-shaped body answers 400
 * validationFailed from the individual schema (pinned below).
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
  requireConfigPermission: vi.fn(async () => null),
}));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string, params?: Record<string, unknown>) =>
    params ? `${key} ${JSON.stringify(params)}` : key,
  ),
}));
vi.mock("@/lib/db", async () =>
  (await import("@/app/api/tournaments/[id]/__tests__/helpers/tx-recorder")).recordingDbModule(),
);
vi.mock("@/lib/backup", async () => {
  const { recorder } = await import("@/app/api/tournaments/[id]/__tests__/helpers/tx-recorder");
  return {
    createAutoBackup: vi.fn(async (...a: unknown[]) => recorder.record("createAutoBackup", a)),
  };
});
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
// Push: a lineup edit goes through the change flow; result entry never pushes.
vi.mock("@/lib/push/change", () => ({
  snapshotRoundPush: vi.fn(async () => ({ tournamentId: "t1", roundNumber: 1, view: null, messages: [] })),
  fireRoundChanged: vi.fn(),
  snapshotRoundWithdrawal: vi.fn(async () => []),
  fireRoundWithdrawn: vi.fn(),
}));
// The next round's push after a completing write (src/lib/push/next-round.ts).
vi.mock("@/lib/push/next-round", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/push/next-round")>()),
  fireNextRoundPaired: vi.fn(),
}));
vi.mock("@/lib/tournament-status", async () => {
  const { recorder } = await import("@/app/api/tournaments/[id]/__tests__/helpers/tx-recorder");
  return {
    syncTournamentStatus: vi.fn(async (...a: unknown[]) => {
      recorder.record("syncTournamentStatus", a);
      return null;
    }),
  };
});

import { requireTournamentAccess } from "@/lib/auth-helpers";
import { logAudit } from "@/lib/audit";
import { createAutoBackup } from "@/lib/backup";
import { recorder } from "@/app/api/tournaments/[id]/__tests__/helpers/tx-recorder";
import { fireRoundChanged, snapshotRoundPush } from "@/lib/push/change";
import { fireNextRoundPaired } from "@/lib/push/next-round";
import {
  createTeamRoundStore,
  wireTeamRoundStore,
  type BoardSpec,
  type TeamRoundStore,
} from "@/app/api/tournaments/[id]/__tests__/helpers/team-round-store";

const TEAM_TYPES = ["SWISS_TEAM", "RR_TEAM", "KNOCKOUT_TEAM"] as const;
const INDIVIDUAL_TYPES = ["SWISS", "ROUND_ROBIN", "WAM", "KNOCKOUT"] as const;
type TournamentType = (typeof TEAM_TYPES)[number] | (typeof INDIVIDUAL_TYPES)[number];

/**
 * Four boards with alternating colours. `homeWhiteOnOdd` = the HOME team has
 * white on boards 1 and 3 (the usual team-chess layout); false = the AWAY team
 * has white on the odd boards.
 */
function alternatingBoards(
  prefix: string,
  home: string[],
  away: string[],
  homeWhiteOnOdd: boolean,
): BoardSpec[] {
  return [0, 1, 2, 3].map((i) => {
    const homeIsWhite = (i % 2 === 0) === homeWhiteOnOdd;
    return {
      id: `${prefix}${i + 1}`,
      boardNumber: i + 1,
      white: homeIsWhite ? home[i] : away[i],
      black: homeIsWhite ? away[i] : home[i],
      result: "NOT_PLAYED",
    };
  });
}

const H = ["h1", "h2", "h3", "h4"];
const A = ["a1", "a2", "a3", "a4"];
const C = ["c1", "c2", "c3", "c4"];
const D = ["d1", "d2", "d3", "d4"];
const B = ["b1", "b2", "b3", "b4"];

/**
 * Round 1 of a 4-board team event:
 *  - tp1: home H (white on boards 1+3) vs away A — boards bp1..bp4
 *  - tp2: home C vs away D, the AWAY team white on boards 1+3 — boards cp1..cp4
 *  - tpBye (optional): team B drew the bye — boards bb1..bb4, black = null, result BYE
 */
function makeStore(opts: { status?: string; withBye?: boolean; results?: Record<string, string> } = {}) {
  const store = createTeamRoundStore({
    status: opts.status ?? "PAIRED",
    teamPairings: [
      {
        id: "tp1",
        home: { id: "team-h", members: H },
        away: { id: "team-a", members: A },
        boards: alternatingBoards("bp", H, A, true),
      },
      {
        id: "tp2",
        home: { id: "team-c", members: C },
        away: { id: "team-d", members: D },
        boards: alternatingBoards("cp", C, D, false),
      },
      ...(opts.withBye === false
        ? []
        : [
            {
              id: "tpBye",
              home: { id: "team-b", members: B },
              away: null,
              boards: B.map((p, i) => ({
                id: `bb${i + 1}`,
                boardNumber: i + 1,
                white: p,
                black: null,
                result: "BYE",
              })),
              homeScore: 4,
              awayScore: 0,
            },
          ]),
    ],
  });
  for (const [id, result] of Object.entries(opts.results ?? {})) {
    const board = store.teamPairings.flatMap((tp) => tp.boards).find((b) => b.id === id)!;
    board.result = result;
  }
  return store;
}

let store: TeamRoundStore;

function setup(type: TournamentType, s: TeamRoundStore = makeStore()) {
  store = s;
  recorder.reset();
  // Team leagues: the round's open postponement requests (closed when decided) — none.
  recorder.on("tx.postponementRequest.findMany", () => []);
  wireTeamRoundStore(recorder, store);
  recorder.on("db.round.findUnique", () => ({ ...store.round }));
  recorder.on("db.tournament.findUnique", () => ({ type, koGamesPerMatch: null }));
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireTournamentAccess).mockResolvedValue({
    permission: "OWNER",
    session: { user: { id: "u1" } },
  } as never);
  setup("SWISS_TEAM");
});

type Res = { body: unknown; status: number };

async function patch(body: unknown): Promise<Res> {
  const { PATCH } = await import("../route");
  return (await PATCH({ json: () => Promise.resolve(body) } as Request, {
    params: Promise.resolve({ id: "t1", roundNumber: "1" }),
  })) as unknown as Res;
}

function results(entries: Record<string, string>) {
  return {
    boardResults: Object.entries(entries).map(([boardPairingId, result]) => ({
      boardPairingId,
      result,
    })),
  };
}

function auditArgs() {
  expect(logAudit).toHaveBeenCalledTimes(1);
  return vi.mocked(logAudit).mock.calls[0];
}

describe("team result entry — writes, match score and status (all three team types)", () => {
  test.each(TEAM_TYPES)("%s: first entry on a PAIRED round", async (type) => {
    setup(type);
    const res = await patch(
      results({ bp1: "WHITE_WIN", bp2: "WHITE_WIN", bp3: "DRAW", bp4: "BLACK_WIN" }),
    );

    expect(res.status).toBe(200);
    // The response is the re-selected round (getRound).
    expect(res.body).toMatchObject({ id: "round-1", status: "IN_PROGRESS" });
    // Boards written; tp1 recomputed. Home (H) has white on 1+3:
    // bp1 WHITE_WIN → H 1 · bp2 WHITE_WIN (away white) → A 1 · bp3 DRAW → ½ each ·
    // bp4 BLACK_WIN (home black) → H 1  ⇒  2.5 : 1.5.
    expect(store.results()).toMatchObject({ bp1: "WHITE_WIN", bp2: "WHITE_WIN", bp3: "DRAW", bp4: "BLACK_WIN" });
    expect(store.scores()).toEqual({ tp1: [2.5, 1.5], tp2: [0, 0], tpBye: [4, 0] });
    // tp2 still has unplayed boards → IN_PROGRESS, not COMPLETED.
    expect(store.round.status).toBe("IN_PROGRESS");
    expect(createAutoBackup).not.toHaveBeenCalled();

    const [args, tx] = auditArgs();
    expect(recorder.isTx(tx)).toBe(true);
    expect(args).toEqual({
      tournamentId: "t1",
      actor: { kind: "USER", id: "u1" },
      type: "RESULT_ENTERED",
      entity: { type: "round", id: "1" },
      meta: {
        roundNumber: 1,
        boardCount: 4,
        overrideCount: 0,
        changes: [
          { boardPairingId: "bp1", from: "NOT_PLAYED", to: "WHITE_WIN" },
          { boardPairingId: "bp2", from: "NOT_PLAYED", to: "WHITE_WIN" },
          { boardPairingId: "bp3", from: "NOT_PLAYED", to: "DRAW" },
          { boardPairingId: "bp4", from: "NOT_PLAYED", to: "BLACK_WIN" },
        ],
        teamPlay: true,
      },
    });
  });

  test("statement order of a first entry is identical for the three team types", async () => {
    const logs: Record<string, string[]> = {};
    for (const type of TEAM_TYPES) {
      setup(type);
      await patch(results({ bp1: "WHITE_WIN", bp2: "DRAW" }));
      logs[type] = [...recorder.log];
    }
    expect(logs.RR_TEAM).toEqual(logs.SWISS_TEAM);
    expect(logs.KNOCKOUT_TEAM).toEqual(logs.SWISS_TEAM);
    expect(logs.SWISS_TEAM).toMatchInlineSnapshot(`
      [
        "db.round.findUnique {"include":["pairings"],"where":{"tournamentId_roundNumber":{"roundNumber":1,"tournamentId":"t1"}}}",
        "db.tournament.findUnique {"select":["encounterDrawsAllowed","encounterGames","encounterInSchedule","encounterMode","encounterPointsDraw","encounterPointsLoss","encounterPointsWin","encounterScoring","encounterSections","koGamesPerMatch","koPlayAllGames","koRoundGames","koRoundSections","koTotalRounds","leagueLineups","matchSections","type"],"where":{"id":"t1"}}",
        "db.teamPairing.findMany {"include":["awayTeam","boardPairings","homeTeam"],"where":{"roundId":"round-1"}}",
        "db.boardPairing.findMany {"select":["id","result"],"where":{"id":{"in":["bp1","bp2"]}}}",
        "db.$transaction:begin",
        "tx.$queryRaw SELECT "status" FROM "Round" WHERE "id" = ? FOR NO KEY UPDATE ["round-1"]",
        "tx.teamPairing.findMany {"include":["awayTeam","boardPairings","homeTeam"],"where":{"roundId":"round-1"}}",
        "tx.boardPairing.update {"data":{"result":"WHITE_WIN"},"where":{"id":"bp1"}}",
        "tx.boardPairing.update {"data":{"result":"DRAW"},"where":{"id":"bp2"}}",
        "tx.boardPairing.findMany {"where":{"teamPairingId":"tp1"}}",
        "tx.teamPairing.update {"data":{"awayScore":0.5,"homeScore":1.5},"where":{"id":"tp1"}}",
        "tx.boardPairing.findMany {"where":{"teamPairing":{"roundId":"round-1"}}}",
        "tx.round.update {"data":{"status":"IN_PROGRESS"},"where":{"id":"round-1"}}",
        "tx.postponementRequest.findMany {"select":["id","teamPairing"],"where":{"status":{"in":["REQUESTED","CONSENTED","DECLINED"]},"teamPairing":{"roundId":"round-1"}}}",
        "logAudit RESULT_ENTERED (tx)",
        "db.$transaction:commit",
        "syncTournamentStatus ["t1"]",
        "db.tournament.findUnique {"select":["type"],"where":{"id":"t1"}}",
        "db.round.findUnique {"include":["pairings","teamPairings"],"where":{"tournamentId_roundNumber":{"roundNumber":1,"tournamentId":"t1"}}}",
      ]
    `);
  });

  test("forfeit codes: WHITE/BLACK_WIN_FORFEIT score 1-0, DRAW_FORFEIT ½-½, DOUBLE_FORFEIT 0-0", async () => {
    await patch(
      results({
        bp1: "WHITE_WIN_FORFEIT", // home white → H 1
        bp2: "BLACK_WIN_FORFEIT", // home black → H 1
        bp3: "DOUBLE_FORFEIT", // nobody scores
        bp4: "DRAW_FORFEIT", // ½ each
      }),
    );
    // MARKED PIN: a double forfeit scores 0-0, so the match total is 3, not 4.
    expect(store.scores().tp1).toEqual([2.5, 0.5]);
  });

  test("the away team having white on the odd boards is scored from the roster, not the board number", async () => {
    await patch(
      results({
        cp1: "WHITE_WIN", // d1 (away) white → D 1
        cp2: "WHITE_WIN", // c2 (home) white → C 1
        cp3: "BLACK_WIN", // c3 (home) black → C 1
        cp4: "DRAW",
      }),
    );
    expect(store.scores()).toEqual({ tp1: [0, 0], tp2: [2.5, 1.5], tpBye: [4, 0] });
  });

  test("unplayed boards score nothing; a partial entry recomputes only the touched match", async () => {
    store.teamPairings[1].homeScore = 9; // stale value on tp2 — must stay untouched
    await patch(results({ bp1: "BLACK_WIN" }));
    expect(store.scores()).toEqual({ tp1: [0, 1], tp2: [9, 0], tpBye: [4, 0] });
  });

  test.each(TEAM_TYPES)(
    "%s: every non-bye board decided → COMPLETED (bye boards never block)",
    async (type) => {
      setup(type);
      const res = await patch(
        results({
          cp1: "DRAW",
          bp1: "WHITE_WIN",
          bp2: "BLACK_WIN",
          bp3: "DRAW",
          bp4: "DRAW",
          cp2: "DRAW",
          cp3: "DRAW",
          cp4: "DRAW",
        }),
      );
      expect(res.status).toBe(200);
      expect(store.round.status).toBe("COMPLETED");
      expect(store.scores()).toEqual({ tp1: [3, 1], tp2: [2, 2], tpBye: [4, 0] });
    },
  );

  test("statement order of a completing entry spanning two matches (recompute order = first board's match first)", async () => {
    await patch(
      results({
        cp1: "DRAW",
        bp1: "WHITE_WIN",
        bp2: "BLACK_WIN",
        bp3: "DRAW",
        bp4: "DRAW",
        cp2: "DRAW",
        cp3: "DRAW",
        cp4: "DRAW",
      }),
    );
    expect(recorder.log).toMatchInlineSnapshot(`
      [
        "db.round.findUnique {"include":["pairings"],"where":{"tournamentId_roundNumber":{"roundNumber":1,"tournamentId":"t1"}}}",
        "db.tournament.findUnique {"select":["encounterDrawsAllowed","encounterGames","encounterInSchedule","encounterMode","encounterPointsDraw","encounterPointsLoss","encounterPointsWin","encounterScoring","encounterSections","koGamesPerMatch","koPlayAllGames","koRoundGames","koRoundSections","koTotalRounds","leagueLineups","matchSections","type"],"where":{"id":"t1"}}",
        "db.teamPairing.findMany {"include":["awayTeam","boardPairings","homeTeam"],"where":{"roundId":"round-1"}}",
        "db.boardPairing.findMany {"select":["id","result"],"where":{"id":{"in":["cp1","bp1","bp2","bp3","bp4","cp2","cp3","cp4"]}}}",
        "db.$transaction:begin",
        "tx.$queryRaw SELECT "status" FROM "Round" WHERE "id" = ? FOR NO KEY UPDATE ["round-1"]",
        "tx.teamPairing.findMany {"include":["awayTeam","boardPairings","homeTeam"],"where":{"roundId":"round-1"}}",
        "tx.boardPairing.update {"data":{"result":"DRAW"},"where":{"id":"cp1"}}",
        "tx.boardPairing.update {"data":{"result":"WHITE_WIN"},"where":{"id":"bp1"}}",
        "tx.boardPairing.update {"data":{"result":"BLACK_WIN"},"where":{"id":"bp2"}}",
        "tx.boardPairing.update {"data":{"result":"DRAW"},"where":{"id":"bp3"}}",
        "tx.boardPairing.update {"data":{"result":"DRAW"},"where":{"id":"bp4"}}",
        "tx.boardPairing.update {"data":{"result":"DRAW"},"where":{"id":"cp2"}}",
        "tx.boardPairing.update {"data":{"result":"DRAW"},"where":{"id":"cp3"}}",
        "tx.boardPairing.update {"data":{"result":"DRAW"},"where":{"id":"cp4"}}",
        "tx.boardPairing.findMany {"where":{"teamPairingId":"tp2"}}",
        "tx.teamPairing.update {"data":{"awayScore":2,"homeScore":2},"where":{"id":"tp2"}}",
        "tx.boardPairing.findMany {"where":{"teamPairingId":"tp1"}}",
        "tx.teamPairing.update {"data":{"awayScore":1,"homeScore":3},"where":{"id":"tp1"}}",
        "tx.boardPairing.findMany {"where":{"teamPairing":{"roundId":"round-1"}}}",
        "tx.round.update {"data":{"status":"COMPLETED"},"where":{"id":"round-1"}}",
        "tx.postponementRequest.findMany {"select":["id","teamPairing"],"where":{"status":{"in":["REQUESTED","CONSENTED","DECLINED"]},"teamPairing":{"roundId":"round-1"}}}",
        "logAudit RESULT_ENTERED (tx)",
        "db.$transaction:commit",
        "syncTournamentStatus ["t1"]",
        "db.tournament.findUnique {"select":["type"],"where":{"id":"t1"}}",
        "db.round.findUnique {"include":["pairings","teamPairings"],"where":{"tournamentId_roundNumber":{"roundNumber":1,"tournamentId":"t1"}}}",
      ]
    `);
  });

  test("MARKED PIN: KNOCKOUT_TEAM is not knockout-aware — a 2:2 tied match with all boards in COMPLETES the round", async () => {
    setup("KNOCKOUT_TEAM", makeStore({ withBye: false, results: { cp1: "DRAW", cp2: "DRAW", cp3: "DRAW", cp4: "DRAW" } }));
    await patch(results({ bp1: "WHITE_WIN", bp2: "WHITE_WIN", bp3: "WHITE_WIN", bp4: "WHITE_WIN" }));
    expect(store.scores().tp1).toEqual([2, 2]);
    expect(store.round.status).toBe("COMPLETED");
  });

  test("an IN_PROGRESS round with boards still open gets no round.update", async () => {
    setup("SWISS_TEAM", makeStore({ status: "IN_PROGRESS", results: { bp1: "DRAW" } }));
    await patch(results({ bp2: "DRAW" }));
    expect(store.round.status).toBe("IN_PROGRESS");
    expect(recorder.log.filter((l) => l.startsWith("tx.round."))).toEqual([]);
  });

  test("MARKED PIN: clearing every result of an IN_PROGRESS round leaves it IN_PROGRESS (never back to PAIRED)", async () => {
    setup("RR_TEAM", makeStore({ status: "IN_PROGRESS", withBye: false, results: { bp1: "WHITE_WIN" } }));
    await patch(results({ bp1: "NOT_PLAYED" }));
    expect(store.round.status).toBe("IN_PROGRESS");
    expect(store.scores().tp1).toEqual([0, 0]);
    expect(recorder.log.filter((l) => l.startsWith("tx.round."))).toEqual([]);
  });

  test("a PAIRED round without a bye: sending only NOT_PLAYED changes no status", async () => {
    setup("SWISS_TEAM", makeStore({ withBye: false }));
    await patch(results({ bp1: "NOT_PLAYED" }));
    expect(store.round.status).toBe("PAIRED");
  });

  // Decision D7-8: the bye boards are decided from the pairing on; they do not start the round.
  test("a PAIRED round WITH a bye team stays PAIRED on a NOT_PLAYED-only entry; a real result starts it", async () => {
    await patch(results({ bp1: "NOT_PLAYED" }));
    expect(store.round.status).toBe("PAIRED");
    await patch(results({ bp1: "DRAW" }));
    expect(store.round.status).toBe("IN_PROGRESS");
  });
});

describe("team result entry — later edits and completed rounds", () => {
  test("a COMPLETED round rejects a later edit with 400 roundAlreadyCompleted before reading the tournament", async () => {
    setup("SWISS_TEAM", makeStore({ status: "COMPLETED" }));
    const res = await patch(results({ bp1: "BLACK_WIN" }));
    expect(res).toEqual({ status: 400, body: { error: "roundAlreadyCompleted" } });
    expect(recorder.log).toMatchInlineSnapshot(`
      [
        "db.round.findUnique {"include":["pairings"],"where":{"tournamentId_roundNumber":{"roundNumber":1,"tournamentId":"t1"}}}",
      ]
    `);
  });

  test("a COMPLETED round rejects a lineup edit the same way", async () => {
    setup("RR_TEAM", makeStore({ status: "COMPLETED" }));
    const res = await patch({
      boardPlayerUpdates: [{ boardPairingId: "bp1", whitePlayerId: "h1", blackPlayerId: "a1" }],
    });
    expect(res).toEqual({ status: 400, body: { error: "roundAlreadyCompleted" } });
  });
});

describe("team result entry — validation (400 before any write)", () => {
  test("a board of another round → 400 boardPairingNotInRound with the id", async () => {
    const res = await patch(results({ foreign: "WHITE_WIN" }));
    expect(res).toEqual({
      status: 400,
      body: { error: 'boardPairingNotInRound {"boardPairingId":"foreign"}' },
    });
    expect(recorder.log).toMatchInlineSnapshot(`
      [
        "db.round.findUnique {"include":["pairings"],"where":{"tournamentId_roundNumber":{"roundNumber":1,"tournamentId":"t1"}}}",
        "db.tournament.findUnique {"select":["encounterDrawsAllowed","encounterGames","encounterInSchedule","encounterMode","encounterPointsDraw","encounterPointsLoss","encounterPointsWin","encounterScoring","encounterSections","koGamesPerMatch","koPlayAllGames","koRoundGames","koRoundSections","koTotalRounds","leagueLineups","matchSections","type"],"where":{"id":"t1"}}",
        "db.teamPairing.findMany {"include":["awayTeam","boardPairings","homeTeam"],"where":{"roundId":"round-1"}}",
        "db.round.findUnique {"select":["id"],"where":{"id":"round-1"}}",
      ]
    `);
  });

  test("a bye board → 400 cannotUpdateByeBoardResult", async () => {
    const res = await patch(results({ bb1: "WHITE_WIN" }));
    expect(res).toEqual({ status: 400, body: { error: "cannotUpdateByeBoardResult" } });
    expect(createAutoBackup).not.toHaveBeenCalled();
    expect(store.results().bb1).toBe("BYE");
  });

  test("the first offending entry in body order wins", async () => {
    let res = await patch(results({ bb1: "WHITE_WIN", foreign: "WHITE_WIN" }));
    expect(res.body).toEqual({ error: "cannotUpdateByeBoardResult" });
    res = await patch(results({ foreign: "WHITE_WIN", bb1: "WHITE_WIN" }));
    expect(res.body).toEqual({ error: 'boardPairingNotInRound {"boardPairingId":"foreign"}' });
  });

  test("validation runs before the override backup: an override next to a foreign board writes nothing", async () => {
    setup("SWISS_TEAM", makeStore({ status: "IN_PROGRESS", results: { bp1: "WHITE_WIN" } }));
    const res = await patch(results({ bp1: "BLACK_WIN", foreign: "DRAW" }));
    expect(res.status).toBe(400);
    expect(createAutoBackup).not.toHaveBeenCalled();
    expect(store.results().bp1).toBe("WHITE_WIN");
  });

  test.each([
    ["an individual-shaped body", { results: [{ pairingId: "bp1", result: "WHITE_WIN" }] }],
    ["an empty boardResults array", { boardResults: [] }],
    ["a bye code", { boardResults: [{ boardPairingId: "bp1", result: "BYE" }] }],
    ["an unknown code", { boardResults: [{ boardPairingId: "bp1", result: "1-0" }] }],
  ])("%s → 400 validationFailed", async (_label, body) => {
    const res = await patch(body);
    expect(res.status).toBe(400);
    expect((res.body as { error: string }).error).toBe("validationFailed");
    expect(recorder.log.some((l) => l.includes("$transaction"))).toBe(false);
  });
});

describe("team result entry — entry vs override classification", () => {
  test("a mixed batch: only a change away from a decided result counts as an override", async () => {
    setup(
      "SWISS_TEAM",
      makeStore({ status: "IN_PROGRESS", results: { bp1: "WHITE_WIN", bp2: "DRAW", bp3: "BLACK_WIN" } }),
    );
    await patch(
      results({
        bp1: "BLACK_WIN", // decided → different: override
        bp2: "DRAW", // decided → same: not an override
        bp3: "NOT_PLAYED", // decided → cleared: override
        bp4: "WHITE_WIN", // NOT_PLAYED → decided: entry
        cp1: "NOT_PLAYED", // NOT_PLAYED → NOT_PLAYED: not an override
      }),
    );

    expect(createAutoBackup).toHaveBeenCalledTimes(1);
    expect(createAutoBackup).toHaveBeenCalledWith("t1", "RESULT_OVERRIDDEN", 1);
    const [args] = auditArgs();
    expect(args).toMatchObject({
      type: "RESULT_OVERRIDDEN",
      meta: {
        boardCount: 5,
        overrideCount: 2,
        changes: [
          { boardPairingId: "bp1", from: "WHITE_WIN", to: "BLACK_WIN" },
          { boardPairingId: "bp2", from: "DRAW", to: "DRAW" },
          { boardPairingId: "bp3", from: "BLACK_WIN", to: "NOT_PLAYED" },
          { boardPairingId: "bp4", from: "NOT_PLAYED", to: "WHITE_WIN" },
          { boardPairingId: "cp1", from: "NOT_PLAYED", to: "NOT_PLAYED" },
        ],
        teamPlay: true,
      },
    });
    // The backup is taken BEFORE the transaction opens.
    expect(recorder.log).toMatchInlineSnapshot(`
      [
        "db.round.findUnique {"include":["pairings"],"where":{"tournamentId_roundNumber":{"roundNumber":1,"tournamentId":"t1"}}}",
        "db.tournament.findUnique {"select":["encounterDrawsAllowed","encounterGames","encounterInSchedule","encounterMode","encounterPointsDraw","encounterPointsLoss","encounterPointsWin","encounterScoring","encounterSections","koGamesPerMatch","koPlayAllGames","koRoundGames","koRoundSections","koTotalRounds","leagueLineups","matchSections","type"],"where":{"id":"t1"}}",
        "db.teamPairing.findMany {"include":["awayTeam","boardPairings","homeTeam"],"where":{"roundId":"round-1"}}",
        "db.boardPairing.findMany {"select":["id","result"],"where":{"id":{"in":["bp1","bp2","bp3","bp4","cp1"]}}}",
        "createAutoBackup ["t1","RESULT_OVERRIDDEN",1]",
        "db.$transaction:begin",
        "tx.$queryRaw SELECT "status" FROM "Round" WHERE "id" = ? FOR NO KEY UPDATE ["round-1"]",
        "tx.teamPairing.findMany {"include":["awayTeam","boardPairings","homeTeam"],"where":{"roundId":"round-1"}}",
        "tx.boardPairing.update {"data":{"result":"BLACK_WIN"},"where":{"id":"bp1"}}",
        "tx.boardPairing.update {"data":{"result":"DRAW"},"where":{"id":"bp2"}}",
        "tx.boardPairing.update {"data":{"result":"NOT_PLAYED"},"where":{"id":"bp3"}}",
        "tx.boardPairing.update {"data":{"result":"WHITE_WIN"},"where":{"id":"bp4"}}",
        "tx.boardPairing.update {"data":{"result":"NOT_PLAYED"},"where":{"id":"cp1"}}",
        "tx.boardPairing.findMany {"where":{"teamPairingId":"tp1"}}",
        "tx.teamPairing.update {"data":{"awayScore":2.5,"homeScore":0.5},"where":{"id":"tp1"}}",
        "tx.boardPairing.findMany {"where":{"teamPairingId":"tp2"}}",
        "tx.teamPairing.update {"data":{"awayScore":0,"homeScore":0},"where":{"id":"tp2"}}",
        "tx.boardPairing.findMany {"where":{"teamPairing":{"roundId":"round-1"}}}",
        "tx.postponementRequest.findMany {"select":["id","teamPairing"],"where":{"status":{"in":["REQUESTED","CONSENTED","DECLINED"]},"teamPairing":{"roundId":"round-1"}}}",
        "logAudit RESULT_OVERRIDDEN (tx)",
        "db.$transaction:commit",
        "syncTournamentStatus ["t1"]",
        "db.tournament.findUnique {"select":["type"],"where":{"id":"t1"}}",
        "db.round.findUnique {"include":["pairings","teamPairings"],"where":{"tournamentId_roundNumber":{"roundNumber":1,"tournamentId":"t1"}}}",
      ]
    `);
  });

  test("re-sending the same results is an entry: no backup, RESULT_ENTERED", async () => {
    setup("RR_TEAM", makeStore({ status: "IN_PROGRESS", results: { bp1: "WHITE_WIN" } }));
    await patch(results({ bp1: "WHITE_WIN" }));
    expect(createAutoBackup).not.toHaveBeenCalled();
    expect(auditArgs()[0]).toMatchObject({ type: "RESULT_ENTERED", meta: { overrideCount: 0 } });
  });

  test("MARKED PIN: the same board twice in one body is written twice and classified per entry", async () => {
    setup("SWISS_TEAM", makeStore({ status: "IN_PROGRESS", results: { bp1: "WHITE_WIN" } }));
    await patch({
      boardResults: [
        { boardPairingId: "bp1", result: "BLACK_WIN" },
        { boardPairingId: "bp1", result: "DRAW" },
      ],
    });
    expect(store.results().bp1).toBe("DRAW");
    expect(auditArgs()[0]).toMatchObject({
      meta: { boardCount: 2, overrideCount: 2 },
    });
    expect(recorder.log.filter((l) => l.startsWith("tx.boardPairing.update"))).toHaveLength(2);
  });
});

describe("team vs individual routing (all seven types)", () => {
  test.each([...TEAM_TYPES, ...INDIVIDUAL_TYPES])(
    "%s: a boardResults body",
    async (type) => {
      setup(type);
      const res = await patch(results({ bp1: "WHITE_WIN" }));
      if ((TEAM_TYPES as readonly string[]).includes(type)) {
        expect(res.status).toBe(200);
        expect(store.results().bp1).toBe("WHITE_WIN");
      } else {
        // Individual schema: `results` is required.
        expect(res.status).toBe(400);
        expect((res.body as { error: string }).error).toBe("validationFailed");
      }
    },
  );

  test.each([...TEAM_TYPES, ...INDIVIDUAL_TYPES])(
    "%s: a boardPlayerUpdates body",
    async (type) => {
      setup(type);
      const res = await patch({
        boardPlayerUpdates: [{ boardPairingId: "bp1", whitePlayerId: "h1", blackPlayerId: "a1" }],
      });
      if ((TEAM_TYPES as readonly string[]).includes(type)) {
        expect(res.status).toBe(200);
      } else {
        expect(res.status).toBe(400);
        expect((res.body as { error: string }).error).toBe("validationFailed");
      }
    },
  );
});

describe("lineup edit (boardPlayerUpdates)", () => {
  function lineup(...updates: [string, string, string][]) {
    return {
      boardPlayerUpdates: updates.map(([boardPairingId, whitePlayerId, blackPlayerId]) => ({
        boardPairingId,
        whitePlayerId,
        blackPlayerId,
      })),
    };
  }

  test.each(TEAM_TYPES)("%s: success writes each board in body order — no audit, no backup, no status change, no sync", async (type) => {
    setup(type);
    // Swap two boards of tp1 (h1/a1 on bp1 ↔ h3/a3 on bp3) and two of tp2.
    const res = await patch(
      lineup(["bp1", "h3", "a3"], ["bp3", "h1", "a1"], ["cp2", "c4", "d4"], ["cp4", "c2", "d2"]),
    );
    expect(res.status).toBe(200);
    expect(store.teamPairings[0].boards.map((b) => [b.id, b.white, b.black])).toEqual([
      ["bp1", "h3", "a3"],
      ["bp2", "a2", "h2"],
      ["bp3", "h1", "a1"],
      ["bp4", "a4", "h4"],
    ]);
    expect(logAudit).not.toHaveBeenCalled();
    expect(createAutoBackup).not.toHaveBeenCalled();
    expect(store.round.status).toBe("PAIRED");
  });

  test("statement order of a lineup edit", async () => {
    await patch(lineup(["bp1", "h3", "a3"], ["bp3", "h1", "a1"]));
    expect(recorder.log).toMatchInlineSnapshot(`
      [
        "db.round.findUnique {"include":["pairings"],"where":{"tournamentId_roundNumber":{"roundNumber":1,"tournamentId":"t1"}}}",
        "db.tournament.findUnique {"select":["encounterDrawsAllowed","encounterGames","encounterInSchedule","encounterMode","encounterPointsDraw","encounterPointsLoss","encounterPointsWin","encounterScoring","encounterSections","koGamesPerMatch","koPlayAllGames","koRoundGames","koRoundSections","koTotalRounds","leagueLineups","matchSections","type"],"where":{"id":"t1"}}",
        "db.teamPairing.findMany {"include":["awayTeam","boardPairings","homeTeam"],"where":{"roundId":"round-1"}}",
        "db.$transaction:begin",
        "tx.$queryRaw SELECT "status" FROM "Round" WHERE "id" = ? FOR NO KEY UPDATE ["round-1"]",
        "tx.teamPairing.findMany {"include":["awayTeam","boardPairings","homeTeam"],"where":{"roundId":"round-1"}}",
        "tx.boardPairing.update {"data":{"blackPlayerId":"a3","whitePlayerId":"h3"},"where":{"id":"bp1"}}",
        "tx.boardPairing.update {"data":{"blackPlayerId":"a1","whitePlayerId":"h1"},"where":{"id":"bp3"}}",
        "db.$transaction:commit",
        "db.tournament.findUnique {"select":["type"],"where":{"id":"t1"}}",
        "db.round.findUnique {"include":["pairings","teamPairings"],"where":{"tournamentId_roundNumber":{"roundNumber":1,"tournamentId":"t1"}}}",
      ]
    `);
  });

  test("400 boardPairingNotInRound for a board of another round", async () => {
    const res = await patch(lineup(["foreign", "h1", "a1"]));
    expect(res).toEqual({
      status: 400,
      body: { error: 'boardPairingNotInRound {"boardPairingId":"foreign"}' },
    });
  });

  // LINEUP_AFTER_RESULT (docs/plans/arbiter-flexibility.md, Phase 4): the
  // explained block (409, class ii) naming the board; the way out is the
  // result entry of the round.
  test("409 LINEUP_AFTER_RESULT once the board has a result", async () => {
    setup("SWISS_TEAM", makeStore({ status: "IN_PROGRESS", results: { bp3: "DRAW" } }));
    const res = await patch(lineup(["bp1", "h1", "a1"], ["bp3", "h3", "a3"]));
    expect(res).toEqual({
      status: 409,
      body: {
        error: "cannotChangeLineupAfterResult {}",
        code: "LINEUP_AFTER_RESULT",
        block: {
          code: "LINEUP_AFTER_RESULT",
          reason: 'reason.LINEUP_AFTER_RESULT {"board":3}',
          consequence: null,
          overridable: false,
          ack: null,
          workarounds: [
            {
              id: "enterResults",
              kind: "action",
              label: 'workaround.enterResults {"roundNumber":1}',
              params: { roundNumber: 1 },
            },
          ],
        },
      },
    });
    expect(recorder.log.some((l) => l.startsWith("db.$transaction"))).toBe(false);
  });

  test("a bye board (result BYE) is refused by the result check, before the roster check", async () => {
    const res = await patch(lineup(["bb1", "b2", "a1"]));
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      code: "LINEUP_AFTER_RESULT",
      block: { code: "LINEUP_AFTER_RESULT", reason: 'reason.LINEUP_AFTER_RESULT {"board":1}' },
    });
  });

  test.each([
    // bp1: home has white today.
    ["home-white board, white not in the home team", ["bp1", "a2", "a1"], 'playerNotInHomeTeam {"playerId":"a2"}'],
    ["home-white board, black not in the away team", ["bp1", "h2", "h3"], 'playerNotInAwayTeam {"playerId":"h3"}'],
    // bp2: away has white today.
    ["away-white board, white not in the away team", ["bp2", "h1", "h2"], 'playerNotInAwayTeam {"playerId":"h1"}'],
    ["away-white board, black not in the home team", ["bp2", "a1", "a3"], 'playerNotInHomeTeam {"playerId":"a3"}'],
    // A player of a different match entirely.
    ["a player of another match", ["bp1", "c1", "a1"], 'playerNotInHomeTeam {"playerId":"c1"}'],
  ] as const)("400 for %s", async (_label, update, error) => {
    const res = await patch(lineup([...update] as [string, string, string]));
    expect(res).toEqual({ status: 400, body: { error } });
    expect(recorder.log.some((l) => l.includes("$transaction"))).toBe(false);
  });

  test("MARKED PIN: colours cannot be flipped by a lineup edit — the side that has white today must keep it", async () => {
    // bp1 has home white; putting the away player on white is refused as
    // "white not in the home team".
    const res = await patch(lineup(["bp1", "a1", "h1"]));
    expect(res.body).toEqual({ error: 'playerNotInHomeTeam {"playerId":"a1"}' });
  });

  test("400 duplicatePlayerOnBoards when the proposed lineup seats a player twice in one match", async () => {
    // h3 already plays bp3, which this request leaves unchanged.
    const res = await patch(lineup(["bp1", "h3", "a1"]));
    expect(res).toEqual({ status: 400, body: { error: "duplicatePlayerOnBoards" } });
  });

  test("the duplicate check runs only after every update passed its own checks", async () => {
    // Update 1 would be a duplicate, update 2 is a foreign board: the per-update
    // loop finishes first, so the foreign board wins.
    const res = await patch(lineup(["bp1", "h3", "a1"], ["foreign", "h1", "a1"]));
    expect(res.body).toEqual({ error: 'boardPairingNotInRound {"boardPairingId":"foreign"}' });
  });

  test("a player may move between boards inside one request (proposed state, not current state, is checked)", async () => {
    const res = await patch(lineup(["bp1", "h3", "a1"], ["bp3", "h1", "a3"]));
    expect(res.status).toBe(200);
  });

  test("an empty boardPlayerUpdates array is still routed to the lineup schema → 400 validationFailed", async () => {
    const res = await patch({ boardPlayerUpdates: [] });
    expect(res.status).toBe(400);
    expect((res.body as { error: string }).error).toBe("validationFailed");
  });

  test("a body carrying both boardPlayerUpdates and boardResults is a lineup edit (results ignored)", async () => {
    const res = await patch({
      ...lineup(["bp1", "h3", "a3"], ["bp3", "h1", "a1"]),
      ...results({ bp2: "WHITE_WIN" }),
    });
    expect(res.status).toBe(200);
    expect(store.results().bp2).toBe("NOT_PLAYED");
    expect(logAudit).not.toHaveBeenCalled();
  });
});

describe("push: a lineup edit tells the players their boards; result entry sends nothing", () => {
  test.each(TEAM_TYPES)("%s: lineup edit → snapshot before the transaction, changed push after it", async (type) => {
    setup(type);
    const res = await patch({
      boardPlayerUpdates: [{ boardPairingId: "bp1", whitePlayerId: "h3", blackPlayerId: "a3" }, { boardPairingId: "bp3", whitePlayerId: "h1", blackPlayerId: "a1" }],
    });
    expect(res.status).toBe(200);
    expect(snapshotRoundPush).toHaveBeenCalledWith("round-1");
    expect(fireRoundChanged).toHaveBeenCalledWith(expect.objectContaining({ roundNumber: 1 }), "round-1");
    const begin = recorder.log.indexOf("db.$transaction:begin");
    expect(begin).toBeGreaterThan(-1);
    expect(vi.mocked(snapshotRoundPush).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(fireRoundChanged).mock.invocationCallOrder[0],
    );
  });

  test.each(TEAM_TYPES)("%s: result entry triggers no push", async (type) => {
    setup(type);
    const res = await patch(results({ bp1: "WHITE_WIN" }));
    expect(res.status).toBe(200);
    expect(snapshotRoundPush).not.toHaveBeenCalled();
    expect(fireRoundChanged).not.toHaveBeenCalled();
  });
});

describe("team results — concurrent writers on one round", () => {
  // Same write skew as the individual path (two PATCHes for different team
  // matches each saw the other's boards unplayed): the round row is locked
  // first, before any board write. Lineup edits take the same lock first (see
  // below). Real-DB proof: result-entry-race.integration.test.ts.
  test.each(TEAM_TYPES)("%s: the round row is locked first in the transaction", async (type) => {
    setup(type);
    const res = await patch(results({ bp1: "WHITE_WIN" }));
    expect(res.status).toBe(200);
    const begin = recorder.log.indexOf("db.$transaction:begin");
    expect(begin).toBeGreaterThanOrEqual(0);
    expect(recorder.log[begin + 1]).toBe(
      'tx.$queryRaw SELECT "status" FROM "Round" WHERE "id" = ? FOR NO KEY UPDATE ["round-1"]',
    );
  });
});

describe("team results and lineup edits — the round status read under the round lock", () => {
  // Same stale-status race as the individual path (see its characterization):
  // the COMPLETED guard and the status rule decide on the status the round
  // lock returns, not on the read before the transaction.
  test.each(TEAM_TYPES)("%s: a round completed while the PATCH waited answers the guard's 400 and writes nothing", async (type) => {
    setup(type, makeStore({ status: "IN_PROGRESS", results: { bp1: "WHITE_WIN" } }));
    recorder.on("tx.$queryRaw", () => [{ status: "COMPLETED" }]);

    const res = await patch(results({ bp1: "NOT_PLAYED" }));

    expect(res).toEqual({ status: 400, body: { error: "roundAlreadyCompleted" } });
    expect(recorder.log.some((l) => l.startsWith("tx.boardPairing.update"))).toBe(false);
    expect(recorder.log.some((l) => l.startsWith("tx.round.update"))).toBe(false);
    expect(logAudit).not.toHaveBeenCalled();
  });

  test("the status rule reads the locked status (IN_PROGRESS under the lock, PAIRED before it → no promotion write)", async () => {
    setup("SWISS_TEAM", makeStore({ status: "PAIRED" }));
    recorder.on("tx.$queryRaw", () => [{ status: "IN_PROGRESS" }]);

    const res = await patch(results({ bp1: "WHITE_WIN" }));

    expect(res.status).toBe(200);
    expect(recorder.log.some((l) => l.startsWith("tx.round.update"))).toBe(false);
  });

  // A lineup edit rewrites board rows of an existing round: it takes the
  // round lock first (global lock order, src/lib/rounds/lock.ts) and decides
  // on the boards as they are under the lock — a result entered on the board
  // while the edit waited must still refuse the edit.
  test("lineup edit: the round row is locked first, and the boards are re-validated under the lock", async () => {
    // A result on bp1 commits while the edit waits for the lock: when the
    // lock is granted, the board carries it.
    recorder.on("tx.$queryRaw", () => {
      store.teamPairings[0].boards[0].result = "DRAW";
      return [{ status: "IN_PROGRESS" }];
    });
    const res = await patch({
      boardPlayerUpdates: [
        { boardPairingId: "bp1", whitePlayerId: "h3", blackPlayerId: "a3" },
        { boardPairingId: "bp3", whitePlayerId: "h1", blackPlayerId: "a1" },
      ],
    });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      error: "cannotChangeLineupAfterResult {}",
      code: "LINEUP_AFTER_RESULT",
      block: { code: "LINEUP_AFTER_RESULT", reason: 'reason.LINEUP_AFTER_RESULT {"board":1}', overridable: false },
    });
    const begin = recorder.log.indexOf("db.$transaction:begin");
    expect(recorder.log[begin + 1]).toBe(
      'tx.$queryRaw SELECT "status" FROM "Round" WHERE "id" = ? FOR NO KEY UPDATE ["round-1"]',
    );
    expect(recorder.log.some((l) => l.startsWith("tx.boardPairing.update"))).toBe(false);
  });

  test("lineup edit: a round completed while the edit waited answers the guard's 400", async () => {
    recorder.on("tx.$queryRaw", () => [{ status: "COMPLETED" }]);
    const res = await patch({
      boardPlayerUpdates: [
        { boardPairingId: "bp1", whitePlayerId: "h3", blackPlayerId: "a3" },
        { boardPairingId: "bp3", whitePlayerId: "h1", blackPlayerId: "a1" },
      ],
    });
    expect(res).toEqual({ status: 400, body: { error: "roundAlreadyCompleted" } });
    expect(recorder.log.some((l) => l.startsWith("tx.boardPairing.update"))).toBe(false);
  });
});

describe("team results — the boards read under the round lock (G2c)", () => {
  // Same as the individual path: validation, classification, the backup
  // decision and the audit's `from` values use the boards as they are under
  // the lock, not as read before the transaction.
  const board = (id: string) => store.teamPairings.flatMap((tp) => tp.boards).find((b) => b.id === id)!;
  const lockedWhile = (mutate: () => void) =>
    recorder.on("tx.$queryRaw", () => {
      mutate();
      return [{ status: store.round.status }];
    });

  test.each(TEAM_TYPES)(
    "%s: a result entered on the same board meanwhile → 409 resultAlreadyEntered, nothing written",
    async (type) => {
      setup(type);
      lockedWhile(() => {
        board("bp1").result = "WHITE_WIN";
      });

      const res = await patch(results({ bp1: "BLACK_WIN" }));

      expect(res).toEqual({ status: 409, body: { error: "resultAlreadyEntered" } });
      expect(board("bp1").result).toBe("WHITE_WIN");
      expect(recorder.log.some((l) => l.startsWith("tx.boardPairing.update"))).toBe(false);
      expect(recorder.log.some((l) => l.startsWith("tx.round.update"))).toBe(false);
      expect(createAutoBackup).not.toHaveBeenCalled();
      expect(logAudit).not.toHaveBeenCalled();
    },
  );

  test("an override whose board changed again meanwhile is audited from the locked value", async () => {
    setup("SWISS_TEAM", makeStore({ status: "IN_PROGRESS", results: { bp1: "WHITE_WIN" } }));
    lockedWhile(() => {
      board("bp1").result = "DRAW";
    });

    const res = await patch(results({ bp1: "BLACK_WIN" }));

    expect(res.status).toBe(200);
    expect(createAutoBackup).toHaveBeenCalledTimes(1);
    const [audit] = auditArgs() as unknown as [{ type: string; meta: { changes: unknown[] } }];
    expect(audit.type).toBe("RESULT_OVERRIDDEN");
    expect(audit.meta.changes).toEqual([{ boardPairingId: "bp1", from: "DRAW", to: "BLACK_WIN" }]);
  });
});

describe("team results and lineup edits — round deleted while the PATCH waited (G5)", () => {
  test("team results: the lock finds no round → 404 roundNotFound, nothing written", async () => {
    recorder.on("tx.$queryRaw", () => []);

    const res = await patch(results({ bp1: "WHITE_WIN" }));

    expect(res).toEqual({ status: 404, body: { error: "roundNotFound" } });
    expect(recorder.log.some((l) => /^tx\.(boardPairing|teamPairing|round)\.update/.test(l))).toBe(false);
    expect(logAudit).not.toHaveBeenCalled();
  });

  test("lineup edit: the lock finds no round → 404 roundNotFound, nothing written", async () => {
    recorder.on("tx.$queryRaw", () => []);

    const res = await patch({
      boardPlayerUpdates: [
        { boardPairingId: "bp1", whitePlayerId: "h3", blackPlayerId: "a3" },
        { boardPairingId: "bp3", whitePlayerId: "h1", blackPlayerId: "a1" },
      ],
    });

    expect(res).toEqual({ status: 404, body: { error: "roundNotFound" } });
    expect(recorder.log.some((l) => l.startsWith("tx.boardPairing.update"))).toBe(false);
  });
});

describe("push: the next round of a schedule is announced when this one completes", () => {
  test.each(TEAM_TYPES)("%s: the board result that completes the round fires it once, after the commit", async (type) => {
    setup(type, makeStore({ status: "IN_PROGRESS", results: { bp1: "WHITE_WIN", bp2: "DRAW", bp3: "BLACK_WIN", cp1: "DRAW", cp2: "DRAW", cp3: "DRAW", cp4: "DRAW" } }));
    vi.mocked(fireNextRoundPaired).mockImplementation((...a) => recorder.record("fireNextRoundPaired", a));
    const res = await patch(results({ bp4: "WHITE_WIN" }));
    expect(res.status).toBe(200);
    expect(fireNextRoundPaired).toHaveBeenCalledTimes(1);
    expect(fireNextRoundPaired).toHaveBeenCalledWith("t1", 1);
    const commit = recorder.log.indexOf("db.$transaction:commit");
    expect(commit).toBeGreaterThan(-1);
    expect(recorder.log.indexOf('fireNextRoundPaired ["t1",1]')).toBeGreaterThan(commit);
  });

  test.each(TEAM_TYPES)("%s: a board result that leaves a board open does not fire it", async (type) => {
    setup(type);
    const res = await patch(results({ bp1: "WHITE_WIN" }));
    expect(res.status).toBe(200);
    expect(fireNextRoundPaired).not.toHaveBeenCalled();
  });

  test.each(TEAM_TYPES)("%s: a lineup edit does not fire it", async (type) => {
    setup(type);
    await patch({ boardPlayerUpdates: [{ boardPairingId: "bp1", whitePlayerId: "h3", blackPlayerId: "a3" }, { boardPairingId: "bp3", whitePlayerId: "h1", blackPlayerId: "a1" }] });
    expect(fireNextRoundPaired).not.toHaveBeenCalled();
  });
});
