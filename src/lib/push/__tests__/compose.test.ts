import { describe, expect, it } from "vitest";
import type { TournamentType } from "@/generated/prisma/client";
import {
  composeRescheduledMessages,
  composeRoundMessages,
  composeRoundRescheduledMessages,
  isTeamRound,
  pushRoundLabel,
  pushRoundUrl,
  pushTag,
  type PushFollowView,
  type PushRoundView,
} from "../compose";

const anna = { id: "p-anna", name: "Anna Müller", rating: 1850 };
const ben = { id: "p-ben", name: "Ben Schmidt", rating: 0 };
const cara = { id: "p-cara", name: "Cara Weber", rating: 1700 };
const dirk = { id: "p-dirk", name: "Dirk Kraus", rating: 1600 };
const emil = { id: "p-emil", name: "Emil Bye", rating: 1500 };

function individualView(type: TournamentType, overrides: Partial<PushRoundView> = {}): PushRoundView {
  return {
    roundId: "r4",
    roundNumber: 4,
    tournament: { id: "t1", name: "Stadtmeisterschaft", publicSlug: "stadt-2027", type, koTotalRounds: null },
    round: { pairingSystem: type, koBracketType: null, koRoundIndex: null, koTiebreakStage: null, wamPhase: null },
    stage: null,
    multiStage: false,
    pairings: [
      { boardNumber: 12, white: anna, black: ben },
      { boardNumber: 13, white: dirk, black: cara },
      { boardNumber: 14, white: emil, black: null },
    ],
    teamMatches: [],
    ...overrides,
  };
}

const altbach = { id: "team-a", name: "SK Altbach" };
const goeppingen = { id: "team-g", name: "SC Göppingen" };
const esslingen = { id: "team-e", name: "SV Esslingen" };

function teamView(type: TournamentType, withLineup: boolean, overrides: Partial<PushRoundView> = {}): PushRoundView {
  return {
    roundId: "r3",
    roundNumber: 3,
    tournament: { id: "t2", name: "Mannschaftsturnier", publicSlug: null, type, koTotalRounds: null },
    round: { pairingSystem: type, koBracketType: null, koRoundIndex: null, koTiebreakStage: null, wamPhase: null },
    stage: null,
    multiStage: false,
    pairings: [],
    teamMatches: [
      {
        matchNumber: 2,
        home: altbach,
        away: goeppingen,
        boards: withLineup
          ? [
              { boardNumber: 1, whitePlayerId: "p-anna", blackPlayerId: "p-ben" },
              { boardNumber: 4, whitePlayerId: "p-cara", blackPlayerId: "p-dirk" },
            ]
          : [],
      },
      { matchNumber: 3, home: esslingen, away: null, boards: [] },
    ],
    ...overrides,
  };
}

function follow(
  subscriptionId: string,
  target: { player?: { id: string; name: string; teamId?: string | null }; team?: { id: string; name: string } } = {},
  locale = "de",
): PushFollowView {
  return {
    subscriptionId,
    locale,
    player: target.player ? { id: target.player.id, name: target.player.name, teamId: target.player.teamId ?? null } : null,
    team: target.team ?? null,
  };
}

describe("composeRoundMessages — individual types", () => {
  it.each(["SWISS", "ROUND_ROBIN", "WAM"] as const)("%s: board, colour, opponent with rating", (type) => {
    const [message] = composeRoundMessages(individualView(type), [follow("s1", { player: ben })], "paired");
    expect(message).toMatchObject({
      subscriptionId: "s1",
      locale: "de",
      messageKey: "paired.game",
      params: { board: 12, opponent: "Anna Müller (1850)" },
      colour: "black",
      roundLabel: { kind: "PLAIN", messageKey: "stages.roundLabel.plain", params: { n: 4 } },
      title: "Stadtmeisterschaft",
      url: "/public/tournaments/stadt-2027/pairings?round=4",
      tag: "t:t1:r:4:p-ben",
    });
    expect(message.player).toBeUndefined();
  });

  it("an unrated opponent is named without a rating", () => {
    const [message] = composeRoundMessages(individualView("SWISS"), [follow("s1", { player: anna })], "paired");
    expect(message.params).toEqual({ board: 12, opponent: "Ben Schmidt" });
    expect(message.colour).toBe("white");
  });

  it("no opponent is a bye", () => {
    const [message] = composeRoundMessages(individualView("SWISS"), [follow("s1", { player: emil })], "paired");
    expect(message).toMatchObject({ messageKey: "paired.bye", params: {} });
    expect(message.colour).toBeUndefined();
  });

  it("a player not in the round gets nothing", () => {
    const view = individualView("SWISS", { pairings: [{ boardNumber: 1, white: anna, black: ben }] });
    expect(composeRoundMessages(view, [follow("s1", { player: cara })], "paired")).toEqual([]);
  });

  it("KNOCKOUT: the round is named by its bracket position", () => {
    const view = individualView("KNOCKOUT", {
      tournament: { id: "t1", name: "Pokal", publicSlug: null, type: "KNOCKOUT", koTotalRounds: 3 },
      round: { pairingSystem: "KNOCKOUT", koBracketType: "WINNER", koRoundIndex: 1, koTiebreakStage: null, wamPhase: null },
      pairings: [{ boardNumber: 1, white: anna, black: ben }],
    });
    const [message] = composeRoundMessages(view, [follow("s1", { player: anna })], "paired");
    expect(message.roundLabel).toEqual({
      kind: "BRACKET",
      round: { roundNumber: 4, koBracketType: "WINNER", koRoundIndex: 1, koTiebreakStage: null },
      totalRounds: 3,
    });
    expect(message.url).toBe("/public/tournaments/t1/pairings?round=4");
  });

  it("KNOCKOUT: a bye-advancer gets the bye wording", () => {
    const view = individualView("KNOCKOUT", {
      round: { pairingSystem: "KNOCKOUT", koBracketType: null, koRoundIndex: 0, koTiebreakStage: null, wamPhase: null },
    });
    const [message] = composeRoundMessages(view, [follow("s1", { player: emil })], "paired");
    expect(message.messageKey).toBe("paired.bye");
    expect(message.roundLabel.kind).toBe("BRACKET");
  });

  it("a WAM knockout phase without a bracket position keeps the plain round label", () => {
    const view = individualView("WAM", {
      round: { pairingSystem: null, koBracketType: null, koRoundIndex: null, koTiebreakStage: null, wamPhase: "KO" },
    });
    expect(pushRoundLabel(view).kind).toBe("PLAIN");
  });

  it("a knockout stage appended to a Swiss tournament: the round's system decides", () => {
    const view = individualView("SWISS", {
      round: { pairingSystem: "KNOCKOUT", koBracketType: null, koRoundIndex: 0, koTiebreakStage: null, wamPhase: null },
    });
    expect(pushRoundLabel(view).kind).toBe("BRACKET");
    expect(isTeamRound(view)).toBe(false);
  });
});

describe("composeRoundMessages — team types", () => {
  it.each(["SWISS_TEAM", "RR_TEAM", "KNOCKOUT_TEAM"] as const)("%s: a team follow gets the team match", (type) => {
    const [message] = composeRoundMessages(teamView(type, true), [follow("s1", { team: goeppingen })], "paired");
    expect(message).toMatchObject({
      messageKey: "paired.teamMatch",
      params: { home: "SK Altbach", away: "SC Göppingen", match: 2 },
      url: "/public/tournaments/t2/pairings?round=3",
      tag: "t:t2:r:3:team-g",
    });
  });

  it("a team with a bye gets the team bye", () => {
    const [message] = composeRoundMessages(teamView("SWISS_TEAM", true), [follow("s1", { team: esslingen })], "paired");
    expect(message).toMatchObject({ messageKey: "paired.teamBye", params: { team: "SV Esslingen" } });
  });

  it("a player follow with the lineup set adds board and colour", () => {
    const view = teamView("SWISS_TEAM", true);
    const [message] = composeRoundMessages(
      view,
      [follow("s1", { player: { id: "p-dirk", name: "Dirk Kraus", teamId: "team-g" } })],
      "paired",
    );
    expect(message).toMatchObject({
      messageKey: "paired.teamMatchBoard",
      params: { home: "SK Altbach", away: "SC Göppingen", match: 2, board: 4 },
      colour: "black",
      tag: "t:t2:r:3:p-dirk",
    });
  });

  it("a player follow without a lineup gets the team match only", () => {
    const [message] = composeRoundMessages(
      teamView("RR_TEAM", false),
      [follow("s1", { player: { id: "p-dirk", name: "Dirk Kraus", teamId: "team-g" } })],
      "paired",
    );
    expect(message).toMatchObject({ messageKey: "paired.teamMatch", params: { match: 2 } });
    expect(message.colour).toBeUndefined();
  });

  it("a player of a team with a bye gets the team bye", () => {
    const [message] = composeRoundMessages(
      teamView("SWISS_TEAM", false),
      [follow("s1", { player: { id: "p-x", name: "X", teamId: "team-e" } })],
      "paired",
    );
    expect(message.messageKey).toBe("paired.teamBye");
  });

  it("a player without a team who is not on a board gets nothing", () => {
    const messages = composeRoundMessages(teamView("SWISS_TEAM", true), [follow("s1", { player: emil })], "paired");
    expect(messages).toEqual([]);
  });

  it("a team stage of an individual-typed pipeline is a team round", () => {
    const view = teamView("SWISS", true, {
      round: { pairingSystem: null, koBracketType: null, koRoundIndex: null, koTiebreakStage: null, wamPhase: null },
      stage: { id: "st2", name: "Final", pairingSystem: "RR_TEAM", isPlayoff: false, roundNumbers: [3] },
      multiStage: true,
    });
    expect(isTeamRound(view)).toBe(true);
  });
});

describe("composeRoundMessages — devices", () => {
  it("several followed players on one device: each message names its player", () => {
    const messages = composeRoundMessages(
      individualView("SWISS"),
      [follow("s1", { player: anna }), follow("s1", { player: cara })],
      "paired",
    );
    expect(messages.map((m) => [m.player, m.tag])).toEqual([
      ["Anna Müller", "t:t1:r:4:p-anna"],
      ["Cara Weber", "t:t1:r:4:p-cara"],
    ]);
  });

  it("one followed player is not named", () => {
    const messages = composeRoundMessages(
      individualView("SWISS"),
      [follow("s1", { player: anna }), follow("s1")],
      "paired",
    );
    expect(messages).toHaveLength(1);
    expect(messages[0].player).toBeUndefined();
  });

  it("a tournament follow gets the generic message only when the device got no player message", () => {
    const view = individualView("SWISS");
    const messages = composeRoundMessages(
      view,
      [
        follow("s1", { player: anna }),
        follow("s1"),
        follow("s2"),
        // s3 follows a player who is not in the round, and the tournament.
        follow("s3", { player: { id: "p-absent", name: "Absent" } }),
        follow("s3"),
      ],
      "paired",
    );
    expect(messages.map((m) => [m.subscriptionId, m.messageKey, m.tag])).toEqual([
      ["s1", "paired.game", "t:t1:r:4:p-anna"],
      ["s2", "paired.tournament", "t:t1:r:4:all"],
      ["s3", "paired.tournament", "t:t1:r:4:all"],
    ]);
  });

  it("each device keeps its own locale", () => {
    const messages = composeRoundMessages(
      individualView("SWISS"),
      [follow("s1", { player: anna }, "en"), follow("s2", { player: anna }, "de")],
      "paired",
    );
    expect(messages.map((m) => m.locale)).toEqual(["en", "de"]);
  });

  it("an empty round produces nothing, even for a tournament follow", () => {
    const view = individualView("SWISS", { pairings: [] });
    expect(composeRoundMessages(view, [follow("s1")], "paired")).toEqual([]);
  });
});

describe("composeRoundMessages — kinds", () => {
  it("changed uses the changed wording with the same tag", () => {
    const view = individualView("SWISS");
    const [paired] = composeRoundMessages(view, [follow("s1", { player: anna })], "paired");
    const [changed] = composeRoundMessages(view, [follow("s1", { player: anna })], "changed");
    expect(changed.messageKey).toBe("changed.game");
    expect(changed.tag).toBe(paired.tag);
  });

  it("withdrawn: one message per target in the round, generic for a tournament-only device", () => {
    const messages = composeRoundMessages(
      individualView("SWISS"),
      [
        follow("s1", { player: anna }),
        follow("s1", { player: emil }),
        follow("s1", { player: { id: "p-absent", name: "Absent" } }),
        follow("s2"),
      ],
      "withdrawn",
    );
    expect(messages.map((m) => [m.subscriptionId, m.messageKey, m.tag, m.player])).toEqual([
      ["s1", "withdrawn.round", "t:t1:r:4:p-anna", "Anna Müller"],
      ["s1", "withdrawn.round", "t:t1:r:4:p-emil", "Emil Bye"],
      ["s2", "withdrawn.round", "t:t1:r:4:all", undefined],
    ]);
    expect(messages.every((m) => m.colour === undefined && Object.keys(m.params).length === 0)).toBe(true);
  });

  it("withdrawn in a team round: the team's tag", () => {
    const [message] = composeRoundMessages(teamView("KNOCKOUT_TEAM", false), [follow("s1", { team: altbach })], "withdrawn");
    expect(message).toMatchObject({ messageKey: "withdrawn.round", tag: "t:t2:r:3:team-a" });
  });
});

describe("tag and url", () => {
  it("are stable for a round and target", () => {
    const view = individualView("SWISS");
    expect(pushTag(view, "p-anna")).toBe("t:t1:r:4:p-anna");
    expect(pushTag(view, null)).toBe("t:t1:r:4:all");
    expect(pushRoundUrl(view)).toBe("/public/tournaments/stadt-2027/pairings?round=4");
  });

  it("a multi-stage tournament names the stage in the url, like the round chips", () => {
    const view = individualView("SWISS", {
      stage: { id: "st1", name: "Vorrunde", pairingSystem: "SWISS", isPlayoff: false, roundNumbers: [1, 2, 3, 4] },
      multiStage: true,
    });
    expect(pushRoundUrl(view)).toBe("/public/tournaments/stadt-2027/pairings?stage=st1&round=4");
    expect(pushRoundLabel(view)).toEqual({
      kind: "IN_STAGE",
      messageKey: "stages.roundLabel.inStage",
      params: { n: 4, stage: "Vorrunde" },
    });
  });

  it("a single-stage tournament's own stage does not enter the url", () => {
    const view = individualView("SWISS", {
      stage: { id: "st1", name: "Turnier", pairingSystem: "SWISS", isPlayoff: false, roundNumbers: [4] },
    });
    expect(pushRoundUrl(view)).toBe("/public/tournaments/stadt-2027/pairings?round=4");
  });
});

describe("composeRescheduledMessages — a team match moved to another date (team leagues, Phase 3)", () => {
  const at = new Date("2027-02-14T09:00:00.000Z");
  const pair = { homeTeamId: "team-a", awayTeamId: "team-g" };

  it("reaches the follows of both teams and of their players, one tag each", () => {
    const messages = composeRescheduledMessages(
      teamView("RR_TEAM", true),
      [
        follow("s1", { team: altbach }),
        follow("s2", { team: goeppingen }),
        follow("s3", { player: { ...dirk, teamId: "team-g" } }),
        follow("s4", { team: esslingen }),
      ],
      pair,
      at,
    );
    expect(messages.map((m) => [m.subscriptionId, m.messageKey, m.tag])).toEqual([
      ["s1", "changed.matchDate", "t:t2:r:3:team-a"],
      ["s2", "changed.matchDate", "t:t2:r:3:team-g"],
      ["s3", "changed.matchDate", "t:t2:r:3:p-dirk"],
    ]);
    expect(messages[0]).toMatchObject({ params: { home: "SK Altbach", away: "SC Göppingen" }, at: at.toISOString() });
  });

  it("a whole-tournament follow hears of it once; a cleared date has its own wording", () => {
    const messages = composeRescheduledMessages(teamView("SWISS_TEAM", false), [follow("s1")], pair, null);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({ messageKey: "changed.matchDateOpen", tag: "t:t2:r:3:all" });
    expect(messages[0].at).toBeUndefined();
  });

  it("a match not in the round, or a bye, sends nothing", () => {
    expect(composeRescheduledMessages(teamView("RR_TEAM", false), [follow("s1")], { homeTeamId: "team-e", awayTeamId: "team-a" }, at)).toEqual([]);
  });
});

describe("rescheduled matches: one push per device (Phase 3 review findings 18 / 20)", () => {
  const at = new Date("2027-02-14T09:00:00.000Z");
  const pair = { homeTeamId: "team-a", awayTeamId: "team-g" };
  const third = { id: "team-x", name: "TSV Xanten" };
  const fourth = { id: "team-y", name: "SF Ypsilon" };
  const twoMatches = teamView("RR_TEAM", false, {
    teamMatches: [
      { matchNumber: 1, home: altbach, away: goeppingen, boards: [] },
      { matchNumber: 2, home: third, away: fourth, boards: [] },
    ],
  });

  it("a device following both teams of the moved match (and a player) gets one message, named for no one", () => {
    const messages = composeRescheduledMessages(
      teamView("RR_TEAM", true),
      [follow("s1", { team: altbach }), follow("s1", { team: goeppingen }), follow("s1", { player: { ...dirk, teamId: "team-g" } })],
      pair,
      at,
    );
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({ subscriptionId: "s1", tag: "t:t2:r:3:team-a" });
    expect(messages[0].player).toBeUndefined();
  });

  it("a moved match day: one message per device across the round's moved matches", () => {
    const follows = [
      follow("s1", { team: altbach }),
      follow("s1", { team: third }),
      follow("s2", { team: fourth }),
      follow("s3"), // whole tournament
    ];
    const messages = composeRoundRescheduledMessages(twoMatches, follows, [
      { ...pair, at },
      { homeTeamId: "team-x", awayTeamId: "team-y", at },
    ]);
    expect(messages.map((m) => m.subscriptionId).sort()).toEqual(["s1", "s2", "s3"]);
    expect(messages.find((m) => m.subscriptionId === "s1")!.params).toEqual({ home: "SK Altbach", away: "SC Göppingen" });
  });
});
