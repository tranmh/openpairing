/**
 * Arbiter's view of the push composer: what a follower's phone says after
 * the arbiter pairs, edits or deletes a round — for all seven tournament
 * types, byes, team byes, short lineups and devices that follow several
 * targets (docs/plans/web-push-notifications.md §2).
 */
import { describe, it, expect } from "vitest";
import {
  composeRoundMessages,
  isTeamRound,
  pushRoundLabel,
  pushRoundUrl,
  pushTag,
  type PushFollowView,
  type PushRoundView,
} from "../compose";

type Type = PushRoundView["tournament"]["type"];

function view(over: Partial<PushRoundView> = {}, type: Type = "SWISS"): PushRoundView {
  return {
    roundId: "r3",
    roundNumber: 3,
    tournament: { id: "t1", name: "Stadtmeisterschaft", publicSlug: "stadt-2026", type, koTotalRounds: null },
    round: { pairingSystem: null, koBracketType: null, koRoundIndex: null, koTiebreakStage: null, wamPhase: null },
    stage: null,
    multiStage: false,
    pairings: [],
    teamMatches: [],
    ...over,
  };
}

const p = (id: string, name: string, rating = 0) => ({ id, name, rating });

function playerFollow(sub: string, id: string, name: string, teamId: string | null = null, locale = "de"): PushFollowView {
  return { subscriptionId: sub, locale, player: { id, name, teamId }, team: null };
}
function teamFollow(sub: string, id: string, name: string, locale = "de"): PushFollowView {
  return { subscriptionId: sub, locale, player: null, team: { id, name } };
}
function allFollow(sub: string, locale = "de"): PushFollowView {
  return { subscriptionId: sub, locale, player: null, team: null };
}

const individualRound = (type: Type = "SWISS") =>
  view(
    {
      pairings: [
        { boardNumber: 1, white: p("a", "Anna", 2100), black: p("b", "Bernd", 1950) },
        { boardNumber: 2, white: p("c", "Clara"), black: p("d", "Dieter", 1800) },
        { boardNumber: 3, white: p("e", "Emil", 1500), black: null },
      ],
    },
    type,
  );

const teamRound = (type: Type = "SWISS_TEAM") =>
  view(
    {
      teamMatches: [
        {
          matchNumber: 1,
          home: { id: "T1", name: "SK Nord" },
          away: { id: "T2", name: "SC Süd" },
          boards: [
            { boardNumber: 1, whitePlayerId: "n1", blackPlayerId: "s1" },
            { boardNumber: 2, whitePlayerId: "s2", blackPlayerId: "n2" },
            { boardNumber: 3, whitePlayerId: "n3", blackPlayerId: null },
          ],
        },
        { matchNumber: 2, home: { id: "T3", name: "Bye FC" }, away: null, boards: [] },
      ],
    },
    type,
  );

describe("individual rounds: what the followed player reads", () => {
  it.each(["SWISS", "ROUND_ROBIN", "WAM", "KNOCKOUT"] as const)(
    "%s: white player gets board, colour white and the opponent with rating",
    (type) => {
      const [m] = composeRoundMessages(individualRound(type), [playerFollow("s1", "a", "Anna")], "paired");
      expect(m.messageKey).toBe("paired.game");
      expect(m.params).toEqual({ board: 1, opponent: "Bernd (1950)" });
      expect(m.colour).toBe("white");
    },
  );

  it("black player gets colour black and the white opponent's name with rating", () => {
    const [m] = composeRoundMessages(individualRound(), [playerFollow("s1", "b", "Bernd")], "paired");
    expect(m.colour).toBe("black");
    expect(m.params).toEqual({ board: 1, opponent: "Anna (2100)" });
  });

  it("an unrated opponent is named without '(0)'", () => {
    const [m] = composeRoundMessages(individualRound(), [playerFollow("s1", "d", "Dieter")], "paired");
    expect(m.params.opponent).toBe("Clara");
  });

  it("the player with the bye gets the bye wording, no colour, no board", () => {
    const [m] = composeRoundMessages(individualRound(), [playerFollow("s1", "e", "Emil")], "paired");
    expect(m.messageKey).toBe("paired.bye");
    expect(m.params).toEqual({});
    expect(m.colour).toBeUndefined();
  });

  it("a withdrawn player not in the round gets nothing (and no generic message without a tournament follow)", () => {
    expect(composeRoundMessages(individualRound(), [playerFollow("s1", "zz", "Withdrawn")], "paired")).toEqual([]);
  });

  it("a withdrawn followed player plus a tournament follow on the same device: the generic message instead", () => {
    const out = composeRoundMessages(individualRound(), [playerFollow("s1", "zz", "W"), allFollow("s1")], "paired");
    expect(out).toHaveLength(1);
    expect(out[0].messageKey).toBe("paired.tournament");
    expect(out[0].tag).toBe("t:t1:r:3:all");
  });

  it("a team follow in an individual round gets nothing", () => {
    expect(composeRoundMessages(individualRound(), [teamFollow("s1", "T1", "SK Nord")], "paired")).toEqual([]);
  });

  it("very long names survive unchanged in the opponent text", () => {
    const long = "Maximilian-Alexander von und zu Hohenlohe-Schillingsfürst-Langenburg ".repeat(3).trim();
    const v = view({ pairings: [{ boardNumber: 7, white: p("x", long, 2000), black: p("y", "Kurz", 1000) }] });
    const [m] = composeRoundMessages(v, [playerFollow("s1", "y", "Kurz")], "paired");
    expect(m.params.opponent).toBe(`${long} (2000)`);
  });

  it("RTL and umlaut names pass through untouched", () => {
    const v = view({ pairings: [{ boardNumber: 1, white: p("x", "محمد علي", 0), black: p("y", "Jürgen Größ", 1700) }] });
    const [m] = composeRoundMessages(v, [playerFollow("s1", "y", "Jürgen Größ")], "paired");
    expect(m.params.opponent).toBe("محمد علي");
  });
});

describe("team rounds", () => {
  it.each(["SWISS_TEAM", "RR_TEAM", "KNOCKOUT_TEAM"] as const)("%s is a team round by type", (type) => {
    expect(isTeamRound(teamRound(type))).toBe(true);
  });

  it.each(["SWISS", "ROUND_ROBIN", "WAM", "KNOCKOUT"] as const)("%s is not a team round", (type) => {
    expect(isTeamRound(individualRound(type))).toBe(false);
  });

  it("the round's own pairingSystem wins over the tournament type (a team stage in a SWISS tournament is not possible, but a KNOCKOUT_TEAM stage of a SWISS_TEAM is)", () => {
    const v = teamRound("SWISS_TEAM");
    v.round.pairingSystem = "KNOCKOUT_TEAM";
    expect(isTeamRound(v)).toBe(true);
    v.round.pairingSystem = "SWISS";
    expect(isTeamRound(v)).toBe(false);
  });

  it("the stage system decides when the round carries none", () => {
    const v = individualRound("SWISS");
    v.stage = { id: "s1", name: "Final", pairingSystem: "RR_TEAM", isPlayoff: false, roundNumbers: [3] };
    expect(isTeamRound(v)).toBe(true);
  });

  it("team follow: home team gets the match with both names and the match number", () => {
    const [m] = composeRoundMessages(teamRound(), [teamFollow("s1", "T1", "SK Nord")], "paired");
    expect(m.messageKey).toBe("paired.teamMatch");
    expect(m.params).toEqual({ home: "SK Nord", away: "SC Süd", match: 1 });
  });

  it("team follow: the away team gets the same match text (home first)", () => {
    const [m] = composeRoundMessages(teamRound(), [teamFollow("s1", "T2", "SC Süd")], "paired");
    expect(m.params).toEqual({ home: "SK Nord", away: "SC Süd", match: 1 });
    expect(m.tag).toBe("t:t1:r:3:T2");
  });

  it("team follow: the team with the bye gets the team-bye wording", () => {
    const [m] = composeRoundMessages(teamRound(), [teamFollow("s1", "T3", "Bye FC")], "paired");
    expect(m.messageKey).toBe("paired.teamBye");
    expect(m.params).toEqual({ team: "Bye FC" });
  });

  it("player follow seated on board 2 with black for the away side: board and colour from the lineup", () => {
    const [m] = composeRoundMessages(teamRound(), [playerFollow("s1", "n2", "Nora", "T1")], "paired");
    expect(m.messageKey).toBe("paired.teamMatchBoard");
    expect(m.params).toEqual({ home: "SK Nord", away: "SC Süd", match: 1, board: 2 });
    expect(m.colour).toBe("black");
  });

  it("player seated on a board whose opponent the short team could not staff still gets the board", () => {
    const [m] = composeRoundMessages(teamRound(), [playerFollow("s1", "n3", "Nils", "T1")], "paired");
    expect(m.messageKey).toBe("paired.teamMatchBoard");
    expect(m.params.board).toBe(3);
    expect(m.colour).toBe("white");
  });

  it("a reserve not in the lineup gets the team's match without board / colour", () => {
    const [m] = composeRoundMessages(teamRound(), [playerFollow("s1", "n9", "Reserve", "T1")], "paired");
    expect(m.messageKey).toBe("paired.teamMatch");
    expect(m.colour).toBeUndefined();
    expect(m.params).not.toHaveProperty("board");
  });

  it("the lineup wins over a stale roster link (player moved to the other team after the lineup)", () => {
    const [m] = composeRoundMessages(teamRound(), [playerFollow("s1", "s1", "Sven", "T3")], "paired");
    expect(m.messageKey).toBe("paired.teamMatchBoard");
    expect(m.colour).toBe("black");
  });

  it("a player of the team with the bye gets the team-bye wording", () => {
    const [m] = composeRoundMessages(teamRound(), [playerFollow("s1", "b1", "Bea", "T3")], "paired");
    expect(m.messageKey).toBe("paired.teamBye");
  });

  it("a player without a team and not in any lineup gets nothing", () => {
    expect(composeRoundMessages(teamRound(), [playerFollow("s1", "x", "Solo", null)], "paired")).toEqual([]);
  });

  it("a team withdrawn from the round (no match) gets nothing", () => {
    expect(composeRoundMessages(teamRound(), [teamFollow("s1", "T9", "Gone")], "paired")).toEqual([]);
  });
});

describe("devices, kinds and dedupe", () => {
  it("an empty (PENDING) round sends nothing, even to a tournament follow", () => {
    expect(composeRoundMessages(view(), [allFollow("s1")], "paired")).toEqual([]);
  });

  it("a tournament-only device gets exactly one generic message", () => {
    const out = composeRoundMessages(individualRound(), [allFollow("s1", "en")], "paired");
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ messageKey: "paired.tournament", locale: "en", params: {} });
  });

  it("a device following a player and the tournament gets only the player's message", () => {
    const out = composeRoundMessages(individualRound(), [allFollow("s1"), playerFollow("s1", "a", "Anna")], "paired");
    expect(out.map((m) => m.messageKey)).toEqual(["paired.game"]);
  });

  it("a parent following two children gets two messages, each naming its child", () => {
    const out = composeRoundMessages(
      individualRound(),
      [playerFollow("s1", "a", "Anna"), playerFollow("s1", "d", "Dieter")],
      "paired",
    );
    expect(out).toHaveLength(2);
    expect(out.map((m) => m.player)).toEqual(["Anna", "Dieter"]);
    expect(new Set(out.map((m) => m.tag)).size).toBe(2);
  });

  it("one followed player only: the message is not wrapped with the player's name", () => {
    const [m] = composeRoundMessages(individualRound(), [playerFollow("s1", "a", "Anna")], "paired");
    expect(m.player).toBeUndefined();
  });

  it("two targets of which one is withdrawn: the remaining one is still named (the device follows several)", () => {
    const out = composeRoundMessages(
      individualRound(),
      [playerFollow("s1", "a", "Anna"), playerFollow("s1", "zz", "Weg")],
      "paired",
    );
    expect(out).toHaveLength(1);
    expect(out[0].player).toBe("Anna");
  });

  it("a team plus a player on one device: the team message carries no player name", () => {
    const out = composeRoundMessages(
      teamRound(),
      [teamFollow("s1", "T1", "SK Nord"), playerFollow("s1", "n1", "Nina", "T1")],
      "paired",
    );
    expect(out).toHaveLength(2);
    expect(out[0].player).toBeUndefined();
    expect(out[1].player).toBe("Nina");
  });

  it("two devices get independent messages in their own locale", () => {
    const out = composeRoundMessages(
      individualRound(),
      [playerFollow("s1", "a", "Anna", null, "de"), playerFollow("s2", "a", "Anna", null, "ar")],
      "paired",
    );
    expect(out.map((m) => [m.subscriptionId, m.locale])).toEqual([
      ["s1", "de"],
      ["s2", "ar"],
    ]);
  });

  it("'changed' keeps the body and swaps the key family", () => {
    const [m] = composeRoundMessages(individualRound(), [playerFollow("s1", "b", "Bernd")], "changed");
    expect(m.messageKey).toBe("changed.game");
    expect(m.colour).toBe("black");
  });

  it("'changed' of a bye and a tournament follow", () => {
    const out = composeRoundMessages(individualRound(), [playerFollow("s1", "e", "Emil"), allFollow("s2")], "changed");
    expect(out.map((m) => m.messageKey)).toEqual(["changed.bye", "changed.tournament"]);
  });

  it("'withdrawn' (round deleted): no params, no colour, one message per target that was in the round", () => {
    const out = composeRoundMessages(
      individualRound(),
      [playerFollow("s1", "a", "Anna"), playerFollow("s1", "e", "Emil"), playerFollow("s1", "zz", "Nope")],
      "withdrawn",
    );
    expect(out).toHaveLength(2);
    for (const m of out) {
      expect(m.messageKey).toBe("withdrawn.round");
      expect(m.params).toEqual({});
      expect(m.colour).toBeUndefined();
    }
  });

  it("'withdrawn' for a tournament-only device uses the same withdrawn key under the ':all' tag", () => {
    const [m] = composeRoundMessages(teamRound(), [allFollow("s1")], "withdrawn");
    expect(m.messageKey).toBe("withdrawn.round");
    expect(m.tag).toBe("t:t1:r:3:all");
  });

  it("every message carries the tournament name as title and the round's public URL", () => {
    const out = composeRoundMessages(individualRound(), [playerFollow("s1", "a", "A"), allFollow("s2")], "paired");
    for (const m of out) {
      expect(m.title).toBe("Stadtmeisterschaft");
      expect(m.url).toBe("/public/tournaments/stadt-2026/pairings?round=3");
    }
  });
});

describe("URL, tag and label", () => {
  it("URL falls back to the id when the tournament has no slug", () => {
    const v = view();
    v.tournament.publicSlug = null;
    expect(pushRoundUrl(v)).toBe("/public/tournaments/t1/pairings?round=3");
  });

  it("URL names the stage only in a multi-stage tournament", () => {
    const stage = { id: "st2", name: "Finale", pairingSystem: "KNOCKOUT" as const, isPlayoff: false, roundNumbers: [6, 7] };
    expect(pushRoundUrl({ ...view(), stage, multiStage: true })).toBe(
      "/public/tournaments/stadt-2026/pairings?stage=st2&round=3",
    );
    expect(pushRoundUrl({ ...view(), stage, multiStage: false })).toBe(
      "/public/tournaments/stadt-2026/pairings?round=3",
    );
  });

  it("the tag of a round deleted and re-created is the same (number, not id)", () => {
    const a = view({ roundId: "old" });
    const b = view({ roundId: "new" });
    expect(pushTag(a, "p1")).toBe(pushTag(b, "p1"));
    expect(pushTag(a, null)).toBe("t:t1:r:3:all");
  });

  it("a Swiss round is labelled plainly", () => {
    expect(pushRoundLabel(individualRound())).toEqual({
      kind: "PLAIN",
      messageKey: "stages.roundLabel.plain",
      params: { n: 3 },
    });
  });

  it("a single-stage knockout round with its bracket position is labelled by bracket (semi-final, not 'Round 2')", () => {
    const v = individualRound("KNOCKOUT");
    v.roundNumber = 2;
    v.tournament.koTotalRounds = 3;
    v.round.koRoundIndex = 1;
    const label = pushRoundLabel(v);
    expect(label.kind).toBe("BRACKET");
    if (label.kind !== "BRACKET") throw new Error();
    expect(label.totalRounds).toBe(3);
    expect(label.round.koRoundIndex).toBe(1);
  });

  it("a knockout round without bracket columns keeps 'Round n' (no guessed Final)", () => {
    const v = individualRound("KNOCKOUT");
    expect(pushRoundLabel(v).kind).toBe("PLAIN");
  });

  it("a WAM knockout phase without koRoundIndex keeps 'Round n'", () => {
    const v = individualRound("WAM");
    v.round.wamPhase = "KO";
    expect(pushRoundLabel(v).kind).toBe("PLAIN");
  });

  it("a knockout tiebreak sub-round is a bracket label", () => {
    const v = individualRound("KNOCKOUT");
    v.round.koTiebreakStage = "BLITZ" as never;
    v.tournament.koTotalRounds = null;
    const label = pushRoundLabel(v);
    expect(label.kind).toBe("BRACKET");
    if (label.kind === "BRACKET") expect(label.totalRounds).toBe(1);
  });

  it("a Swiss round of a multi-stage pipeline names its stage", () => {
    const v = individualRound();
    v.multiStage = true;
    v.stage = { id: "s0", name: "Vorrunde", pairingSystem: "SWISS", isPlayoff: false, roundNumbers: [1, 2, 3] };
    expect(pushRoundLabel(v)).toEqual({
      kind: "IN_STAGE",
      messageKey: "stages.roundLabel.inStage",
      params: { n: 3, stage: "Vorrunde" },
    });
  });

  it("a two-round playoff (Stichkampf) is labelled by its position inside the playoff", () => {
    const v = individualRound("SWISS");
    v.roundNumber = 9;
    v.multiStage = true;
    v.stage = { id: "s2", name: "Stichkampf", pairingSystem: "KNOCKOUT", isPlayoff: true, roundNumbers: [8, 9] };
    expect(pushRoundLabel(v)).toEqual({
      kind: "PLAYOFF",
      messageKey: "stages.roundLabel.playoffRound",
      params: { n: 2 },
    });
  });
});
