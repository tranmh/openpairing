import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { dbMock, notifyMock } = vi.hoisted(() => ({
  dbMock: { round: { findMany: vi.fn(), findFirst: vi.fn(), findUnique: vi.fn() } },
  notifyMock: { loadGatedPushRound: vi.fn(), prepareRoundPush: vi.fn(), sendPrepared: vi.fn() },
}));
vi.mock("@/lib/db", () => ({ db: dbMock }));
vi.mock("../notify-round", () => notifyMock);

import {
  diffRoundPush,
  fireRoundChanged,
  fireRoundWithdrawn,
  notifyRoundChanged,
  snapshotRoundPush,
  snapshotRoundWithdrawal,
  type RoundPushState,
} from "../change";
import { composeRoundMessages, type PushFollowView, type PushMessage, type PushRoundView } from "../compose";

const anna = { id: "p-anna", name: "Anna Müller", rating: 1850 };
const ben = { id: "p-ben", name: "Ben Schmidt", rating: 0 };
const cara = { id: "p-cara", name: "Cara Weber", rating: 1700 };
const dirk = { id: "p-dirk", name: "Dirk Kraus", rating: 1600 };

type Game = PushRoundView["pairings"][number];

function view(pairings: Game[], overrides: Partial<PushRoundView> = {}): PushRoundView {
  return {
    roundId: "r4",
    roundNumber: 4,
    tournament: { id: "t1", name: "Open", publicSlug: "open", type: "SWISS", koTotalRounds: null },
    round: { pairingSystem: "SWISS", koBracketType: null, koRoundIndex: null, koTiebreakStage: null, wamPhase: null },
    stage: null,
    multiStage: false,
    pairings,
    teamMatches: [],
    ...overrides,
  };
}

const ROUND = [
  { boardNumber: 1, white: anna, black: ben },
  { boardNumber: 2, white: cara, black: dirk },
];

function playerFollow(subscriptionId: string, p: { id: string; name: string }): PushFollowView {
  return { subscriptionId, locale: "en", player: { id: p.id, name: p.name, teamId: null }, team: null };
}
function tournamentFollow(subscriptionId: string): PushFollowView {
  return { subscriptionId, locale: "en", player: null, team: null };
}

const FOLLOWS = [
  playerFollow("s-anna", anna),
  playerFollow("s-cara", cara),
  tournamentFollow("s-all"),
];

function state(v: PushRoundView | null, follows: PushFollowView[] = FOLLOWS): RoundPushState {
  return { view: v, messages: v ? composeRoundMessages(v, follows, "paired") : [] };
}

function summary(messages: PushMessage[]) {
  return messages.map((m) => ({ to: m.subscriptionId, key: m.messageKey, tag: m.tag, params: m.params, colour: m.colour }));
}

describe("diffRoundPush", () => {
  it("an unchanged round sends nothing", () => {
    expect(diffRoundPush(state(view(ROUND)), state(view(ROUND)))).toEqual([]);
  });

  it("a name or rating change alone is no pairing change", () => {
    const renamed = view([{ boardNumber: 1, white: anna, black: { ...ben, rating: 1500 } }, ROUND[1]]);
    // Decision D7-5: Anna's opponent is still Ben on board 1 with white — only
    // his rating changed. A follower hears about what changes for them: nothing.
    expect(summary(diffRoundPush(state(view(ROUND)), state(renamed)))).toEqual([]);
  });

  it("a colour swap only: the two players of that board get changed.game", () => {
    const swapped = view([{ boardNumber: 1, white: ben, black: anna }, ROUND[1]]);
    expect(summary(diffRoundPush(state(view(ROUND)), state(swapped)))).toEqual([
      { to: "s-anna", key: "changed.game", tag: "t:t1:r:4:p-anna", params: { board: 1, opponent: "Ben Schmidt" }, colour: "black" },
      // The generic follower has no target message: told that the round changed.
      { to: "s-all", key: "changed.tournament", tag: "t:t1:r:4:all", params: {}, colour: undefined },
    ]);
  });

  it("a board number change only", () => {
    const moved = view([{ ...ROUND[0], boardNumber: 3 }, ROUND[1]]);
    const out = diffRoundPush(state(view(ROUND), [playerFollow("s-anna", anna), playerFollow("s-cara", cara)]), state(moved, [playerFollow("s-anna", anna), playerFollow("s-cara", cara)]));
    expect(summary(out)).toEqual([
      { to: "s-anna", key: "changed.game", tag: "t:t1:r:4:p-anna", params: { board: 3, opponent: "Ben Schmidt" }, colour: "white" },
    ]);
  });

  it("an opponent change", () => {
    const repaired = view([
      { boardNumber: 1, white: anna, black: dirk },
      { boardNumber: 2, white: cara, black: ben },
    ]);
    expect(summary(diffRoundPush(state(view(ROUND)), state(repaired))).map((m) => [m.to, m.key, m.params])).toEqual([
      ["s-anna", "changed.game", { board: 1, opponent: "Dirk Kraus (1600)" }],
      ["s-cara", "changed.game", { board: 2, opponent: "Ben Schmidt" }],
      ["s-all", "changed.tournament", {}],
    ]);
  });

  it("a removed target gets changed.removed under the same tag, and keeps the player name", () => {
    const follows = [playerFollow("s-p", anna), playerFollow("s-p", cara)];
    const without = view([ROUND[1]]);
    const out = diffRoundPush(state(view(ROUND), follows), state(without, follows));
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({
      subscriptionId: "s-p",
      messageKey: "changed.removed",
      params: {},
      player: "Anna Müller",
      tag: "t:t1:r:4:p-anna",
      url: "/public/tournaments/open/pairings?round=4",
    });
    expect(out[0].colour).toBeUndefined();
  });

  it("an added target gets the plain paired message", () => {
    const before = view([ROUND[0]]);
    const out = diffRoundPush(state(before), state(view(ROUND)));
    expect(summary(out)).toEqual([
      { to: "s-cara", key: "paired.game", tag: "t:t1:r:4:p-cara", params: { board: 2, opponent: "Dirk Kraus (1600)" }, colour: "white" },
      { to: "s-all", key: "changed.tournament", tag: "t:t1:r:4:all", params: {}, colour: undefined },
    ]);
  });

  it("a round paired into an empty one: targets and generic followers get paired.*", () => {
    const out = diffRoundPush(state(view([])), state(view(ROUND)));
    expect(out.map((m) => [m.subscriptionId, m.messageKey])).toEqual([
      ["s-anna", "paired.game"],
      ["s-cara", "paired.game"],
      ["s-all", "paired.tournament"],
    ]);
  });

  it("generic follower: nothing when the device already gets a target message", () => {
    const follows = [playerFollow("s-x", anna), tournamentFollow("s-x")];
    const swapped = view([{ boardNumber: 1, white: ben, black: anna }, ROUND[1]]);
    const out = diffRoundPush(state(view(ROUND), follows), state(swapped, follows));
    expect(out.map((m) => m.messageKey)).toEqual(["changed.game"]);
  });

  it("generic follower: a removed target counts as the device's message", () => {
    const follows = [playerFollow("s-x", anna), tournamentFollow("s-x")];
    const out = diffRoundPush(state(view(ROUND), follows), state(view([ROUND[1]]), follows));
    expect(out.map((m) => m.messageKey)).toEqual(["changed.removed"]);
  });

  it("generic follower: no message when no pairing changed", () => {
    const follows = [tournamentFollow("s-all")];
    expect(diffRoundPush(state(view(ROUND), follows), state(view(ROUND), follows))).toEqual([]);
  });

  it("team round: a lineup entered later tells the player their board", () => {
    const team = (boards: { boardNumber: number; whitePlayerId: string; blackPlayerId: string | null }[]) =>
      view([], {
        tournament: { id: "t1", name: "Liga", publicSlug: null, type: "SWISS_TEAM", koTotalRounds: null },
        round: { pairingSystem: "SWISS_TEAM", koBracketType: null, koRoundIndex: null, koTiebreakStage: null, wamPhase: null },
        teamMatches: [{ matchNumber: 1, home: { id: "A", name: "A" }, away: { id: "B", name: "B" }, boards }],
      });
    const follows: PushFollowView[] = [
      { subscriptionId: "s1", locale: "en", player: { id: "p-anna", name: "Anna", teamId: "A" }, team: null },
      { subscriptionId: "s2", locale: "en", player: null, team: { id: "A", name: "A" } },
    ];
    const out = diffRoundPush(
      state(team([]), follows),
      state(team([{ boardNumber: 2, whitePlayerId: "p-anna", blackPlayerId: "p-ben" }]), follows),
    );
    expect(summary(out)).toEqual([
      { to: "s1", key: "changed.teamMatchBoard", tag: "t:t1:r:4:p-anna", params: { home: "A", away: "B", match: 1, board: 2 }, colour: "white" },
    ]);
  });

  it("matches across a new round id (the tag holds tournament and round number)", () => {
    const recreated = view(ROUND, { roundId: "r4-new" });
    expect(diffRoundPush(state(view(ROUND)), state(recreated))).toEqual([]);
  });
});

function gated(v: PushRoundView | null, follows: PushFollowView[] = FOLLOWS) {
  return { tournamentId: "t1", roundNumber: 4, view: v, follows };
}

beforeEach(() => {
  vi.stubEnv("VAPID_PUBLIC_KEY", "pub");
  vi.stubEnv("VAPID_PRIVATE_KEY", "priv");
  vi.stubEnv("VAPID_SUBJECT", "mailto:ops@example.org");
  notifyMock.loadGatedPushRound.mockReset();
  notifyMock.prepareRoundPush.mockReset();
  notifyMock.sendPrepared.mockReset().mockResolvedValue({ sent: 0, failed: 0, removed: 0 });
  dbMock.round.findMany.mockReset();
  dbMock.round.findFirst.mockReset();
  // The tournament of the round has a follow (F4's existence check).
  dbMock.round.findUnique.mockReset().mockResolvedValue({ tournament: { pushFollows: [{ id: "f1" }] } });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("snapshotRoundPush / notifyRoundChanged / fireRoundChanged", () => {
  it("snapshots the paired messages and sends only the difference after the edit", async () => {
    notifyMock.loadGatedPushRound.mockResolvedValueOnce(gated(view(ROUND)));
    const before = await snapshotRoundPush("r4");
    expect(before?.messages.map((m) => m.messageKey)).toEqual(["paired.game", "paired.game", "paired.tournament"]);

    notifyMock.loadGatedPushRound.mockResolvedValueOnce(gated(view([{ boardNumber: 1, white: ben, black: anna }, ROUND[1]])));
    await notifyRoundChanged(before, "r4");
    const sent = notifyMock.sendPrepared.mock.calls[0][0] as PushMessage[];
    expect(sent.map((m) => [m.subscriptionId, m.messageKey])).toEqual([
      ["s-anna", "changed.game"],
      ["s-all", "changed.tournament"],
    ]);
  });

  it("nobody follows the tournament: one existence check, the round view is not loaded", async () => {
    dbMock.round.findUnique.mockResolvedValue({ tournament: { pushFollows: [] } });
    const before = await snapshotRoundPush("r4");
    expect(before).toBeNull();
    expect(dbMock.round.findUnique).toHaveBeenCalledTimes(1);
    expect(notifyMock.loadGatedPushRound).not.toHaveBeenCalled();
    // …and the after-read of the edit is skipped too.
    await notifyRoundChanged(before, "r4");
    expect(notifyMock.loadGatedPushRound).not.toHaveBeenCalled();
  });

  it("push not configured: no database access at all", async () => {
    vi.stubEnv("VAPID_PUBLIC_KEY", "");
    expect(await snapshotRoundPush("r4")).toBeNull();
    expect(dbMock.round.findUnique).not.toHaveBeenCalled();
    expect(notifyMock.loadGatedPushRound).not.toHaveBeenCalled();
  });

  it("a failed snapshot returns null and never throws", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    notifyMock.loadGatedPushRound.mockRejectedValue(new Error("db down"));
    await expect(snapshotRoundPush("r4")).resolves.toBeNull();
  });

  it("no snapshot: nothing is loaded or sent", async () => {
    await notifyRoundChanged(null, "r4");
    fireRoundChanged(null, "r4");
    expect(notifyMock.loadGatedPushRound).not.toHaveBeenCalled();
    expect(notifyMock.sendPrepared).not.toHaveBeenCalled();
  });

  it("never rejects: a failing load or send is logged", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const before = { tournamentId: "t1", roundNumber: 4, ...state(view(ROUND)) };
    notifyMock.loadGatedPushRound.mockRejectedValueOnce(new Error("db down"));
    await expect(notifyRoundChanged(before, "r4")).resolves.toBeUndefined();
    notifyMock.loadGatedPushRound.mockResolvedValueOnce(gated(view([])));
    notifyMock.sendPrepared.mockRejectedValueOnce(new Error("push down"));
    await expect(notifyRoundChanged(before, "r4")).resolves.toBeUndefined();
    expect(error).toHaveBeenCalledTimes(2);
  });

  it("fireRoundChanged does not throw synchronously and swallows a rejection", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    notifyMock.loadGatedPushRound.mockRejectedValue(new Error("db down"));
    expect(() => fireRoundChanged({ tournamentId: "t1", roundNumber: 4, ...state(view(ROUND)) }, "r4")).not.toThrow();
    await vi.waitFor(() => expect(error).toHaveBeenCalled());
  });

  it("the round now gated (e.g. unpublished meanwhile): nothing is sent", async () => {
    notifyMock.loadGatedPushRound.mockResolvedValueOnce(null);
    await notifyRoundChanged({ tournamentId: "t1", roundNumber: 4, ...state(view(ROUND)) }, "r4");
    expect(notifyMock.sendPrepared).not.toHaveBeenCalled();
  });
});

describe("snapshotRoundWithdrawal / fireRoundWithdrawn", () => {
  const withdrawn = (roundId: string) => [{ subscriptionId: "s1", tag: `t:t1:r:${roundId}:p1` } as PushMessage];

  it("one round: its withdrawn messages", async () => {
    notifyMock.prepareRoundPush.mockImplementation(async (roundId: string) => withdrawn(roundId));
    const messages = await snapshotRoundWithdrawal({ tournamentId: "t1", roundId: "r2", allRounds: false });
    expect(notifyMock.prepareRoundPush).toHaveBeenCalledWith("r2", "withdrawn");
    expect(messages.map((m) => m.tag)).toEqual(["t:t1:r:r2:p1"]);
    expect(dbMock.round.findMany).not.toHaveBeenCalled();
  });

  it("a package deletion: only the current round (lowest not COMPLETED), one message per target", async () => {
    // A schedule: round 1 played, round 2 under way, rounds 3–4 written ahead.
    const rounds = [
      { id: "r1", roundNumber: 1, status: "COMPLETED" },
      { id: "r2", roundNumber: 2, status: "IN_PROGRESS" },
      { id: "r3", roundNumber: 3, status: "PAIRED" },
      { id: "r4", roundNumber: 4, status: "PAIRED" },
    ];
    type Query = { where?: { status?: { not?: string } }; take?: number };
    const query = ({ where, take }: Query = {}) => {
      const hit = rounds.filter((r) => !where?.status?.not || r.status !== where.status.not);
      return take ? hit.slice(0, take) : hit;
    };
    dbMock.round.findMany.mockImplementation(async (q: Query) => query(q));
    dbMock.round.findFirst.mockImplementation(async (q: Query) => query(q)[0] ?? null);
    notifyMock.prepareRoundPush.mockImplementation(async (roundId: string) => withdrawn(roundId));
    const messages = await snapshotRoundWithdrawal({ tournamentId: "t1", roundId: "r1", allRounds: true });
    expect(notifyMock.prepareRoundPush.mock.calls).toEqual([["r2", "withdrawn"]]);
    expect(messages.map((m) => m.tag)).toEqual(["t:t1:r:r2:p1"]);
  });

  it("a package deletion of a schedule played to the end: nothing", async () => {
    dbMock.round.findMany.mockResolvedValue([]);
    dbMock.round.findFirst.mockResolvedValue(null);
    expect(await snapshotRoundWithdrawal({ tournamentId: "t1", roundId: "r1", allRounds: true })).toEqual([]);
    expect(notifyMock.prepareRoundPush).not.toHaveBeenCalled();
  });

  it("push off: no read at all", async () => {
    vi.stubEnv("VAPID_PRIVATE_KEY", "");
    expect(await snapshotRoundWithdrawal({ tournamentId: "t1", roundId: "r2", allRounds: true })).toEqual([]);
    expect(dbMock.round.findMany).not.toHaveBeenCalled();
    expect(dbMock.round.findFirst).not.toHaveBeenCalled();
    expect(notifyMock.prepareRoundPush).not.toHaveBeenCalled();
  });

  it("a failing read yields no messages, never an error", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    notifyMock.prepareRoundPush.mockRejectedValue(new Error("db down"));
    await expect(snapshotRoundWithdrawal({ tournamentId: "t1", roundId: "r2", allRounds: false })).resolves.toEqual([]);
  });

  it("fireRoundWithdrawn sends after the delete and swallows a failure", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    fireRoundWithdrawn([]);
    expect(notifyMock.sendPrepared).not.toHaveBeenCalled();
    notifyMock.sendPrepared.mockRejectedValueOnce(new Error("push down"));
    expect(() => fireRoundWithdrawn(withdrawn("r2"))).not.toThrow();
    expect(notifyMock.sendPrepared).toHaveBeenCalledWith(withdrawn("r2"));
    await vi.waitFor(() => expect(error).toHaveBeenCalled());
  });
});
