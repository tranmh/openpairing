/**
 * A round edited after the push went out (docs/plans/web-push-notifications.md
 * §3): the arbiter regenerates, swaps colours, moves a bye, edits a lineup.
 * Each follower must get exactly the notification whose text changed — never
 * a repeat of an unchanged one, never silence for a stale one.
 */
import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("../notify-round", () => ({ loadGatedPushRound: vi.fn(), prepareRoundPush: vi.fn(), sendPrepared: vi.fn() }));

import { diffRoundPush, type RoundPushState } from "../change";
import { composeRoundMessages, type PushFollowView, type PushRoundView } from "../compose";

const P = (id: string, rating = 1500) => ({ id, name: `Player ${id}`, rating });
type Game = PushRoundView["pairings"][number];
type Match = PushRoundView["teamMatches"][number];

function view(pairings: Game[], teamMatches: Match[] = [], type: PushRoundView["tournament"]["type"] = "SWISS"): PushRoundView {
  return {
    roundId: "r5",
    roundNumber: 5,
    tournament: { id: "t9", name: "Open", publicSlug: null, type, koTotalRounds: null },
    round: { pairingSystem: null, koBracketType: null, koRoundIndex: null, koTiebreakStage: null, wamPhase: null },
    stage: null,
    multiStage: false,
    pairings,
    teamMatches,
  };
}

const pf = (sub: string, id: string, teamId: string | null = null): PushFollowView => ({
  subscriptionId: sub,
  locale: "de",
  player: { id, name: `Player ${id}`, teamId },
  team: null,
});
const tf = (sub: string, id: string): PushFollowView => ({ subscriptionId: sub, locale: "de", player: null, team: { id, name: id } });
const af = (sub: string): PushFollowView => ({ subscriptionId: sub, locale: "de", player: null, team: null });

function state(v: PushRoundView | null, follows: PushFollowView[]): RoundPushState {
  return { view: v, messages: v ? composeRoundMessages(v, follows, "paired") : [] };
}

function diff(before: PushRoundView | null, after: PushRoundView | null, follows: PushFollowView[]) {
  return diffRoundPush(state(before, follows), state(after, follows));
}

const g = (board: number, w: string, b: string | null): Game => ({ boardNumber: board, white: P(w), black: b ? P(b) : null });

describe("individual round edits", () => {
  const base = [g(1, "a", "b"), g(2, "c", "d"), g(3, "e", null)];

  it("the bye moved from e to d (e now plays c): both get changed, c gets changed for the new opponent", () => {
    const after = [g(1, "a", "b"), g(2, "c", "e"), g(3, "d", null)];
    const out = diff(view(base), view(after), [pf("s1", "c"), pf("s2", "d"), pf("s3", "e"), pf("s4", "a")]);
    const bySub = Object.fromEntries(out.map((m) => [m.subscriptionId, m.messageKey]));
    expect(bySub).toEqual({ s1: "changed.game", s2: "changed.bye", s3: "changed.game" });
  });

  it("the player whose game did not change gets nothing even though the board list changed", () => {
    const after = [g(1, "a", "b"), g(2, "c", "e"), g(3, "d", null)];
    const out = diff(view(base), view(after), [pf("s4", "a")]);
    expect(out).toEqual([]);
  });

  it("a player withdrawn and removed from the regenerated round gets changed.removed under the old tag", () => {
    const after = [g(1, "a", "b"), g(2, "c", "e")];
    const out = diff(view(base), view(after), [pf("s2", "d")]);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ messageKey: "changed.removed", tag: "t:t9:r:5:d", params: {} });
    expect(out[0].colour).toBeUndefined();
  });

  it("a late entrant added to the round gets the plain paired message, not 'changed'", () => {
    const after = [...base.slice(0, 2), g(3, "e", "f")];
    const out = diff(view(base), view(after), [pf("s5", "f")]);
    expect(out.map((m) => m.messageKey)).toEqual(["paired.game"]);
  });

  it("the whole round regenerated with every board swapped colour: everyone followed gets changed.game", () => {
    const after = [g(1, "b", "a"), g(2, "d", "c"), g(3, "e", null)];
    const out = diff(view(base), view(after), [pf("s1", "a"), pf("s2", "b"), pf("s3", "c"), pf("s4", "d")]);
    expect(out.map((m) => m.messageKey)).toEqual(Array(4).fill("changed.game"));
    expect(out.map((m) => m.colour)).toEqual(["black", "white", "black", "white"]);
  });

  it("the bye player is unaffected by a colour swap on another board", () => {
    const after = [g(1, "b", "a"), g(2, "c", "d"), g(3, "e", null)];
    expect(diff(view(base), view(after), [pf("s3", "e")])).toEqual([]);
  });

  it("a tournament follower gets changed.tournament once for a real pairing change", () => {
    const after = [g(1, "b", "a"), g(2, "c", "d"), g(3, "e", null)];
    const out = diff(view(base), view(after), [af("s9")]);
    expect(out).toEqual([expect.objectContaining({ subscriptionId: "s9", messageKey: "changed.tournament" })]);
  });

  it("a tournament follower gets nothing when only a rating changed (pairing identical)", () => {
    const after = [{ ...g(1, "a", "b"), black: { ...P("b"), rating: 1999 } }, g(2, "c", "d"), g(3, "e", null)];
    expect(diff(view(base), view(after), [af("s9")])).toEqual([]);
  });

  it("a round deleted to PENDING and paired again: targets and tournament followers get paired.*", () => {
    const out = diff(null, view(base), [pf("s1", "a"), af("s9")]);
    expect(out.map((m) => m.messageKey).sort()).toEqual(["paired.game", "paired.tournament"]);
  });

  it("a round emptied (all pairings removed): a followed target gets changed.removed", () => {
    const out = diff(view(base), view([]), [pf("s1", "a")]);
    expect(out.map((m) => m.messageKey)).toEqual(["changed.removed"]);
  });

  // Decision D7-5: an emptied round is a change for everyone who was told about it.
  it("a round emptied (all pairings removed): a whole-tournament follower gets changed.tournament under the old tag", () => {
    const out = diff(view(base), view([]), [af("s9")]);
    expect(out).toEqual([
      expect.objectContaining({ subscriptionId: "s9", messageKey: "changed.tournament", tag: "t:t9:r:5:all", params: {} }),
    ]);
  });

  it("a round emptied: the target follower and the tournament follower on separate devices each get one message", () => {
    const out = diff(view(base), view([]), [pf("s1", "a"), af("s9")]);
    expect(out.map((m) => [m.subscriptionId, m.messageKey])).toEqual([
      ["s1", "changed.removed"],
      ["s9", "changed.tournament"],
    ]);
  });

  it("a round emptied: a device following a player and the tournament gets only changed.removed", () => {
    const out = diff(view(base), view([]), [pf("s1", "a"), af("s1")]);
    expect(out.map((m) => m.messageKey)).toEqual(["changed.removed"]);
  });

  it("an empty round staying empty sends nothing", () => {
    expect(diff(view([]), view([]), [af("s9"), pf("s1", "a")])).toEqual([]);
  });

  it.each([
    ["the opponent's rating", { ...P("b"), rating: 2100 }],
    ["the opponent's name (typo fixed)", { ...P("b"), name: "Player B." }],
    ["the opponent's rating dropping to unrated", { ...P("b"), rating: 0 }],
  ])("a change of only %s sends the target nothing", (_l, black) => {
    const after = [{ ...g(1, "a", "b"), black }, g(2, "c", "d"), g(3, "e", null)];
    expect(diff(view(base), view(after), [pf("s1", "a"), pf("s2", "b"), af("s9")])).toEqual([]);
  });

  it("a real opponent change with a rating change still sends changed.game", () => {
    const after = [g(1, "a", "d"), { ...g(2, "c", "b"), black: { ...P("b"), rating: 1999 } }, g(3, "e", null)];
    const out = diff(view(base), view(after), [pf("s1", "a")]);
    expect(out).toEqual([expect.objectContaining({ subscriptionId: "s1", messageKey: "changed.game", params: { board: 1, opponent: "Player d (1500)" } })]);
  });

  it("a team renamed only: team followers get nothing", () => {
    const m = (home: string): Match => ({ matchNumber: 1, home: { id: "T1", name: home }, away: { id: "T2", name: "T2" }, boards: [] });
    expect(diff(view([], [m("T1")], "SWISS_TEAM"), view([], [m("T1 Club")], "SWISS_TEAM"), [tf("s1", "T1"), tf("s2", "T2")])).toEqual([]);
  });

  it("a parent following two children: only the child whose game changed is notified, still named", () => {
    const after = [g(1, "a", "b"), g(2, "d", "c"), g(3, "e", null)];
    const out = diff(view(base), view(after), [pf("s1", "a"), pf("s1", "c")]);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ messageKey: "changed.game", player: "Player c", colour: "black" });
  });

  it("a removed child on a two-child device keeps the player name in its changed.removed message", () => {
    const after = [g(1, "a", "b"), g(2, "c", "e")];
    const out = diff(view(base), view(after), [pf("s1", "a"), pf("s1", "d")]);
    expect(out).toEqual([expect.objectContaining({ messageKey: "changed.removed", player: "Player d" })]);
  });

  it("the same edit run twice (idempotent snapshot) sends nothing the second time", () => {
    const after = [g(1, "b", "a"), g(2, "c", "d"), g(3, "e", null)];
    const follows = [pf("s1", "a"), af("s9")];
    expect(diff(view(after), view(after), follows)).toEqual([]);
  });

  it("two devices following the same player both get the change", () => {
    const after = [g(1, "b", "a"), g(2, "c", "d"), g(3, "e", null)];
    const out = diff(view(base), view(after), [pf("s1", "a"), pf("s2", "a")]);
    expect(out.map((m) => m.subscriptionId).sort()).toEqual(["s1", "s2"]);
  });
});

describe("team round edits", () => {
  const match = (n: number, home: string, away: string | null, boards: Match["boards"] = []): Match => ({
    matchNumber: n,
    home: { id: home, name: home },
    away: away ? { id: away, name: away } : null,
    boards,
  });

  it("a team that had the bye is paired after a team was added: team-bye becomes teamMatch (changed)", () => {
    const before = view([], [match(1, "T1", "T2"), match(2, "T3", null)], "SWISS_TEAM");
    const after = view([], [match(1, "T1", "T2"), match(2, "T3", "T4")], "SWISS_TEAM");
    const out = diff(before, after, [tf("s1", "T3"), tf("s2", "T4"), tf("s3", "T1")]);
    expect(out.map((m) => [m.subscriptionId, m.messageKey])).toEqual([
      ["s1", "changed.teamMatch"],
      ["s2", "paired.teamMatch"],
    ]);
  });

  it("a lineup edit moving a player from board 1 to board 2 tells that player only", () => {
    const before = view([], [match(1, "T1", "T2", [
      { boardNumber: 1, whitePlayerId: "x", blackPlayerId: "y" },
      { boardNumber: 2, whitePlayerId: "z", blackPlayerId: "w" },
    ])], "RR_TEAM");
    const after = view([], [match(1, "T1", "T2", [
      { boardNumber: 1, whitePlayerId: "z", blackPlayerId: "y" },
      { boardNumber: 2, whitePlayerId: "x", blackPlayerId: "w" },
    ])], "RR_TEAM");
    const out = diff(before, after, [pf("s1", "x", "T1"), pf("s2", "y", "T2"), tf("s3", "T1")]);
    expect(out).toEqual([
      expect.objectContaining({ subscriptionId: "s1", messageKey: "changed.teamMatchBoard", params: expect.objectContaining({ board: 2 }) }),
    ]);
  });

  it("home and away swapped by the team pairing editor: both team followers get changed.teamMatch", () => {
    const before = view([], [match(1, "T1", "T2")], "KNOCKOUT_TEAM");
    const after = view([], [match(1, "T2", "T1")], "KNOCKOUT_TEAM");
    const out = diff(before, after, [tf("s1", "T1"), tf("s2", "T2")]);
    expect(out.map((m) => m.messageKey)).toEqual(["changed.teamMatch", "changed.teamMatch"]);
  });

  it("a lineup change only: a tournament follower is told the round changed", () => {
    const before = view([], [match(1, "T1", "T2", [])], "SWISS_TEAM");
    const after = view([], [match(1, "T1", "T2", [{ boardNumber: 1, whitePlayerId: "x", blackPlayerId: "y" }])], "SWISS_TEAM");
    const out = diff(before, after, [af("s9")]);
    expect(out).toEqual([expect.objectContaining({ messageKey: "changed.tournament" })]);
  });
});
