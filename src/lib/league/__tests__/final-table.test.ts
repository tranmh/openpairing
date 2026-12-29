import { describe, expect, it } from "vitest";
import { isFinalTable, type FinalTableRound } from "../final-table";

/** SVW § 15 (6) applies to the final table only: one definition for every surface. */

type Match = FinalTableRound["teamPairings"][number];
const decided: Match = { awayTeamId: "b", boardPairings: [{ result: "WHITE_WIN", blackPlayerId: "p" }] };
const open: Match = { awayTeamId: "b", boardPairings: [{ result: "NOT_PLAYED", blackPlayerId: "p" }] };
const bye: Match = { awayTeamId: null, boardPairings: [] };
const round = (roundNumber: number, status: FinalTableRound["status"], teamPairings: Match[] = [decided]): FinalTableRound => ({
  roundNumber,
  status,
  teamPairings,
});

describe("isFinalTable", () => {
  const done = [round(1, "COMPLETED"), round(2, "COMPLETED"), round(3, "COMPLETED")];

  it("every planned round there and completed: final, with or without the last round named", () => {
    expect(isFinalTable({ plannedRounds: 3, rounds: done, countsPlayed: false })).toBe(true);
    expect(isFinalTable({ plannedRounds: 3, rounds: done, countsPlayed: false, upToRound: 3 })).toBe(true);
    expect(isFinalTable({ plannedRounds: 3, rounds: done, countsPlayed: false, upToRound: 4 })).toBe(true);
  });

  it("an earlier round named: not final", () => {
    expect(isFinalTable({ plannedRounds: 3, rounds: done, countsPlayed: false, upToRound: 2 })).toBe(false);
  });

  it("a planned round missing, or no round at all: not final", () => {
    expect(isFinalTable({ plannedRounds: 4, rounds: done, countsPlayed: false })).toBe(false);
    expect(isFinalTable({ plannedRounds: 0, rounds: [], countsPlayed: false })).toBe(false);
  });

  it("a round not completed: not final outside a league round robin", () => {
    const rounds = [...done.slice(0, 2), round(3, "IN_PROGRESS")];
    expect(isFinalTable({ plannedRounds: 3, rounds, countsPlayed: false })).toBe(false);
  });

  it("a league round robin: a round not completed counts once every match of it is decided; an open postponed match is not final", () => {
    const allDecided = [...done.slice(0, 2), round(3, "IN_PROGRESS", [decided, bye])];
    expect(isFinalTable({ plannedRounds: 3, rounds: allDecided, countsPlayed: true })).toBe(true);
    const postponed = [...done.slice(0, 2), round(3, "IN_PROGRESS", [decided, open])];
    expect(isFinalTable({ plannedRounds: 3, rounds: postponed, countsPlayed: true })).toBe(false);
    // A postponed match of an earlier round, the last round complete: not final.
    const early = [round(1, "IN_PROGRESS", [open]), ...done.slice(1)];
    expect(isFinalTable({ plannedRounds: 3, rounds: early, countsPlayed: true, upToRound: 3 })).toBe(false);
  });

  it("the same predicate as the tables (review finding 1): a forfeit-only or boardless match of an open round is not decided", () => {
    const forfeitOnly: Match = { awayTeamId: "b", boardPairings: [{ result: "WHITE_WIN_FORFEIT", blackPlayerId: null }] };
    const boardless: Match = { awayTeamId: "b", boardPairings: [] };
    for (const m of [forfeitOnly, boardless]) {
      const rounds = [...done.slice(0, 2), round(3, "IN_PROGRESS", [decided, m])];
      expect(isFinalTable({ plannedRounds: 3, rounds, countsPlayed: true })).toBe(false);
      // Once its round is completed, it is.
      expect(isFinalTable({ plannedRounds: 3, rounds: [...done.slice(0, 2), round(3, "COMPLETED", [decided, m])], countsPlayed: true })).toBe(true);
    }
  });

  it("keyed per round on its stage system: a knockout stage's open round is never decided match by match", () => {
    const rounds = [...done.slice(0, 2), { ...round(3, "IN_PROGRESS", [decided]), stage: { pairingSystem: "KNOCKOUT_TEAM" } }];
    const perRound = (r: FinalTableRound) => r.stage?.pairingSystem !== "KNOCKOUT_TEAM";
    expect(isFinalTable({ plannedRounds: 3, rounds, countsPlayed: perRound })).toBe(false);
    expect(isFinalTable({ plannedRounds: 3, rounds: rounds.slice(0, 2).concat(round(3, "IN_PROGRESS", [decided])), countsPlayed: perRound })).toBe(true);
  });
});
