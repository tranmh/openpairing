import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { dbMock } = vi.hoisted(() => ({
  dbMock: {
    round: { findUnique: vi.fn() },
    pushFollow: { findMany: vi.fn() },
    pushSubscription: { findMany: vi.fn(), updateMany: vi.fn(), deleteMany: vi.fn() },
  },
}));
vi.mock("@/lib/db", () => ({ db: dbMock }));

import { notifyRoundPush, prepareRoundPush, sendPrepared } from "../notify-round";

function player(id: string, name: string) {
  return { id, name, ratingNational: 1700, ratingInternational: 0 };
}

function roundRow(tournament: Partial<{ visibility: string; isTestCopy: boolean }> = {}, status = "PAIRED") {
  return {
    id: "r1",
    roundNumber: 2,
    status,
    pairingSystem: "SWISS",
    koBracketType: null,
    koRoundIndex: null,
    koTiebreakStage: null,
    wamPhase: null,
    tournament: {
      id: "t1",
      name: "Open",
      publicSlug: "open",
      type: "SWISS",
      koTotalRounds: null,
      visibility: "PUBLISHED",
      isTestCopy: false,
      _count: { stages: 1 },
      ...tournament,
    },
    stage: { id: "st1", name: "Open", pairingSystem: "SWISS", isPlayoff: false, roundsList: [{ roundNumber: 1 }, { roundNumber: 2 }] },
    pairings: [{ boardNumber: 3, whitePlayer: player("p1", "Anna"), blackPlayer: player("p2", "Ben") }],
    teamPairings: [],
  };
}

const FOLLOWS = [
  {
    subscriptionId: "s1",
    subscription: { locale: "en" },
    player: { id: "p1", name: "Anna", teamMember: null },
    team: null,
  },
];

beforeEach(() => {
  vi.stubEnv("VAPID_PUBLIC_KEY", "pub");
  vi.stubEnv("VAPID_PRIVATE_KEY", "priv");
  vi.stubEnv("VAPID_SUBJECT", "mailto:ops@example.org");
  dbMock.round.findUnique.mockReset().mockResolvedValue(roundRow());
  dbMock.pushFollow.findMany.mockReset().mockResolvedValue(FOLLOWS);
  dbMock.pushSubscription.findMany
    .mockReset()
    .mockResolvedValue([{ id: "s1", endpoint: "https://push.example/s1", p256dh: "k", auth: "a" }]);
  dbMock.pushSubscription.updateMany.mockReset().mockResolvedValue({ count: 1 });
  dbMock.pushSubscription.deleteMany.mockReset().mockResolvedValue({ count: 0 });
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("prepareRoundPush — gates", () => {
  it("composes the followers' messages for a published round", async () => {
    const messages = await prepareRoundPush("r1", "paired");
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({
      subscriptionId: "s1",
      locale: "en",
      messageKey: "paired.game",
      params: { board: 3, opponent: "Ben (1700)" },
      colour: "white",
      url: "/public/tournaments/open/pairings?round=2",
      tag: "t:t1:r:2:p1",
    });
    expect(dbMock.pushFollow.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { tournamentId: "t1" } }));
  });

  it("does nothing without VAPID keys (no database read)", async () => {
    vi.stubEnv("VAPID_PRIVATE_KEY", "");
    expect(await prepareRoundPush("r1", "paired")).toEqual([]);
    expect(dbMock.round.findUnique).not.toHaveBeenCalled();
  });

  it("does nothing for a DRAFT tournament", async () => {
    dbMock.round.findUnique.mockResolvedValue(roundRow({ visibility: "DRAFT" }));
    expect(await prepareRoundPush("r1", "paired")).toEqual([]);
    expect(dbMock.pushFollow.findMany).not.toHaveBeenCalled();
  });

  it("does nothing for a test copy, even if it were published", async () => {
    dbMock.round.findUnique.mockResolvedValue(roundRow({ isTestCopy: true }));
    expect(await prepareRoundPush("r1", "paired")).toEqual([]);
    expect(dbMock.pushFollow.findMany).not.toHaveBeenCalled();
  });

  it("does nothing for a missing round or a PENDING placeholder", async () => {
    dbMock.round.findUnique.mockResolvedValue(null);
    expect(await prepareRoundPush("gone", "withdrawn")).toEqual([]);
    dbMock.round.findUnique.mockResolvedValue(roundRow({}, "PENDING"));
    expect(await prepareRoundPush("r1", "withdrawn")).toEqual([]);
  });
});

describe("notifyRoundPush / sendPrepared", () => {
  it("sends the prepared messages through the injected sender", async () => {
    const sender = vi.fn().mockResolvedValue(undefined);
    const translatorFor = vi.fn(async () => (key: string) => key);
    const summary = await notifyRoundPush("r1", "paired", { sender, translatorFor });
    expect(summary).toEqual({ sent: 1, failed: 0, removed: 0 });
    expect(sender).toHaveBeenCalledTimes(1);
    expect(translatorFor).toHaveBeenCalledWith("en");
  });

  it("sends nothing and reads no subscription when there is nothing to send", async () => {
    const sender = vi.fn();
    expect(await sendPrepared([], { sender })).toEqual({ sent: 0, failed: 0, removed: 0 });
    expect(sender).not.toHaveBeenCalled();
    expect(dbMock.pushSubscription.findMany).not.toHaveBeenCalled();
  });

  it("withdrawn: prepared before the delete, sent after it", async () => {
    const messages = await prepareRoundPush("r1", "withdrawn");
    dbMock.round.findUnique.mockResolvedValue(null); // the round is deleted now
    const sender = vi.fn().mockResolvedValue(undefined);
    const summary = await sendPrepared(messages, { sender, translatorFor: async () => (key: string) => key });
    expect(summary.sent).toBe(1);
    expect(JSON.parse(sender.mock.calls[0][1])).toMatchObject({ body: "push.withdrawn.round", tag: "t:t1:r:2:p1" });
  });
});
