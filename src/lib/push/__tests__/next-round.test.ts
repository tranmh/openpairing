import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { dbMock, viewMock, sendMock } = vi.hoisted(() => ({
  dbMock: {
    pushFollow: { findFirst: vi.fn() },
    round: { findFirst: vi.fn() },
    pairing: { count: vi.fn() },
    boardPairing: { count: vi.fn() },
  },
  viewMock: { loadPushRoundView: vi.fn(), loadPushFollows: vi.fn() },
  sendMock: { sendPushMessages: vi.fn() },
}));
vi.mock("@/lib/db", () => ({ db: dbMock }));
vi.mock("../load-round-view", () => viewMock);
vi.mock("../send", () => sendMock);

import { fireNextRoundPaired, notifyNextRoundPaired, roundCompletedBy } from "../next-round";
import type { PushMessage, PushRoundView } from "../compose";

const anna = { id: "p-anna", name: "Anna", rating: 1800 };
const ben = { id: "p-ben", name: "Ben", rating: 0 };

/** Round 2 of a round robin, written with the schedule. */
function nextRound(overrides: Record<string, unknown> = {}) {
  return {
    id: "r2",
    roundNumber: 2,
    status: "PAIRED",
    pairingSystem: "ROUND_ROBIN",
    koRoundIndex: null,
    koTiebreakStage: null,
    koBracketType: null,
    wamPhase: null,
    stage: { pairingSystem: "ROUND_ROBIN" },
    tournament: { type: "ROUND_ROBIN" },
    ...overrides,
  };
}

function view(): PushRoundView {
  return {
    roundId: "r2",
    roundNumber: 2,
    tournament: { id: "t1", name: "RR", publicSlug: "rr", type: "ROUND_ROBIN", koTotalRounds: null },
    round: { pairingSystem: "ROUND_ROBIN", koBracketType: null, koRoundIndex: null, koTiebreakStage: null, wamPhase: null },
    stage: null,
    multiStage: false,
    pairings: [{ boardNumber: 3, white: anna, black: ben }],
    teamMatches: [],
  };
}

function loaded(gate: Partial<{ visibility: string; isTestCopy: boolean; status: string }> = {}) {
  return { view: view(), status: "PAIRED", visibility: "PUBLISHED", isTestCopy: false, ...gate };
}

beforeEach(() => {
  vi.stubEnv("VAPID_PUBLIC_KEY", "pub");
  vi.stubEnv("VAPID_PRIVATE_KEY", "priv");
  vi.stubEnv("VAPID_SUBJECT", "mailto:ops@example.org");
  dbMock.pushFollow.findFirst.mockReset().mockResolvedValue({ id: "f1" });
  dbMock.round.findFirst.mockReset().mockResolvedValue(nextRound());
  dbMock.pairing.count.mockReset().mockResolvedValue(0);
  dbMock.boardPairing.count.mockReset().mockResolvedValue(0);
  viewMock.loadPushRoundView.mockReset().mockResolvedValue(loaded());
  viewMock.loadPushFollows
    .mockReset()
    .mockResolvedValue([{ subscriptionId: "s1", locale: "en", player: { id: "p-anna", name: "Anna", teamId: null }, team: null }]);
  sendMock.sendPushMessages.mockReset().mockResolvedValue({ sent: 1, failed: 0, removed: 0 });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function sent(): PushMessage[] {
  return sendMock.sendPushMessages.mock.calls.flatMap((c) => c[0] as PushMessage[]);
}

describe("notifyNextRoundPaired", () => {
  it("next round PAIRED with games and no result: one paired push for it", async () => {
    await notifyNextRoundPaired("t1", 1);
    expect(dbMock.round.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { tournamentId: "t1", roundNumber: { gt: 1 }, status: { not: "COMPLETED" } },
        orderBy: { roundNumber: "asc" },
      }),
    );
    expect(viewMock.loadPushRoundView).toHaveBeenCalledWith("r2");
    expect(sendMock.sendPushMessages).toHaveBeenCalledTimes(1);
    expect(sent().map((m) => [m.subscriptionId, m.messageKey, m.tag, m.params])).toEqual([
      ["s1", "paired.game", "t:t1:r:2:p-anna", { board: 3, opponent: "Ben" }],
    ]);
  });

  it("no next round (Swiss, knockout: generated later): nothing", async () => {
    dbMock.round.findFirst.mockResolvedValue(null);
    await notifyNextRoundPaired("t1", 3);
    expect(viewMock.loadPushRoundView).not.toHaveBeenCalled();
    expect(sendMock.sendPushMessages).not.toHaveBeenCalled();
  });

  it("next round already has a result (under way): nothing", async () => {
    dbMock.pairing.count.mockResolvedValue(1);
    await notifyNextRoundPaired("t1", 1);
    // Only results of real games count: byes carry theirs from the start.
    expect(dbMock.pairing.count).toHaveBeenCalledWith({
      where: { roundId: "r2", result: { not: "NOT_PLAYED" }, blackPlayerId: { not: null } },
    });
    expect(sendMock.sendPushMessages).not.toHaveBeenCalled();
  });

  it("next team round already has a board result: nothing", async () => {
    dbMock.round.findFirst.mockResolvedValue(
      nextRound({ pairingSystem: "RR_TEAM", stage: { pairingSystem: "RR_TEAM" }, tournament: { type: "RR_TEAM" } }),
    );
    dbMock.boardPairing.count.mockResolvedValue(2);
    await notifyNextRoundPaired("t1", 1);
    expect(sendMock.sendPushMessages).not.toHaveBeenCalled();
  });

  it("next round IN_PROGRESS or PENDING: nothing", async () => {
    for (const status of ["IN_PROGRESS", "PENDING"]) {
      dbMock.round.findFirst.mockResolvedValue(nextRound({ status }));
      await notifyNextRoundPaired("t1", 1);
    }
    expect(sendMock.sendPushMessages).not.toHaveBeenCalled();
  });

  it("next round is a bracket or Swiss round (announced when it was generated): nothing", async () => {
    dbMock.round.findFirst.mockResolvedValue(
      nextRound({ pairingSystem: "KNOCKOUT", koRoundIndex: 3, stage: { pairingSystem: "KNOCKOUT" }, tournament: { type: "KNOCKOUT" } }),
    );
    await notifyNextRoundPaired("t1", 3);
    dbMock.round.findFirst.mockResolvedValue(
      nextRound({ pairingSystem: "SWISS", stage: { pairingSystem: "SWISS" }, tournament: { type: "SWISS" } }),
    );
    await notifyNextRoundPaired("t1", 3);
    dbMock.round.findFirst.mockResolvedValue(nextRound({ pairingSystem: "WAM", wamPhase: "FINAL", tournament: { type: "WAM" } }));
    await notifyNextRoundPaired("t1", 3);
    expect(sendMock.sendPushMessages).not.toHaveBeenCalled();
  });

  it("WAM group phase and team round robin rounds are pushed", async () => {
    dbMock.round.findFirst.mockResolvedValue(
      nextRound({ pairingSystem: "WAM", wamPhase: "GROUP", stage: { pairingSystem: "WAM" }, tournament: { type: "WAM" } }),
    );
    await notifyNextRoundPaired("t1", 1);
    dbMock.round.findFirst.mockResolvedValue(
      nextRound({ pairingSystem: null, stage: { pairingSystem: "RR_TEAM" }, tournament: { type: "RR_TEAM" } }),
    );
    await notifyNextRoundPaired("t1", 1);
    expect(sendMock.sendPushMessages).toHaveBeenCalledTimes(2);
  });

  it("DRAFT tournament or test copy: nothing", async () => {
    viewMock.loadPushRoundView.mockResolvedValueOnce(loaded({ visibility: "DRAFT" }));
    await notifyNextRoundPaired("t1", 1);
    viewMock.loadPushRoundView.mockResolvedValueOnce(loaded({ isTestCopy: true }));
    await notifyNextRoundPaired("t1", 1);
    expect(sendMock.sendPushMessages).not.toHaveBeenCalled();
  });

  it("nobody follows the tournament: one existence check, nothing else read", async () => {
    dbMock.pushFollow.findFirst.mockResolvedValue(null);
    await notifyNextRoundPaired("t1", 1);
    expect(dbMock.pushFollow.findFirst).toHaveBeenCalledWith({ where: { tournamentId: "t1" }, select: { id: true } });
    expect(dbMock.round.findFirst).not.toHaveBeenCalled();
    expect(sendMock.sendPushMessages).not.toHaveBeenCalled();
  });

  it("push not configured: no database access at all", async () => {
    vi.stubEnv("VAPID_SUBJECT", "");
    await notifyNextRoundPaired("t1", 1);
    expect(dbMock.pushFollow.findFirst).not.toHaveBeenCalled();
    expect(dbMock.round.findFirst).not.toHaveBeenCalled();
  });
});

describe("fireNextRoundPaired", () => {
  it("never throws: a failing read is logged", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    dbMock.round.findFirst.mockRejectedValue(new Error("db down"));
    expect(() => fireNextRoundPaired("t1", 1)).not.toThrow();
    await vi.waitFor(() => expect(error).toHaveBeenCalled());
    expect(sendMock.sendPushMessages).not.toHaveBeenCalled();
  });
});

describe("roundCompletedBy", () => {
  it("only a write that turns a round that was not COMPLETED into COMPLETED", () => {
    expect(roundCompletedBy("PAIRED", "COMPLETED")).toBe(true);
    expect(roundCompletedBy("IN_PROGRESS", "COMPLETED")).toBe(true);
    expect(roundCompletedBy("COMPLETED", "COMPLETED")).toBe(false);
    expect(roundCompletedBy("PAIRED", "IN_PROGRESS")).toBe(false);
    expect(roundCompletedBy("IN_PROGRESS", null)).toBe(false);
    expect(roundCompletedBy(undefined, "COMPLETED")).toBe(false);
  });
});
