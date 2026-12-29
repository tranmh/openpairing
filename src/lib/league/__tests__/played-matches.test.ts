import { describe, expect, it, vi } from "vitest";
import { TOURNAMENT_TYPES } from "@/lib/tournament-types";
import {
  COMPLETED_ONLY,
  countsPlayedMatches,
  hasPlayedMatch,
  isMatchDecided,
  isTableRound,
  playedRoundsOf,
  reportDecidesMatch,
  roundCountsPlayed,
  tableRoundStatuses,
  tableRuleOf,
} from "../played-matches";
import { loadIsLeagueDivision, loadTableRule, tableRoundsWhere } from "../played-matches-load";

const LEAGUE = { kind: "LEAGUE_SEASON" };
const RULE = tableRuleOf({ type: "RR_TEAM", event: LEAGUE });
const played = { homeTeamId: "a", awayTeamId: "b", boardPairings: [{ result: "WHITE_WIN", blackPlayerId: "p2" }] };
const open = { homeTeamId: "c", awayTeamId: "d", boardPairings: [{ result: "NOT_PLAYED", blackPlayerId: "p4" }] };
const bye = { homeTeamId: "e", awayTeamId: null, boardPairings: [{ result: "NOT_PLAYED", blackPlayerId: null }] };
// What `buildMatchBoards` writes when rosters are empty or short at generation.
const forfeitOnly = { homeTeamId: "f", awayTeamId: "g", boardPairings: [{ result: "WHITE_WIN_FORFEIT", blackPlayerId: null }] };
const boardless = { homeTeamId: "h", awayTeamId: "i", boardPairings: [] };

describe("isMatchDecided (the one predicate, review finding 1)", () => {
  it("a match of a completed round is decided, whatever its boards", () => {
    for (const m of [played, open, forfeitOnly, boardless]) expect(isMatchDecided(m, "COMPLETED")).toBe(true);
  });

  it("in a round not completed: one board between two players, none open", () => {
    expect(isMatchDecided(played, "IN_PROGRESS")).toBe(true);
    expect(isMatchDecided(open, "IN_PROGRESS")).toBe(false);
    const partly = { boardPairings: [{ result: "DRAW", blackPlayerId: "x" }, { result: "NOT_PLAYED", blackPlayerId: "y" }] };
    expect(isMatchDecided(partly, "IN_PROGRESS")).toBe(false);
    // A forfeit board of a short team next to a played board: decided.
    const mixed = { boardPairings: [{ result: "DRAW", blackPlayerId: "x" }, { result: "WHITE_WIN_FORFEIT", blackPlayerId: null }] };
    expect(isMatchDecided(mixed, "PAIRED")).toBe(true);
  });

  it("a pure forfeit or boardless match is not decided before its round is completed (schedule generated before the squads)", () => {
    for (const status of ["PAIRED", "IN_PROGRESS"] as const) {
      expect(isMatchDecided(forfeitOnly, status)).toBe(false);
      expect(isMatchDecided(boardless, status)).toBe(false);
    }
  });

  it("Phase 5: a CONFIRMED or APPROVED report decides a match its boards cannot (a no-show); ENTERED / DISPUTED do not", () => {
    for (const status of ["CONFIRMED", "APPROVED"]) {
      expect(reportDecidesMatch({ boardPairings: [], reportStatus: status })).toBe(true);
      expect(isMatchDecided({ boardPairings: [], reportStatus: status }, "IN_PROGRESS")).toBe(true);
    }
    for (const status of ["OPEN", "ENTERED", "DISPUTED"]) {
      expect(reportDecidesMatch({ boardPairings: [], reportStatus: status })).toBe(false);
      expect(isMatchDecided({ boardPairings: [], reportStatus: status }, "IN_PROGRESS")).toBe(false);
    }
  });
});

describe("countsPlayedMatches / the rule (part C: which tables count a round not completed)", () => {
  it("only a team round robin system of a league season", () => {
    for (const type of TOURNAMENT_TYPES) {
      expect(countsPlayedMatches(type, LEAGUE)).toBe(type === "RR_TEAM");
      // Outside a league season nothing changes, whatever the type.
      expect(countsPlayedMatches(type, { kind: "STANDARD" })).toBe(false);
      expect(countsPlayedMatches(type, null)).toBe(false);
    }
  });

  it("keyed on the round's stage system, not the tournament type (review finding 13)", () => {
    // A knockout stage appended to a league round robin reads completed rounds only.
    expect(roundCountsPlayed(RULE, { stage: { pairingSystem: "KNOCKOUT_TEAM" } })).toBe(false);
    // A team round robin stage of a team knockout tournament of a league counts.
    const ko = tableRuleOf({ type: "KNOCKOUT_TEAM", event: LEAGUE });
    expect(roundCountsPlayed(ko, { stage: { pairingSystem: "RR_TEAM" } })).toBe(true);
    expect(roundCountsPlayed(ko, { stage: null })).toBe(false);
    expect(roundCountsPlayed(RULE, {})).toBe(true);
    expect(roundCountsPlayed(COMPLETED_ONLY, { stage: { pairingSystem: "RR_TEAM" } })).toBe(false);
  });

  it("reads completed rounds only unless it counts played matches", () => {
    expect(tableRoundStatuses(COMPLETED_ONLY)).toEqual(["COMPLETED"]);
    expect(tableRoundStatuses(RULE)).toEqual(["PAIRED", "IN_PROGRESS", "COMPLETED"]);
    expect(tableRoundsWhere("t1", COMPLETED_ONLY)).toEqual({ tournamentId: "t1", status: "COMPLETED" });
    expect(tableRoundsWhere("t1", RULE, { upToRound: 3, stageId: "s" })).toEqual({
      tournamentId: "t1",
      status: { in: ["PAIRED", "IN_PROGRESS", "COMPLETED"] },
      roundNumber: { lte: 3 },
      stageId: "s",
    });
  });
});

describe("playedRoundsOf", () => {
  it("keeps a completed round whole and a round with a postponed match with its decided matches", () => {
    const rounds = [
      { roundNumber: 1, status: "COMPLETED" as const, teamPairings: [played, open] },
      { roundNumber: 2, status: "IN_PROGRESS" as const, teamPairings: [played, open, bye] },
      { roundNumber: 3, status: "PAIRED" as const, teamPairings: [open, bye] },
    ];
    const out = playedRoundsOf(rounds, RULE);
    expect(out.map((r) => r.roundNumber)).toEqual([1, 2]);
    expect(out[0].teamPairings).toEqual([played, open]);
    // Round 2: the played match and the bye (the round is under way), not the postponed match.
    expect(out[1].teamPairings).toEqual([played, bye]);
    // The teams of the open match are named (no bye for them: review finding 4).
    expect(out[1].openTeamIds).toEqual(["c", "d"]);
    expect(out[0].openTeamIds).toBeUndefined();
  });

  it("forfeit-only and boardless matches of rounds not completed count nowhere (review finding 1)", () => {
    const rounds = [
      { roundNumber: 1, status: "PAIRED" as const, teamPairings: [forfeitOnly, boardless] },
      { roundNumber: 2, status: "IN_PROGRESS" as const, teamPairings: [forfeitOnly, played] },
      { roundNumber: 3, status: "COMPLETED" as const, teamPairings: [forfeitOnly, boardless] },
    ];
    const out = playedRoundsOf(rounds, RULE);
    expect(out.map((r) => r.roundNumber)).toEqual([2, 3]);
    expect(out[0].teamPairings).toEqual([played]);
    expect(out[0].openTeamIds).toEqual(["f", "g"]);
    expect(out[1].teamPairings).toEqual([forfeitOnly, boardless]);
    expect(rounds.filter((r) => isTableRound(RULE, r)).map((r) => r.roundNumber)).toEqual([2, 3]);
  });

  it("a whole season generated before the squads: no table round at all", () => {
    const season = [1, 2, 3].map((roundNumber) => ({ roundNumber, status: "PAIRED" as const, teamPairings: [forfeitOnly, boardless] }));
    expect(playedRoundsOf(season, RULE)).toEqual([]);
    expect(season.some((r) => isTableRound(RULE, r))).toBe(false);
  });

  it("outside the rule: completed rounds only", () => {
    const rounds = [
      { roundNumber: 1, status: "COMPLETED" as const, teamPairings: [played] },
      { roundNumber: 2, status: "IN_PROGRESS" as const, teamPairings: [played, open] },
    ];
    // Outside a league the query read completed rounds only: returned as read.
    expect(playedRoundsOf(rounds.slice(0, 1), COMPLETED_ONLY).map((r) => r.roundNumber)).toEqual([1]);
    const koStage = rounds.map((r) => ({ ...r, stage: { pairingSystem: "KNOCKOUT_TEAM" } }));
    expect(playedRoundsOf(koStage, RULE).map((r) => r.roundNumber)).toEqual([1]);
  });

  it("a bye of a round nobody has started does not count", () => {
    expect(playedRoundsOf([{ status: "PAIRED" as const, teamPairings: [bye, played] }], RULE)[0].teamPairings).toEqual([played]);
  });

  it("hasPlayedMatch: a decided match of two teams", () => {
    expect(hasPlayedMatch({ status: "PAIRED", teamPairings: [open, bye] })).toBe(false);
    expect(hasPlayedMatch({ status: "PAIRED", teamPairings: [open, played] })).toBe(true);
    expect(hasPlayedMatch({ status: "PAIRED", teamPairings: [forfeitOnly] })).toBe(false);
  });
});

describe("loadTableRule / loadIsLeagueDivision", () => {
  it("an individual system skips the query; a team tournament reads its event", async () => {
    const findUnique = vi.fn(async () => ({ type: "RR_TEAM", event: LEAGUE }));
    const client = { tournament: { findUnique } } as never;
    for (const type of ["SWISS", "ROUND_ROBIN", "WAM", "KNOCKOUT"]) {
      expect(await loadTableRule("t1", client, type)).toBe(COMPLETED_ONLY);
    }
    expect(findUnique).not.toHaveBeenCalled();
    expect(await loadTableRule("t1", client, "RR_TEAM")).toEqual({ type: "RR_TEAM", league: true });
    expect(await loadTableRule("t1", client)).toEqual({ type: "RR_TEAM", league: true });
    findUnique.mockResolvedValueOnce({ type: "RR_TEAM", event: null } as never);
    expect(await loadTableRule("t1", client)).toEqual({ type: "RR_TEAM", league: false });
  });

  it("a league division is a team tournament of a LEAGUE_SEASON event", async () => {
    const findUnique = vi.fn(async () => ({ kind: "LEAGUE_SEASON" }));
    const client = { event: { findUnique } } as never;
    expect(await loadIsLeagueDivision({ type: "SWISS", eventId: "e" }, client)).toBe(false);
    expect(await loadIsLeagueDivision({ type: "RR_TEAM", eventId: null }, client)).toBe(false);
    expect(findUnique).not.toHaveBeenCalled();
    expect(await loadIsLeagueDivision({ type: "SWISS_TEAM", eventId: "e" }, client)).toBe(true);
    findUnique.mockResolvedValueOnce({ kind: "STANDARD" } as never);
    expect(await loadIsLeagueDivision({ type: "RR_TEAM", eventId: "e" }, client)).toBe(false);
  });
});
