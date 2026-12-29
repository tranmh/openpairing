import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/db", () => ({ db: {} }));

import { pickMatchDayRound, type MatchDayMatch } from "@/lib/kiosk/matchday-snapshot";

/**
 * The round a league division's kiosk match day shows (team leagues, Phase 6
 * item 8; the rule in src/lib/kiosk/matchday-snapshot.ts): the first round
 * not completed with a match still to play, else the last open round, else
 * the last completed one.
 */

const R = (n: number, status: string) => ({ id: `r${n}`, roundNumber: n, status });
const played = [{ result: "WHITE_WIN", blackPlayerId: "b" }];
const open = [{ result: "NOT_PLAYED", blackPlayerId: "b" }];
const M = (round: number, over: Partial<MatchDayMatch> = {}): MatchDayMatch => ({
  roundId: `r${round}`,
  awayTeamId: "away",
  reportStatus: null,
  postponedFrom: null,
  boardPairings: open,
  ...over,
});

describe("pickMatchDayRound", () => {
  it("no paired round: null", () => {
    expect(pickMatchDayRound([], [])).toBeNull();
  });

  it("a whole schedule paired at once: the first round still to play, not the last", () => {
    const rounds = [R(1, "COMPLETED"), R(2, "PAIRED"), R(3, "PAIRED")];
    expect(pickMatchDayRound(rounds, [M(2), M(3)])?.roundNumber).toBe(2);
  });

  it("an open round whose matches are all decided does not hold the screen", () => {
    const rounds = [R(1, "IN_PROGRESS"), R(2, "PAIRED")];
    expect(pickMatchDayRound(rounds, [M(1, { boardPairings: played }), M(2)])?.roundNumber).toBe(2);
  });

  it("nor does a round left open only by a postponed match", () => {
    const rounds = [R(1, "IN_PROGRESS"), R(2, "IN_PROGRESS")];
    const matches = [M(1, { boardPairings: played }), M(1, { postponedFrom: new Date("2027-01-10") }), M(2)];
    expect(pickMatchDayRound(rounds, matches)?.roundNumber).toBe(2);
  });

  it("a bye is never a match to play; a boardless match (lineups not in) is", () => {
    const rounds = [R(1, "PAIRED"), R(2, "PAIRED")];
    expect(pickMatchDayRound(rounds, [M(1, { awayTeamId: null, boardPairings: [] }), M(2, { boardPairings: [] })])?.roundNumber).toBe(2);
  });

  it("a report confirmed or approved decides a match", () => {
    const rounds = [R(1, "IN_PROGRESS"), R(2, "PAIRED")];
    expect(pickMatchDayRound(rounds, [M(1, { reportStatus: "APPROVED" }), M(2)])?.roundNumber).toBe(2);
  });

  it("final review: a division that holds captain results shows a held match as still to play (the public view)", () => {
    const rounds = [R(1, "IN_PROGRESS"), R(2, "PAIRED")];
    const matches = [M(1, { boardPairings: played, reportStatus: "CONFIRMED" }), M(2)];
    expect(pickMatchDayRound(rounds, matches)?.roundNumber).toBe(2);
    expect(pickMatchDayRound(rounds, matches, { holdsResults: true })?.roundNumber).toBe(1);
  });

  it("every open round decided or postponed: the last open round (the latest results)", () => {
    const rounds = [R(1, "COMPLETED"), R(2, "IN_PROGRESS"), R(3, "IN_PROGRESS")];
    expect(pickMatchDayRound(rounds, [M(2, { boardPairings: played }), M(3, { boardPairings: played })])?.roundNumber).toBe(3);
  });

  it("every round completed: the last completed", () => {
    expect(pickMatchDayRound([R(1, "COMPLETED"), R(2, "COMPLETED")], [])?.roundNumber).toBe(2);
  });
});
