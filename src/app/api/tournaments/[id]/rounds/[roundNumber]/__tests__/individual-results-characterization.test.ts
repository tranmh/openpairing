/**
 * Characterization of the INDIVIDUAL result branch of
 * PATCH /api/tournaments/[id]/rounds/[roundNumber]
 * (docs/plans/maintainability-refactoring.md, Issue 4, step D0), before its
 * validation, classification, status rule and writes move to src/lib/results/.
 *
 * Complements — does not repeat — result-entry-edges.test.ts (single-entry
 * scope errors, schema allow-list, PAIRED → IN_PROGRESS, all → COMPLETED,
 * entry / override / same-value basics) and ko-round-completion.test.ts
 * (5-game KO: decided 3-0, ongoing 1-1, 1-0 after one game, Swiss fallback).
 *
 * Type coverage: the branch runs for SWISS, ROUND_ROBIN, WAM (one rule: every
 * game has a result) and KNOCKOUT (slot-based rule, `summarizeKoRoundStatus`).
 * SWISS_TEAM, RR_TEAM and KNOCKOUT_TEAM never reach it — they take the team
 * branch (team-results-characterization.test.ts pins that a `results` body
 * answers 400 validationFailed there).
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
vi.mock("@/lib/notify/notify-admin", () => ({ notifyAdmin: vi.fn(async () => undefined) }));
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
import { syncTournamentStatus } from "@/lib/tournament-status";
import { fireNextRoundPaired } from "@/lib/push/next-round";
import { recorder } from "@/app/api/tournaments/[id]/__tests__/helpers/tx-recorder";

interface PairingRow {
  id: string;
  roundId: string;
  boardNumber: number;
  whitePlayerId: string;
  blackPlayerId: string | null;
  result: string;
  koBracketSlot: number | null;
  koMatchNumber: number | null;
}

function pairing(
  id: string,
  boardNumber: number,
  white: string,
  black: string | null,
  result = "NOT_PLAYED",
  ko: { slot?: number | null; game?: number | null } = {},
): PairingRow {
  return {
    id,
    roundId: "round-1",
    boardNumber,
    whitePlayerId: white,
    blackPlayerId: black,
    result,
    koBracketSlot: ko.slot ?? null,
    koMatchNumber: ko.game ?? null,
  };
}

interface RoundState {
  id: string;
  roundNumber: number;
  status: string;
  koTiebreakStage: string | null;
  pairings: PairingRow[];
}

let round: RoundState;

/** Wire an in-memory round: the route's writes land in `round`. */
function setup(
  type: string | null,
  opts: {
    status?: string;
    pairings: PairingRow[];
    koGamesPerMatch?: number | null;
    koTiebreakStage?: string | null;
  },
) {
  round = {
    id: "round-1",
    roundNumber: 1,
    status: opts.status ?? "PAIRED",
    koTiebreakStage: opts.koTiebreakStage ?? null,
    pairings: opts.pairings.map((p) => ({ ...p })),
  };
  recorder.reset();
  // The round row lock (lockRound) answers the round's current status.
  recorder.on("tx.$queryRaw", () => [{ status: round.status }]);
  recorder.on("db.round.findUnique", () => ({
    ...round,
    pairings: round.pairings.map((p) => ({ ...p })),
  }));
  recorder.on("db.tournament.findUnique", () =>
    type === null ? null : { type, koGamesPerMatch: opts.koGamesPerMatch ?? null },
  );
  recorder.on("tx.pairing.update", (args) => {
    const { where, data } = args as { where: { id: string }; data: { result: string } };
    round.pairings.find((p) => p.id === where.id)!.result = data.result;
  });
  recorder.on("tx.pairing.findMany", () => round.pairings.map((p) => ({ ...p })));
  recorder.on("tx.round.update", (args) => {
    round.status = (args as { data: { status: string } }).data.status;
  });
}

/** Two games + one bye — the default Swiss-like round. */
function swissRound(results: Record<string, string> = {}) {
  return [
    pairing("pr1", 1, "p1", "p2", results.pr1),
    pairing("pr2", 2, "p3", "p4", results.pr2),
    pairing("bye1", 3, "p5", null, "BYE"),
  ];
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireTournamentAccess).mockResolvedValue({
    permission: "OWNER",
    session: { user: { id: "u1" } },
  } as never);
  setup("SWISS", { pairings: swissRound() });
});

type Res = { body: unknown; status: number };

async function patch(body: unknown): Promise<Res> {
  const { PATCH } = await import("../route");
  return (await PATCH({ json: () => Promise.resolve(body) } as Request, {
    params: Promise.resolve({ id: "t1", roundNumber: "1" }),
  })) as unknown as Res;
}

function results(...entries: [string, string][]) {
  return { results: entries.map(([pairingId, result]) => ({ pairingId, result })) };
}

function auditArgs() {
  expect(logAudit).toHaveBeenCalledTimes(1);
  return vi.mocked(logAudit).mock.calls[0];
}

const roundUpdates = () => recorder.log.filter((l) => l.startsWith("tx.round.update"));

describe("individual results — validation (400 before any read of later state or write)", () => {
  test("pairingNotInRound carries the offending id", async () => {
    const res = await patch(results(["foreign", "WHITE_WIN"]));
    expect(res).toEqual({ status: 400, body: { error: 'pairingNotInRound {"pairingId":"foreign"}' } });
    // The tournament type is read before the body is validated.
    expect(recorder.log).toMatchInlineSnapshot(`
      [
        "db.round.findUnique {"include":["pairings"],"where":{"tournamentId_roundNumber":{"roundNumber":1,"tournamentId":"t1"}}}",
        "db.tournament.findUnique {"select":["encounterDrawsAllowed","encounterGames","encounterInSchedule","encounterMode","encounterPointsDraw","encounterPointsLoss","encounterPointsWin","encounterScoring","encounterSections","koGamesPerMatch","koPlayAllGames","koRoundGames","koRoundSections","koTotalRounds","leagueLineups","matchSections","type"],"where":{"id":"t1"}}",
        "db.round.findUnique {"select":["id"],"where":{"id":"round-1"}}",
      ]
    `);
  });

  test("the first offending entry in body order wins", async () => {
    let res = await patch(results(["bye1", "WHITE_WIN"], ["foreign", "DRAW"]));
    expect(res.body).toEqual({ error: "cannotUpdateByeResult" });
    res = await patch(results(["foreign", "DRAW"], ["bye1", "WHITE_WIN"]));
    expect(res.body).toEqual({ error: 'pairingNotInRound {"pairingId":"foreign"}' });
  });

  test("validation runs before the override backup", async () => {
    setup("SWISS", { status: "IN_PROGRESS", pairings: swissRound({ pr1: "WHITE_WIN" }) });
    const res = await patch(results(["pr1", "BLACK_WIN"], ["foreign", "DRAW"]));
    expect(res.status).toBe(400);
    expect(createAutoBackup).not.toHaveBeenCalled();
    expect(round.pairings[0].result).toBe("WHITE_WIN");
  });

  test("a pairing whose blackPlayerId is null is a bye whatever its result says", async () => {
    setup("SWISS", { pairings: [...swissRound(), pairing("odd", 4, "p6", null, "NOT_PLAYED")] });
    const res = await patch(results(["odd", "WHITE_WIN"]));
    expect(res.body).toEqual({ error: "cannotUpdateByeResult" });
  });
});

describe("individual results — entry vs override classification", () => {
  test("mixed batch: overrideCount counts only changes away from a decided result", async () => {
    setup("SWISS", {
      status: "IN_PROGRESS",
      pairings: [
        pairing("pr1", 1, "p1", "p2", "WHITE_WIN"),
        pairing("pr2", 2, "p3", "p4", "DRAW"),
        pairing("pr3", 3, "p5", "p6", "BLACK_WIN"),
        pairing("pr4", 4, "p7", "p8"),
        pairing("pr5", 5, "p9", "p10"),
      ],
    });
    const res = await patch(
      results(
        ["pr1", "BLACK_WIN"], // decided → different: override
        ["pr2", "DRAW"], // decided → same: not an override
        ["pr3", "NOT_PLAYED"], // decided → cleared: override
        ["pr4", "WHITE_WIN_FORFEIT"], // NOT_PLAYED → decided: entry
        ["pr5", "NOT_PLAYED"], // NOT_PLAYED → NOT_PLAYED: not an override
      ),
    );
    expect(res.status).toBe(200);
    expect(createAutoBackup).toHaveBeenCalledTimes(1);
    expect(createAutoBackup).toHaveBeenCalledWith("t1", "RESULT_OVERRIDDEN", 1);

    const [args, tx] = auditArgs();
    expect(recorder.isTx(tx)).toBe(true);
    expect(args).toEqual({
      tournamentId: "t1",
      actor: { kind: "USER", id: "u1" },
      type: "RESULT_OVERRIDDEN",
      entity: { type: "round", id: "1" },
      meta: {
        roundNumber: 1,
        count: 5,
        overrideCount: 2,
        changes: [
          { pairingId: "pr1", from: "WHITE_WIN", to: "BLACK_WIN" },
          { pairingId: "pr2", from: "DRAW", to: "DRAW" },
          { pairingId: "pr3", from: "BLACK_WIN", to: "NOT_PLAYED" },
          { pairingId: "pr4", from: "NOT_PLAYED", to: "WHITE_WIN_FORFEIT" },
          { pairingId: "pr5", from: "NOT_PLAYED", to: "NOT_PLAYED" },
        ],
      },
    });
    // Backup BEFORE the transaction; status unchanged (IN_PROGRESS, games open).
    expect(recorder.log).toMatchInlineSnapshot(`
      [
        "db.round.findUnique {"include":["pairings"],"where":{"tournamentId_roundNumber":{"roundNumber":1,"tournamentId":"t1"}}}",
        "db.tournament.findUnique {"select":["encounterDrawsAllowed","encounterGames","encounterInSchedule","encounterMode","encounterPointsDraw","encounterPointsLoss","encounterPointsWin","encounterScoring","encounterSections","koGamesPerMatch","koPlayAllGames","koRoundGames","koRoundSections","koTotalRounds","leagueLineups","matchSections","type"],"where":{"id":"t1"}}",
        "createAutoBackup ["t1","RESULT_OVERRIDDEN",1]",
        "db.$transaction:begin",
        "tx.$queryRaw SELECT "status" FROM "Round" WHERE "id" = ? FOR NO KEY UPDATE ["round-1"]",
        "tx.pairing.findMany {"where":{"id":{"in":["pr1","pr2","pr3","pr4","pr5"]},"roundId":"round-1"}}",
        "tx.pairing.update {"data":{"result":"BLACK_WIN"},"where":{"id":"pr1"}}",
        "tx.pairing.update {"data":{"result":"DRAW"},"where":{"id":"pr2"}}",
        "tx.pairing.update {"data":{"result":"NOT_PLAYED"},"where":{"id":"pr3"}}",
        "tx.pairing.update {"data":{"result":"WHITE_WIN_FORFEIT"},"where":{"id":"pr4"}}",
        "tx.pairing.update {"data":{"result":"NOT_PLAYED"},"where":{"id":"pr5"}}",
        "tx.pairing.findMany {"where":{"roundId":"round-1"}}",
        "logAudit RESULT_OVERRIDDEN (tx)",
        "db.$transaction:commit",
        "syncTournamentStatus ["t1"]",
        "db.tournament.findUnique {"where":{"id":"t1"}}",
        "db.round.findUnique {"where":{"tournamentId_roundNumber":{"roundNumber":1,"tournamentId":"t1"}}}",
        "db.tournament.findUnique {"select":["type"],"where":{"id":"t1"}}",
        "db.round.findUnique {"include":["pairings","teamPairings"],"where":{"tournamentId_roundNumber":{"roundNumber":1,"tournamentId":"t1"}}}",
      ]
    `);
  });

  test("first entry: RESULT_ENTERED, exact meta, no backup; statement order", async () => {
    await patch(results(["pr1", "DRAW"]));
    expect(createAutoBackup).not.toHaveBeenCalled();
    expect(auditArgs()[0]).toEqual({
      tournamentId: "t1",
      actor: { kind: "USER", id: "u1" },
      type: "RESULT_ENTERED",
      entity: { type: "round", id: "1" },
      meta: {
        roundNumber: 1,
        count: 1,
        overrideCount: 0,
        changes: [{ pairingId: "pr1", from: "NOT_PLAYED", to: "DRAW" }],
      },
    });
    expect(recorder.log).toMatchInlineSnapshot(`
      [
        "db.round.findUnique {"include":["pairings"],"where":{"tournamentId_roundNumber":{"roundNumber":1,"tournamentId":"t1"}}}",
        "db.tournament.findUnique {"select":["encounterDrawsAllowed","encounterGames","encounterInSchedule","encounterMode","encounterPointsDraw","encounterPointsLoss","encounterPointsWin","encounterScoring","encounterSections","koGamesPerMatch","koPlayAllGames","koRoundGames","koRoundSections","koTotalRounds","leagueLineups","matchSections","type"],"where":{"id":"t1"}}",
        "db.$transaction:begin",
        "tx.$queryRaw SELECT "status" FROM "Round" WHERE "id" = ? FOR NO KEY UPDATE ["round-1"]",
        "tx.pairing.findMany {"where":{"id":{"in":["pr1"]},"roundId":"round-1"}}",
        "tx.pairing.update {"data":{"result":"DRAW"},"where":{"id":"pr1"}}",
        "tx.pairing.findMany {"where":{"roundId":"round-1"}}",
        "tx.round.update {"data":{"status":"IN_PROGRESS"},"where":{"id":"round-1"}}",
        "logAudit RESULT_ENTERED (tx)",
        "db.$transaction:commit",
        "syncTournamentStatus ["t1"]",
        "db.tournament.findUnique {"where":{"id":"t1"}}",
        "db.round.findUnique {"where":{"tournamentId_roundNumber":{"roundNumber":1,"tournamentId":"t1"}}}",
        "db.tournament.findUnique {"select":["type"],"where":{"id":"t1"}}",
        "db.round.findUnique {"include":["pairings","teamPairings"],"where":{"tournamentId_roundNumber":{"roundNumber":1,"tournamentId":"t1"}}}",
      ]
    `);
  });

  test("MARKED PIN: the same pairing twice in one body is written twice (last wins) and counted per entry", async () => {
    setup("SWISS", { status: "IN_PROGRESS", pairings: swissRound({ pr1: "WHITE_WIN" }) });
    await patch(results(["pr1", "BLACK_WIN"], ["pr1", "DRAW"]));
    expect(round.pairings[0].result).toBe("DRAW");
    expect(auditArgs()[0]).toMatchObject({
      type: "RESULT_OVERRIDDEN",
      meta: {
        count: 2,
        overrideCount: 2,
        changes: [
          { pairingId: "pr1", from: "WHITE_WIN", to: "BLACK_WIN" },
          { pairingId: "pr1", from: "WHITE_WIN", to: "DRAW" },
        ],
      },
    });
    expect(createAutoBackup).toHaveBeenCalledTimes(1);
  });

  test("a failure inside the transaction rolls back, answers 500 and skips the status sync", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    // The read of all the round's games after the write fails (the read of
    // the affected games under the lock, which carries `id`, succeeds).
    recorder.on("tx.pairing.findMany", (args) => {
      if ((args as { where: { id?: unknown } }).where.id) return round.pairings.map((p) => ({ ...p }));
      throw new Error("serialization failure");
    });
    const res = await patch(results(["pr1", "DRAW"]));
    expect(res).toEqual({ status: 500, body: { error: "internalServerError" } });
    expect(syncTournamentStatus).not.toHaveBeenCalled();
    expect(recorder.log).toMatchInlineSnapshot(`
      [
        "db.round.findUnique {"include":["pairings"],"where":{"tournamentId_roundNumber":{"roundNumber":1,"tournamentId":"t1"}}}",
        "db.tournament.findUnique {"select":["encounterDrawsAllowed","encounterGames","encounterInSchedule","encounterMode","encounterPointsDraw","encounterPointsLoss","encounterPointsWin","encounterScoring","encounterSections","koGamesPerMatch","koPlayAllGames","koRoundGames","koRoundSections","koTotalRounds","leagueLineups","matchSections","type"],"where":{"id":"t1"}}",
        "db.$transaction:begin",
        "tx.$queryRaw SELECT "status" FROM "Round" WHERE "id" = ? FOR NO KEY UPDATE ["round-1"]",
        "tx.pairing.findMany {"where":{"id":{"in":["pr1"]},"roundId":"round-1"}}",
        "tx.pairing.update {"data":{"result":"DRAW"},"where":{"id":"pr1"}}",
        "tx.pairing.findMany {"where":{"roundId":"round-1"}}",
        "db.$transaction:rollback",
      ]
    `);
  });
});

describe.each(["SWISS", "ROUND_ROBIN", "WAM"] as const)(
  "individual results — round status for %s (every game must carry a result)",
  (type) => {
    test("PAIRED + partial → IN_PROGRESS", async () => {
      setup(type, { pairings: swissRound() });
      await patch(results(["pr1", "WHITE_WIN"]));
      expect(round.status).toBe("IN_PROGRESS");
      expect(syncTournamentStatus).toHaveBeenCalledWith("t1");
    });

    test("all games in → COMPLETED; the bye never blocks; DOUBLE_FORFEIT counts as a result", async () => {
      setup(type, { pairings: swissRound({ pr1: "DRAW" }), status: "IN_PROGRESS" });
      await patch(results(["pr2", "DOUBLE_FORFEIT"]));
      expect(round.status).toBe("COMPLETED");
    });

    test("IN_PROGRESS + still partial → no round.update", async () => {
      setup(type, { pairings: swissRound({ pr1: "DRAW" }), status: "IN_PROGRESS" });
      await patch(results(["pr1", "WHITE_WIN"]));
      expect(roundUpdates()).toEqual([]);
    });

    test("MARKED PIN: clearing every result of an IN_PROGRESS round keeps it IN_PROGRESS", async () => {
      setup(type, { pairings: swissRound({ pr1: "DRAW" }), status: "IN_PROGRESS" });
      await patch(results(["pr1", "NOT_PLAYED"]));
      expect(roundUpdates()).toEqual([]);
      expect(round.status).toBe("IN_PROGRESS");
    });

    // Decision D7-8: a bye is decided from the pairing on; it does not start the round.
    test("a PAIRED round with a bye stays PAIRED when only NOT_PLAYED is sent", async () => {
      setup(type, { pairings: swissRound() });
      await patch(results(["pr1", "NOT_PLAYED"]));
      expect(roundUpdates()).toEqual([]);
      expect(round.status).toBe("PAIRED");
    });

    test("a PAIRED round without a bye: sending only NOT_PLAYED changes no status", async () => {
      setup(type, { pairings: swissRound().slice(0, 2) });
      await patch(results(["pr1", "NOT_PLAYED"]));
      expect(roundUpdates()).toEqual([]);
      expect(round.status).toBe("PAIRED");
    });

    test("statement order equals the SWISS one", async () => {
      setup(type, { pairings: swissRound() });
      await patch(results(["pr1", "WHITE_WIN"], ["pr2", "BLACK_WIN"]));
      const mine = [...recorder.log];
      setup("SWISS", { pairings: swissRound() });
      await patch(results(["pr1", "WHITE_WIN"], ["pr2", "BLACK_WIN"]));
      expect(mine).toEqual(recorder.log);
    });
  },
);

test("MARKED PIN: a missing tournament row falls back to the non-knockout rule", async () => {
  setup(null, { pairings: swissRound({ pr1: "DRAW" }), status: "IN_PROGRESS" });
  const res = await patch(results(["pr2", "DRAW"]));
  expect(res.status).toBe(200);
  expect(round.status).toBe("COMPLETED");
});

describe("individual results — KNOCKOUT round status (slot-based)", () => {
  /** One KO slot of `games` games between pA (white in game 1) and pB. */
  function slot(n: number, games: number, played: string[] = [], players = [`a${n}`, `b${n}`]) {
    return Array.from({ length: games }, (_, g) =>
      pairing(`s${n}g${g + 1}`, n, players[0], players[1], played[g] ?? "NOT_PLAYED", {
        slot: n,
        game: g + 1,
      }),
    );
  }

  test("koGamesPerMatch null counts as 1: a single decided game completes its slot", async () => {
    setup("KNOCKOUT", { koGamesPerMatch: null, pairings: [...slot(1, 1), ...slot(2, 1, ["WHITE_WIN"])] });
    await patch(results(["s1g1", "BLACK_WIN"]));
    expect(round.status).toBe("COMPLETED");
  });

  test("a drawn single-game slot is 'tied', not 'ongoing' → COMPLETED (the tiebreak round follows)", async () => {
    setup("KNOCKOUT", { koGamesPerMatch: 1, pairings: [...slot(1, 1), ...slot(2, 1, ["WHITE_WIN"])] });
    await patch(results(["s1g1", "DRAW"]));
    expect(round.status).toBe("COMPLETED");
  });

  test("2 games per match: 1-0 after game 1 is still ongoing (lead must EXCEED games left) → IN_PROGRESS", async () => {
    setup("KNOCKOUT", { koGamesPerMatch: 2, pairings: [...slot(1, 2), ...slot(2, 2, ["WHITE_WIN", "WHITE_WIN"])] });
    await patch(results(["s1g1", "WHITE_WIN"]));
    expect(round.status).toBe("IN_PROGRESS");
  });

  test("2 games per match: 1-1 with both games played is tied → COMPLETED", async () => {
    setup("KNOCKOUT", {
      koGamesPerMatch: 2,
      status: "IN_PROGRESS",
      pairings: [...slot(1, 2, ["WHITE_WIN"]), ...slot(2, 2, ["WHITE_WIN", "WHITE_WIN"])],
    });
    // Colours stay fixed in this fixture: b1 (black) winning game 2 evens it.
    await patch(results(["s1g2", "BLACK_WIN"]));
    expect(round.status).toBe("COMPLETED");
  });

  test.each([
    ["RAPID", ["WHITE_WIN"], "IN_PROGRESS"],
    ["RAPID", ["WHITE_WIN", "BLACK_WIN"], "COMPLETED"],
    ["BLITZ", ["DRAW", "DRAW"], "COMPLETED"],
    ["ARMAGEDDON", ["DRAW"], "COMPLETED"],
  ] as const)(
    "tiebreak stage %s ignores koGamesPerMatch=5: games %j → %s",
    async (stage, played, expected) => {
      const games = stage === "ARMAGEDDON" ? 1 : 2;
      setup("KNOCKOUT", {
        koGamesPerMatch: 5,
        koTiebreakStage: stage,
        pairings: [...slot(1, games), ...slot(2, games, Array(games).fill("WHITE_WIN"))],
      });
      await patch(results(...played.map((r, g) => [`s1g${g + 1}`, r] as [string, string])));
      expect(round.status).toBe(expected);
    },
  );

  // Decision D7-8: the bye row does not start the round.
  test("a KO bye slot counts as decided; its BYE row alone leaves a PAIRED round PAIRED on a NOT_PLAYED-only body", async () => {
    setup("KNOCKOUT", {
      koGamesPerMatch: 1,
      pairings: [...slot(1, 1), pairing("bye", 2, "a2", null, "BYE", { slot: 2, game: 1 })],
    });
    await patch(results(["s1g1", "NOT_PLAYED"]));
    expect(round.status).toBe("PAIRED");
    await patch(results(["s1g1", "WHITE_WIN"]));
    expect(round.status).toBe("COMPLETED");
  });

  test("a KO round with no result at all stays PAIRED", async () => {
    setup("KNOCKOUT", { koGamesPerMatch: 1, pairings: [...slot(1, 1), ...slot(2, 1)] });
    await patch(results(["s1g1", "NOT_PLAYED"]));
    expect(roundUpdates()).toEqual([]);
  });

  test("legacy rows without koBracketSlot are grouped by boardNumber", async () => {
    setup("KNOCKOUT", {
      koGamesPerMatch: 2,
      pairings: [
        pairing("x1", 1, "a1", "b1", "WHITE_WIN"),
        pairing("x2", 1, "b1", "a1"),
        pairing("y1", 2, "a2", "b2", "WHITE_WIN"),
        pairing("y2", 2, "b2", "a2", "BLACK_WIN"),
      ],
    });
    // Slot 1 (board 1): a1 wins game 1 and, as black, game 2 → 2-0 decided.
    await patch(results(["x2", "BLACK_WIN"]));
    expect(round.status).toBe("COMPLETED");
  });

  test("statement order of a KO entry (after it: the reads for the tiebreak games of a level match)", async () => {
    setup("KNOCKOUT", { koGamesPerMatch: 1, pairings: [...slot(1, 1), ...slot(2, 1)] });
    await patch(results(["s1g1", "WHITE_WIN"]));
    expect(recorder.log).toMatchInlineSnapshot(`
      [
        "db.round.findUnique {"include":["pairings"],"where":{"tournamentId_roundNumber":{"roundNumber":1,"tournamentId":"t1"}}}",
        "db.tournament.findUnique {"select":["encounterDrawsAllowed","encounterGames","encounterInSchedule","encounterMode","encounterPointsDraw","encounterPointsLoss","encounterPointsWin","encounterScoring","encounterSections","koGamesPerMatch","koPlayAllGames","koRoundGames","koRoundSections","koTotalRounds","leagueLineups","matchSections","type"],"where":{"id":"t1"}}",
        "db.$transaction:begin",
        "tx.$queryRaw SELECT "status" FROM "Round" WHERE "id" = ? FOR NO KEY UPDATE ["round-1"]",
        "tx.pairing.findMany {"where":{"id":{"in":["s1g1"]},"roundId":"round-1"}}",
        "tx.pairing.update {"data":{"result":"WHITE_WIN"},"where":{"id":"s1g1"}}",
        "tx.pairing.findMany {"where":{"roundId":"round-1"}}",
        "tx.round.update {"data":{"status":"IN_PROGRESS"},"where":{"id":"round-1"}}",
        "logAudit RESULT_ENTERED (tx)",
        "db.$transaction:commit",
        "syncTournamentStatus ["t1"]",
        "db.tournament.findUnique {"where":{"id":"t1"}}",
        "db.round.findUnique {"where":{"tournamentId_roundNumber":{"roundNumber":1,"tournamentId":"t1"}}}",
        "db.round.findMany {"orderBy":{"roundNumber":"asc"},"select":["id","koBracketType","koManualResolutions","koParentRoundNumber","koRoundIndex","koTiebreakStage","pairings","roundNumber","status"],"where":{"status":{"not":"PENDING"},"tournamentId":"t1"}}",
        "db.player.findMany {"select":["active","id"],"where":{"tournamentId":"t1"}}",
        "db.tournament.findUnique {"where":{"id":"t1"}}",
        "db.round.findUnique {"where":{"tournamentId_roundNumber":{"roundNumber":1,"tournamentId":"t1"}}}",
        "db.round.findMany {"orderBy":{"roundNumber":"asc"},"select":["id","koBracketType","koManualResolutions","koParentRoundNumber","koRoundIndex","koTiebreakStage","pairings","roundNumber","status"],"where":{"status":{"not":"PENDING"},"tournamentId":"t1"}}",
        "db.player.findMany {"select":["active","id"],"where":{"tournamentId":"t1"}}",
        "db.tournament.findUnique {"where":{"id":"t1"}}",
        "db.round.findUnique {"where":{"tournamentId_roundNumber":{"roundNumber":1,"tournamentId":"t1"}}}",
        "db.round.findMany {"orderBy":{"roundNumber":"asc"},"select":["id","koBracketType","koManualResolutions","koParentRoundNumber","koRoundIndex","koTiebreakStage","pairings","roundNumber","status"],"where":{"status":{"not":"PENDING"},"tournamentId":"t1"}}",
        "db.player.findMany {"select":["active","id"],"where":{"tournamentId":"t1"}}",
        "db.tournament.findUnique {"select":["type"],"where":{"id":"t1"}}",
        "db.round.findUnique {"include":["pairings","teamPairings"],"where":{"tournamentId_roundNumber":{"roundNumber":1,"tournamentId":"t1"}}}",
      ]
    `);
  });
});

describe("individual results — concurrent writers on one round", () => {
  // Two PATCHes for different games of the same round used to read "all
  // games" each without the other's uncommitted write (READ COMMITTED) and
  // both leave the round IN_PROGRESS. The transaction now opens with the
  // round row lock, so the second writer re-reads after the first commits.
  // Real-DB proof: result-entry-race.integration.test.ts.
  test.each(["SWISS", "ROUND_ROBIN", "WAM", "KNOCKOUT"])(
    "%s: the round row is locked first in the transaction, before any write",
    async (type) => {
      setup(type, {
        pairings:
          type === "KNOCKOUT"
            ? [
                pairing("pr1", 1, "p1", "p2", "NOT_PLAYED", { slot: 1, game: 1 }),
                pairing("pr2", 2, "p3", "p4", "NOT_PLAYED", { slot: 2, game: 1 }),
              ]
            : swissRound(),
        koGamesPerMatch: type === "KNOCKOUT" ? 1 : null,
      });
      const res = await patch(results(["pr1", "WHITE_WIN"]));
      expect(res.status).toBe(200);
      const begin = recorder.log.indexOf("db.$transaction:begin");
      expect(begin).toBeGreaterThanOrEqual(0);
      expect(recorder.log[begin + 1]).toBe(
        'tx.$queryRaw SELECT "status" FROM "Round" WHERE "id" = ? FOR NO KEY UPDATE ["round-1"]',
      );
    },
  );
});

describe("individual results — the round status read under the round lock", () => {
  // The COMPLETED guard and the status rule used the round read before the
  // transaction. A concurrent writer can complete the round while this one
  // waits for the lock (g1 = WHITE_WIN, g2 open; A enters g2, B clears g1:
  // both read IN_PROGRESS, A commits COMPLETED, B then wrote NOT_PLAYED into a
  // COMPLETED round and the rule, seeing the stale IN_PROGRESS, left it
  // COMPLETED with an open game — and B's override skipped the reopen gate).
  // The lock returns the committed status; guard and rule decide on it.
  test("a round completed while the PATCH waited answers the guard's 400 and writes nothing", async () => {
    setup("SWISS", { status: "IN_PROGRESS", pairings: swissRound({ pr1: "WHITE_WIN" }) });
    recorder.on("tx.$queryRaw", () => [{ status: "COMPLETED" }]);

    const res = await patch(results(["pr1", "NOT_PLAYED"]));

    expect(res).toEqual({ status: 400, body: { error: "roundAlreadyCompleted" } });
    expect(recorder.log.some((l) => l.startsWith("tx.pairing.update"))).toBe(false);
    expect(roundUpdates()).toEqual([]);
    expect(logAudit).not.toHaveBeenCalled();
    expect(syncTournamentStatus).not.toHaveBeenCalled();
  });

  test.each(["SWISS", "KNOCKOUT"])(
    "%s: the status rule reads the locked status (IN_PROGRESS under the lock, PAIRED before it → no promotion write)",
    async (type) => {
      setup(type, {
        status: "PAIRED",
        koGamesPerMatch: type === "KNOCKOUT" ? 1 : null,
        pairings:
          type === "KNOCKOUT"
            ? [
                pairing("pr1", 1, "p1", "p2", "NOT_PLAYED", { slot: 1, game: 1 }),
                pairing("pr2", 2, "p3", "p4", "NOT_PLAYED", { slot: 2, game: 1 }),
              ]
            : swissRound(),
      });
      recorder.on("tx.$queryRaw", () => [{ status: "IN_PROGRESS" }]);

      const res = await patch(results(["pr1", "WHITE_WIN"]));

      expect(res.status).toBe(200);
      // PAIRED → IN_PROGRESS is the only status-dependent branch of the rule.
      expect(roundUpdates()).toEqual([]);
    },
  );
});

describe("individual results — the games read under the round lock (G2c)", () => {
  // Validation, the override classification, the auto-backup decision and
  // the audit's `from` values came from the read before the transaction. Two
  // overlapping entries on one game both read NOT_PLAYED: both were audited
  // RESULT_ENTERED from NOT_PLAYED although the second overwrote the first's
  // result — an override with no backup and no RESULT_OVERRIDDEN. Under the
  // lock the route re-reads the affected games and decides on those. The
  // `tx.$queryRaw` hook commits the other writer's change "while waiting".
  const lockedWhile = (mutate: () => void) =>
    recorder.on("tx.$queryRaw", () => {
      mutate();
      return [{ status: round.status }];
    });
  const game = (id: string) => round.pairings.find((p) => p.id === id)!;

  test("a result entered on the same game meanwhile (override seen only under the lock) → 409 resultAlreadyEntered, nothing written", async () => {
    lockedWhile(() => {
      game("pr1").result = "WHITE_WIN";
    });

    const res = await patch(results(["pr1", "BLACK_WIN"]));

    expect(res).toEqual({ status: 409, body: { error: "resultAlreadyEntered" } });
    expect(game("pr1").result).toBe("WHITE_WIN");
    expect(recorder.log.some((l) => l.startsWith("tx.pairing.update"))).toBe(false);
    expect(roundUpdates()).toEqual([]);
    expect(createAutoBackup).not.toHaveBeenCalled();
    expect(logAudit).not.toHaveBeenCalled();
    expect(syncTournamentStatus).not.toHaveBeenCalled();
  });

  test("the same result entered meanwhile is no override: 200, audited from the locked value", async () => {
    lockedWhile(() => {
      game("pr1").result = "WHITE_WIN";
    });

    const res = await patch(results(["pr1", "WHITE_WIN"]));

    expect(res.status).toBe(200);
    const [audit] = auditArgs() as unknown as [{ type: string; meta: { changes: unknown[]; overrideCount: number } }];
    expect(audit.type).toBe("RESULT_ENTERED");
    expect(audit.meta.overrideCount).toBe(0);
    expect(audit.meta.changes).toEqual([{ pairingId: "pr1", from: "WHITE_WIN", to: "WHITE_WIN" }]);
  });

  test("an override (backup taken) whose game changed again meanwhile is audited from the locked value", async () => {
    setup("SWISS", { status: "IN_PROGRESS", pairings: swissRound({ pr1: "WHITE_WIN" }) });
    lockedWhile(() => {
      game("pr1").result = "DRAW";
    });

    const res = await patch(results(["pr1", "BLACK_WIN"]));

    expect(res.status).toBe(200);
    expect(createAutoBackup).toHaveBeenCalledTimes(1);
    const [audit] = auditArgs() as unknown as [{ type: string; meta: { changes: unknown[] } }];
    expect(audit.type).toBe("RESULT_OVERRIDDEN");
    expect(audit.meta.changes).toEqual([{ pairingId: "pr1", from: "DRAW", to: "BLACK_WIN" }]);
  });

  test("a game deleted meanwhile (regenerate) → 400 pairingNotInRound, not a P2025 500", async () => {
    lockedWhile(() => {
      round.pairings = round.pairings.filter((p) => p.id !== "pr2");
    });

    const res = await patch(results(["pr2", "DRAW"]));

    expect(res).toEqual({ status: 400, body: { error: 'pairingNotInRound {"pairingId":"pr2"}' } });
    expect(recorder.log.some((l) => l.startsWith("tx.pairing.update"))).toBe(false);
    expect(logAudit).not.toHaveBeenCalled();
  });
});

describe("individual results — round deleted while the PATCH waited (G5)", () => {
  // lockRound returns null when the round row is gone; the route answered on
  // the status read before the transaction and ran into P2025 (a 500).
  test("the lock finds no round → the pre-check's 404 roundNotFound, nothing written", async () => {
    recorder.on("tx.$queryRaw", () => []);

    const res = await patch(results(["pr1", "WHITE_WIN"]));

    expect(res).toEqual({ status: 404, body: { error: "roundNotFound" } });
    expect(recorder.log.some((l) => l.startsWith("tx.pairing."))).toBe(false);
    expect(logAudit).not.toHaveBeenCalled();
    expect(syncTournamentStatus).not.toHaveBeenCalled();
  });
});

describe("push: the next round of a schedule is announced when this one completes", () => {
  test.each(["SWISS", "ROUND_ROBIN", "WAM", "KNOCKOUT"])("%s: the write that completes the round fires it once, after the commit", async (type) => {
    setup(type, { status: "IN_PROGRESS", pairings: swissRound({ pr1: "WHITE_WIN" }) });
    vi.mocked(fireNextRoundPaired).mockImplementation((...a) => recorder.record("fireNextRoundPaired", a));
    const res = await patch(results(["pr2", "DRAW"]));
    expect(res.status).toBe(200);
    expect(round.status).toBe("COMPLETED");
    expect(fireNextRoundPaired).toHaveBeenCalledTimes(1);
    expect(fireNextRoundPaired).toHaveBeenCalledWith("t1", 1);
    const commit = recorder.log.indexOf("db.$transaction:commit");
    expect(commit).toBeGreaterThan(-1);
    expect(recorder.log.indexOf('fireNextRoundPaired ["t1",1]')).toBeGreaterThan(commit);
  });

  test("a write that leaves a game open does not fire it", async () => {
    const res = await patch(results(["pr1", "WHITE_WIN"]));
    expect(res.status).toBe(200);
    expect(round.status).toBe("IN_PROGRESS");
    expect(fireNextRoundPaired).not.toHaveBeenCalled();
  });
});
