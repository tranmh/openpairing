/**
 * Arbiter cases for the pre-filled round of a round robin continued by hand
 * after a mid-event conversion (docs/plans/arbiter-flexibility.md, Phase 3;
 * not-yet-met-round.ts): the arbiter converted a Swiss (or WAM, or Swiss
 * team) into a round robin; the next round pairs only entrants who have not
 * met yet, an odd field's bye goes to the lowest-placed entrant with the
 * fewest pairing-allocated byes, colours by FIDE C.04.3 section E.
 *
 * A round robin that was never converted keeps its empty manual round (null).
 */
import { beforeEach, describe, expect, test, vi } from "vitest";

const roundFindMany = vi.fn();
const playerFindMany = vi.fn();
const teamFindMany = vi.fn();
const excludedFindMany = vi.fn(async (..._a: unknown[]) => [] as unknown[]);
vi.mock("@/lib/db", () => ({
  db: {
    round: { findMany: (...a: unknown[]) => roundFindMany(...a) },
    player: { findMany: (...a: unknown[]) => playerFindMany(...a) },
    team: { findMany: (...a: unknown[]) => teamFindMany(...a) },
    excludedRound: { findMany: (...a: unknown[]) => excludedFindMany(...a) },
  },
}));

import type { RoundGenerationContext } from "../context";
import { notYetMetIndividualRound, notYetMetTeamRound } from "../not-yet-met-round";

const ctx = (system = "ROUND_ROBIN") =>
  ({ id: "T1", activeStage: { pairingSystem: system }, tournament: { pairingsAccordingTo: "MATCH_POINTS_2_1_0", boardCount: 4 } }) as unknown as RoundGenerationContext;

type Game = [white: string, black: string | null, result?: string];
const round = (roundNumber: number, pairingSystem: string | null, games: Game[]) => ({
  roundNumber,
  pairingSystem,
  pairings: games.map(([w, b, result]) => ({ whitePlayerId: w, blackPlayerId: b, result: result ?? "WHITE_WIN" })),
});
const activePlayers = (...ids: string[]) => ids.map((id) => ({ id }));

beforeEach(() => vi.clearAllMocks());

describe("individual round robin — was it converted?", () => {
  test("never converted (every round paired as a round robin): null, the manual round stays empty", async () => {
    roundFindMany.mockResolvedValue([round(1, "ROUND_ROBIN", [["p1", "p2"]])]);
    expect(await notYetMetIndividualRound(ctx())).toBeNull();
    expect(playerFindMany).not.toHaveBeenCalled();
  });

  test("rounds without a stamped system (older data) do not count as converted", async () => {
    roundFindMany.mockResolvedValue([round(1, null, [["p1", "p2"]]), round(2, null, [["p2", "p1"]])]);
    expect(await notYetMetIndividualRound(ctx())).toBeNull();
  });

  test("no round at all: null", async () => {
    roundFindMany.mockResolvedValue([]);
    expect(await notYetMetIndividualRound(ctx())).toBeNull();
  });

  test("a mocked client returning undefined is treated as no rounds", async () => {
    roundFindMany.mockResolvedValue(undefined);
    expect(await notYetMetIndividualRound(ctx())).toBeNull();
  });

  test("only rounds that are not PENDING (placeholders) are read, in round order", async () => {
    roundFindMany.mockResolvedValue([]);
    await notYetMetIndividualRound(ctx());
    expect(roundFindMany.mock.calls[0][0]).toMatchObject({
      where: { tournamentId: "T1", status: { not: "PENDING" } },
      orderBy: { roundNumber: "asc" },
    });
  });
});

describe("individual round robin after a Swiss start", () => {
  test("3 players, Swiss round 1 p1–p2 and p3's bye: p2 (fewest byes, lowest placed) sits out, p3 gets white against p1", async () => {
    roundFindMany.mockResolvedValue([round(1, "SWISS", [["p1", "p2"], ["p3", null, "BYE"]])]);
    playerFindMany.mockResolvedValue(activePlayers("p1", "p2", "p3"));
    expect(await notYetMetIndividualRound(ctx())).toEqual({ pairs: [{ white: "p3", black: "p1" }], byes: ["p2"] });
  });

  test("4 players after two Swiss rounds: the only pairs not met yet are played", async () => {
    // R1: p1–p3, p2–p4; R2: p4–p1, p3–p2. Not met: p1–p2, p3–p4.
    roundFindMany.mockResolvedValue([
      round(1, "SWISS", [["p1", "p3"], ["p2", "p4"]]),
      round(2, "SWISS", [["p4", "p1"], ["p3", "p2"]]),
    ]);
    playerFindMany.mockResolvedValue(activePlayers("p1", "p2", "p3", "p4"));
    const next = await notYetMetIndividualRound(ctx());
    // Every player had one white and one black. p1 / p2 both had black last
    // (both prefer White), p3 / p4 both white last (both prefer Black), with
    // the same history: the higher-placed entrant gets its preference
    // (FIDE C.04.3 E.4) — p1 White, p3 Black.
    expect(next).toEqual({
      pairs: [
        { white: "p1", black: "p2" },
        { white: "p4", black: "p3" },
      ],
      byes: [],
    });
  });

  test("a player withdrawn since (not among the active players) is left out, their opponents still not re-paired", async () => {
    roundFindMany.mockResolvedValue([round(1, "SWISS", [["p1", "p2"], ["p3", "p4"]])]);
    playerFindMany.mockResolvedValue(activePlayers("p1", "p2", "p3"));
    const next = await notYetMetIndividualRound(ctx());
    expect(playerFindMany.mock.calls[0][0]).toMatchObject({ where: { tournamentId: "T1", active: true }, orderBy: { startingRank: "asc" } });
    // p1–p2 met; p3 can play p1 or p2. Odd field: the bye to the lowest placed who leaves the rest pairable.
    expect(next?.pairs).toHaveLength(1);
    expect(next?.byes).toHaveLength(1);
    const [pair] = next!.pairs;
    expect([pair.white, pair.black]).toContain("p3");
    expect([pair.white, pair.black].sort()).not.toEqual(["p1", "p2"]);
  });

  test("everybody has met everybody: no pair, everyone gets a bye", async () => {
    roundFindMany.mockResolvedValue([
      round(1, "SWISS", [["p1", "p2"]]),
      round(2, "ROUND_ROBIN", [["p2", "p1"]]),
    ]);
    playerFindMany.mockResolvedValue(activePlayers("p1", "p2"));
    expect(await notYetMetIndividualRound(ctx())).toEqual({ pairs: [], byes: ["p1", "p2"] });
  });

  test("a game of the round in progress counts as met (it will be played)", async () => {
    roundFindMany.mockResolvedValue([round(1, "SWISS", [["p1", "p2", "NOT_PLAYED"], ["p3", "p4", "NOT_PLAYED"]])]);
    playerFindMany.mockResolvedValue(activePlayers("p1", "p2", "p3", "p4"));
    const next = await notYetMetIndividualRound(ctx());
    for (const p of next!.pairs) {
      expect([p.white, p.black].sort()).not.toEqual(["p1", "p2"]);
      expect([p.white, p.black].sort()).not.toEqual(["p3", "p4"]);
    }
    expect(next!.pairs).toHaveLength(2);
  });

  test("a late entrant without history is paired, taking white against a player who had white", async () => {
    roundFindMany.mockResolvedValue([round(1, "SWISS", [["p1", "p2"]])]);
    playerFindMany.mockResolvedValue(activePlayers("p1", "p2", "p3", "p4"));
    const next = await notYetMetIndividualRound(ctx());
    expect(next!.byes).toEqual([]);
    for (const p of next!.pairs) {
      // p1 had white (balance +1) never gets white against a fresh player.
      if (p.white === "p1") throw new Error("p1 should not get white again against a newcomer");
    }
  });

  test("a converted WAM: the WAM rounds count as converted history", async () => {
    roundFindMany.mockResolvedValue([round(1, "WAM", [["p1", "p2"], ["p3", "p4"]])]);
    playerFindMany.mockResolvedValue(activePlayers("p1", "p2", "p3", "p4"));
    const next = await notYetMetIndividualRound(ctx());
    expect(next).not.toBeNull();
    expect(next!.pairs).toHaveLength(2);
  });
});

describe("team round robin after a Swiss team start", () => {
  const teamRound = (roundNumber: number, pairingSystem: string | null, matches: [string, string | null][]) => ({
    roundNumber,
    pairingSystem,
    teamPairings: matches.map(([h, a]) => ({ homeTeamId: h, awayTeamId: a })),
  });
  const teamRow = (id: string, members: [string, number, boolean][], active = true) => ({
    id,
    active,
    members: members.map(([playerId, boardNumber, playerActive]) => ({
      playerId,
      boardNumber,
      player: { id: playerId, active: playerActive },
    })),
  });

  test("never converted: null", async () => {
    roundFindMany.mockResolvedValue([teamRound(1, "RR_TEAM", [["A", "B"]])]);
    expect(await notYetMetTeamRound(ctx("RR_TEAM"))).toBeNull();
    expect(teamFindMany).not.toHaveBeenCalled();
  });

  test("3 teams after Swiss team round 1 (A–B, C bye): B sits out, C is home against A", async () => {
    roundFindMany.mockResolvedValue([teamRound(1, "SWISS_TEAM", [["A", "B"], ["C", null]])]);
    teamFindMany.mockResolvedValue([teamRow("A", [["a1", 1, true]]), teamRow("B", [["b1", 1, true]]), teamRow("C", [["c1", 1, true]])]);
    const out = await notYetMetTeamRound(ctx("RR_TEAM"));
    expect(out?.round).toEqual({ pairs: [{ white: "C", black: "A" }], byes: ["B"] });
  });

  test("the lineups carry each member's active flag (a withdrawn member is not seated later)", async () => {
    roundFindMany.mockResolvedValue([teamRound(1, "SWISS_TEAM", [["A", "B"]])]);
    teamFindMany.mockResolvedValue([teamRow("A", [["a1", 1, true], ["a2", 2, false]]), teamRow("B", [["b1", 1, true]])]);
    const out = await notYetMetTeamRound(ctx("RR_TEAM"));
    expect(out?.teams.get("A")).toEqual({
      id: "A",
      lineup: [
        { playerId: "a1", boardNumber: 1, active: true },
        { playerId: "a2", boardNumber: 2, active: false },
      ],
    });
  });

  test("a withdrawn team returned by the read is dropped anyway", async () => {
    roundFindMany.mockResolvedValue([teamRound(1, "SWISS_TEAM", [["A", "B"]])]);
    teamFindMany.mockResolvedValue([teamRow("A", []), teamRow("B", []), teamRow("C", [], false), teamRow("D", [])]);
    const out = await notYetMetTeamRound(ctx("RR_TEAM"));
    expect([...out!.teams.keys()]).toEqual(["A", "B", "D"]);
    const seated = out!.round.pairs.flatMap((p) => [p.white, p.black]).concat(out!.round.byes);
    expect(seated.sort()).toEqual(["A", "B", "D"]);
  });

  test("teams are read active only, in starting order, with members by board", async () => {
    roundFindMany.mockResolvedValue([teamRound(1, "SWISS_TEAM", [["A", "B"]])]);
    teamFindMany.mockResolvedValue([]);
    await notYetMetTeamRound(ctx("RR_TEAM"));
    expect(teamFindMany.mock.calls[0][0]).toMatchObject({
      where: { tournamentId: "T1", active: true },
      orderBy: { startingRank: "asc" },
      include: { members: { orderBy: { boardNumber: "asc" } } },
    });
  });
});

// Decision D8 (2): an unplayed game gives no colour (FIDE C.04.2 art. 3.4)
// but the pair has met; only a pairing-allocated bye counts as "had the free
// round" (C.04.1 art. 4) — a requested bye or a late-entry bye does not.
describe("decision: forfeits and byes in the history of a converted round robin", () => {
  const ctxBye = (byeResult = "BYE") =>
    ({
      id: "T1",
      activeStage: { pairingSystem: "ROUND_ROBIN" },
      byeResult,
      tournament: { pairingsAccordingTo: "MATCH_POINTS_2_1_0", boardCount: 4 },
    }) as unknown as RoundGenerationContext;

  test("a forfeit gives no colour: p1 won by forfeit with 'White' and still prefers nothing; p3 who played White now gets Black", async () => {
    // R1: p1–p2 forfeit, p3–p4 played. Not met: p1–p3, p1–p4, p2–p3, p2–p4.
    roundFindMany.mockResolvedValue([round(1, "SWISS", [["p1", "p2", "WHITE_WIN_FORFEIT"], ["p3", "p4", "DRAW"]])]);
    playerFindMany.mockResolvedValue(activePlayers("p1", "p2", "p3", "p4"));
    const next = await notYetMetIndividualRound(ctxBye());
    // Matching: p1–p3, p2–p4. p1 has no colour (forfeit) → p3's preference (Black) is granted.
    // p2 no colour, p4 had Black → p4 White.
    expect(next).toEqual({
      pairs: [
        { white: "p1", black: "p3" },
        { white: "p4", black: "p2" },
      ],
      byes: [],
    });
  });

  test.each(["WHITE_WIN_FORFEIT", "BLACK_WIN_FORFEIT", "DOUBLE_FORFEIT", "DRAW_FORFEIT"])(
    "a %s game still counts as met: never paired again",
    async (result) => {
      roundFindMany.mockResolvedValue([round(1, "SWISS", [["p1", "p2", result], ["p3", "p4", "DRAW"]])]);
      playerFindMany.mockResolvedValue(activePlayers("p1", "p2", "p3", "p4"));
      const next = await notYetMetIndividualRound(ctxBye());
      const keys = next!.pairs.map((p) => [p.white, p.black].sort().join("-"));
      expect(keys).not.toContain("p1-p2");
      expect(keys).not.toContain("p3-p4");
    },
  );

  test("a requested half-point bye (ExcludedRound) is no free round: that player can still get the bye", async () => {
    // 5 players. R1 Swiss: p1–p2, p3–p4, p5 requested a half-point bye.
    // Counted as a bye, p4 (lowest-placed without one) would sit out.
    roundFindMany.mockResolvedValue([round(1, "SWISS", [["p1", "p2"], ["p3", "p4"], ["p5", null, "HALF_POINT_BYE"]])]);
    excludedFindMany.mockResolvedValueOnce([{ playerId: "p5", round: { roundNumber: 1 } }]);
    playerFindMany.mockResolvedValue(activePlayers("p1", "p2", "p3", "p4", "p5"));
    const next = await notYetMetIndividualRound(ctxBye("BYE"));
    expect(next!.byes).toEqual(["p5"]);
    expect(excludedFindMany.mock.calls[0][0]).toMatchObject({ where: { round: { tournamentId: "T1" } } });
  });

  test("a requested full-point bye counts: it scored a win without playing (C.04.1)", async () => {
    // 5 players, R1: p1–p2, p3–p4, p5 requested a full-point bye.
    roundFindMany.mockResolvedValue([round(1, "SWISS", [["p1", "p2"], ["p3", "p4"], ["p5", null, "BYE"]])]);
    excludedFindMany.mockResolvedValueOnce([{ playerId: "p5", round: { roundNumber: 1 } }]);
    playerFindMany.mockResolvedValue(activePlayers("p1", "p2", "p3", "p4", "p5"));
    const next = await notYetMetIndividualRound(ctxBye("HALF_POINT_BYE"));
    // p5 already scored a win without playing: the next-lowest p4 sits out
    expect(next!.byes).toEqual(["p4"]);
  });

  test("a forfeit win counts as a free round for the winner (C.04.1), not for the loser", async () => {
    // 5 players, R1: p5 won by forfeit against p4, p1–p2 played, p3 had the pairing bye.
    roundFindMany.mockResolvedValue([
      round(1, "SWISS", [["p1", "p2"], ["p5", "p4", "WHITE_WIN_FORFEIT"], ["p3", null, "BYE"]]),
    ]);
    playerFindMany.mockResolvedValue(activePlayers("p1", "p2", "p3", "p4", "p5"));
    const next = await notYetMetIndividualRound(ctxBye("BYE"));
    // p5 (forfeit win) and p3 (bye) are out of turn: the lowest-placed left is p4
    expect(next!.byes).toEqual(["p4"]);
  });

  test("team: a match won by forfeit counts as a free round for the winning team", async () => {
    roundFindMany.mockResolvedValue([
      {
        roundNumber: 1,
        pairingSystem: "SWISS_TEAM",
        teamPairings: [
          { homeTeamId: "A", awayTeamId: "B", isForfeit: false, homeScore: 2, awayScore: 2 },
          { homeTeamId: "E", awayTeamId: "D", isForfeit: true, homeScore: 4, awayScore: 0 },
          { homeTeamId: "C", awayTeamId: null, isForfeit: false, homeScore: 4, awayScore: 0 },
        ],
      },
    ]);
    teamFindMany.mockResolvedValue(["A", "B", "C", "D", "E"].map((id) => ({ id, active: true, members: [] })));
    const out = await notYetMetTeamRound(ctxBye());
    expect(out!.round.byes).toEqual(["D"]);
  });

  test("the pairing-allocated bye of a Swiss round counts: that player does not sit out again", async () => {
    roundFindMany.mockResolvedValue([round(1, "SWISS", [["p1", "p2"], ["p3", "p4"], ["p5", null, "BYE"]])]);
    playerFindMany.mockResolvedValue(activePlayers("p1", "p2", "p3", "p4", "p5"));
    const next = await notYetMetIndividualRound(ctxBye("BYE"));
    expect(next!.byes).toEqual(["p4"]);
  });

  test("a zero-point late-entry bye is no free round when the pairing bye is worth a point", async () => {
    // p5 entered late: a zero-point bye in round 1, no ExcludedRound.
    roundFindMany.mockResolvedValue([round(1, "SWISS", [["p1", "p2"], ["p3", "p4"], ["p5", null, "ZERO_POINT_BYE"]])]);
    playerFindMany.mockResolvedValue(activePlayers("p1", "p2", "p3", "p4", "p5"));
    const next = await notYetMetIndividualRound(ctxBye("BYE"));
    expect(next!.byes).toEqual(["p5"]);
  });

  test("a tournament whose pairing bye is worth half a point: a half-point bye row without a request counts", async () => {
    roundFindMany.mockResolvedValue([round(1, "SWISS", [["p1", "p2"], ["p3", "p4"], ["p5", null, "HALF_POINT_BYE"]])]);
    playerFindMany.mockResolvedValue(activePlayers("p1", "p2", "p3", "p4", "p5"));
    const next = await notYetMetIndividualRound(ctxBye("HALF_POINT_BYE"));
    expect(next!.byes).toEqual(["p4"]);
  });

  test("a requested bye of round 2 does not hide the pairing bye of round 1", async () => {
    roundFindMany.mockResolvedValue([
      round(1, "SWISS", [["p1", "p2"], ["p3", "p4"], ["p5", null, "BYE"]]),
      round(2, "SWISS", [["p2", "p3"], ["p4", "p5"], ["p1", null, "HALF_POINT_BYE"]]),
    ]);
    excludedFindMany.mockResolvedValueOnce([{ playerId: "p1", round: { roundNumber: 2 } }]);
    playerFindMany.mockResolvedValue(activePlayers("p1", "p2", "p3", "p4", "p5"));
    const next = await notYetMetIndividualRound(ctxBye("BYE"));
    // p5 had the pairing bye; p1's requested one does not count.
    expect(next!.byes).not.toContain("p5");
    expect(next!.byes).toHaveLength(1);
  });

  test("team: a match lost by forfeit gives no home / away", async () => {
    // R1: A–B forfeit (A 'home'), C–D played (C home). Not met: A–C, A–D, B–C, B–D.
    roundFindMany.mockResolvedValue([
      {
        roundNumber: 1,
        pairingSystem: "SWISS_TEAM",
        teamPairings: [
          { homeTeamId: "A", awayTeamId: "B", isForfeit: true },
          { homeTeamId: "C", awayTeamId: "D", isForfeit: false },
        ],
      },
    ]);
    teamFindMany.mockResolvedValue(["A", "B", "C", "D"].map((id) => ({ id, active: true, members: [] })));
    const out = await notYetMetTeamRound(ctxBye());
    // A–C: A no colour, C had home → C away, A home. B–D: D had away → D home.
    expect(out!.round).toEqual({
      pairs: [
        { white: "A", black: "C" },
        { white: "D", black: "B" },
      ],
      byes: [],
    });
  });
});
