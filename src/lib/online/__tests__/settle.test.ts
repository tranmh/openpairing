import { beforeEach, describe, expect, it, vi } from "vitest";

const world = vi.hoisted(() => ({
  game: null as Record<string, unknown> | null,
  roundStatus: "PAIRED" as string | null,
  pairingResult: "NOT_PLAYED",
  stampCount: 1,
  calls: [] as string[],
}));

vi.mock("@/lib/db", () => {
  const tx = {
    pairing: { findUnique: vi.fn(async () => ({ result: world.pairingResult })) },
    boardPairing: { findUnique: vi.fn(async () => ({ result: world.pairingResult })) },
    onlineGame: {
      updateMany: vi.fn(async () => {
        world.calls.push("tx.onlineGame.updateMany");
        return { count: world.stampCount };
      }),
    },
  };
  return {
    db: {
      onlineGame: {
        findUnique: vi.fn(async () => world.game),
        updateMany: vi.fn(async () => {
          world.calls.push("db.onlineGame.updateMany");
          return { count: 1 };
        }),
      },
      $transaction: vi.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)),
    },
  };
});
vi.mock("@/lib/rounds/lock", () => ({
  lockRound: vi.fn(async () => {
    world.calls.push("lockRound");
    return world.roundStatus;
  }),
}));
vi.mock("@/lib/results/entry", () => ({
  enterIndividualResultsTx: vi.fn(async () => {
    world.calls.push("enterIndividual");
    return { ok: true, overrideCount: 0, changes: [], completed: true };
  }),
  enterTeamResultsTx: vi.fn(async () => {
    world.calls.push("enterTeam");
    return { ok: true, overrideCount: 0, changes: [], completed: false };
  }),
}));
vi.mock("@/lib/results/round-system", () => ({ loadStagePairingSystem: vi.fn(async () => "SWISS") }));
vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn(async () => {
    world.calls.push("logAudit");
  }),
  systemActor: (label: string) => ({ kind: "SYSTEM", label }),
}));
vi.mock("@/lib/tournament-status", () => ({ syncTournamentStatus: vi.fn(async () => "IN_PROGRESS") }));
vi.mock("@/lib/push/next-round", () => ({ fireNextRoundPaired: vi.fn() }));

import { logAudit } from "@/lib/audit";
import { fireNextRoundPaired } from "@/lib/push/next-round";
import { enterIndividualResultsTx, enterTeamResultsTx } from "@/lib/results/entry";
import { syncTournamentStatus } from "@/lib/tournament-status";
import { settleGame } from "../settle";

const ROUND = {
  id: "r1",
  roundNumber: 4,
  koTiebreakStage: null,
  koRoundIndex: null,
  koBracketType: null,
  wamPhase: null,
  pairingSystem: null,
  stageId: "s1",
};

function finishedGame(over: Record<string, unknown> = {}) {
  return {
    id: "g1",
    status: "FINISHED",
    result: "WHITE_WIN",
    settledAt: null,
    tournamentId: "t1",
    pairingId: "p1",
    boardPairingId: null,
    tournament: { type: "SWISS", koGamesPerMatch: 1 },
    round: ROUND,
    ...over,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  world.game = finishedGame();
  world.roundStatus = "PAIRED";
  world.pairingResult = "NOT_PLAYED";
  world.stampCount = 1;
  world.calls = [];
});

describe("settleGame", () => {
  it("enters an individual result under the round lock, audits, stamps, then syncs and announces", async () => {
    const outcome = await settleGame("g1");
    expect(outcome).toEqual({ status: "written", completed: true });
    expect(world.calls).toEqual(["lockRound", "enterIndividual", "tx.onlineGame.updateMany", "logAudit"]);
    expect(enterIndividualResultsTx).toHaveBeenCalledWith(expect.anything(), {
      round: ROUND,
      stagePairingSystem: "SWISS",
      tournament: { type: "SWISS", koGamesPerMatch: 1 },
      results: [{ pairingId: "p1", result: "WHITE_WIN" }],
      overridesBefore: 0,
    });
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        tournamentId: "t1",
        actor: { kind: "SYSTEM", label: "online-play" },
        type: "RESULT_ENTERED",
        entity: { type: "round", id: "4" },
        meta: expect.objectContaining({ roundNumber: 4, pairingId: "p1", result: "WHITE_WIN", online: true }),
      }),
      expect.anything(),
    );
    expect(syncTournamentStatus).toHaveBeenCalledWith("t1");
    expect(fireNextRoundPaired).toHaveBeenCalledWith("t1", 4);
  });

  it("enters a team board result (forfeit results included)", async () => {
    world.game = finishedGame({ pairingId: null, boardPairingId: "bp1", result: "BLACK_WIN_FORFEIT" });
    const outcome = await settleGame("g1");
    expect(outcome).toEqual({ status: "written", completed: false });
    expect(enterTeamResultsTx).toHaveBeenCalledWith(expect.anything(), {
      roundId: "r1",
      boardResults: [{ boardPairingId: "bp1", result: "BLACK_WIN_FORFEIT" }],
      overridesBefore: 0,
      // Phase 4 review M1: the round-status rule's league-mode switch (off here).
      lineupDivision: false,
    });
    expect(enterIndividualResultsTx).not.toHaveBeenCalled();
    expect(fireNextRoundPaired).not.toHaveBeenCalled();
  });

  it("marks the game settled without writing when the result was entered by hand", async () => {
    world.pairingResult = "DRAW";
    const outcome = await settleGame("g1");
    expect(outcome).toEqual({ status: "refused", code: "RESULT_ALREADY_ENTERED" });
    expect(enterIndividualResultsTx).not.toHaveBeenCalled();
    expect(logAudit).not.toHaveBeenCalled();
    expect(world.calls).toContain("db.onlineGame.updateMany");
    expect(syncTournamentStatus).not.toHaveBeenCalled();
  });

  it("marks the game settled when the round is completed or gone", async () => {
    world.roundStatus = "COMPLETED";
    expect(await settleGame("g1")).toEqual({ status: "refused", code: "ROUND_COMPLETED" });
    world.roundStatus = null;
    expect(await settleGame("g1")).toEqual({ status: "refused", code: "ROUND_GONE" });
  });

  it("marks the game settled when the result entry refuses (rolled back)", async () => {
    vi.mocked(enterIndividualResultsTx).mockResolvedValueOnce({ ok: false, code: "OVERRIDE_SEEN_UNDER_LOCK" });
    expect(await settleGame("g1")).toEqual({ status: "refused", code: "OVERRIDE_SEEN_UNDER_LOCK" });
    expect(logAudit).not.toHaveBeenCalled();
  });

  it("is idempotent: a settled, unfinished or gone game is skipped", async () => {
    world.game = finishedGame({ settledAt: new Date() });
    expect(await settleGame("g1")).toEqual({ status: "skipped" });
    world.game = finishedGame({ status: "ACTIVE", result: null });
    expect(await settleGame("g1")).toEqual({ status: "skipped" });
    world.game = null;
    expect(await settleGame("g1")).toEqual({ status: "skipped" });
    expect(world.calls).toEqual([]);
  });

  it("rolls back when a concurrent settle stamped the game first", async () => {
    world.stampCount = 0;
    expect(await settleGame("g1")).toEqual({ status: "skipped" });
    expect(logAudit).not.toHaveBeenCalled();
    expect(syncTournamentStatus).not.toHaveBeenCalled();
    expect(world.calls).not.toContain("db.onlineGame.updateMany");
  });

  it("rethrows an unexpected error (the sweeper retries)", async () => {
    vi.mocked(enterIndividualResultsTx).mockRejectedValueOnce(new Error("deadlock"));
    await expect(settleGame("g1")).rejects.toThrow("deadlock");
    expect(world.calls).not.toContain("db.onlineGame.updateMany");
  });
});
