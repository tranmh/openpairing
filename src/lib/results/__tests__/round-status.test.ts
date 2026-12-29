import { describe, it, expect } from "vitest";
import type { GameResult, RoundStatus, TournamentType } from "@/generated/prisma/client";
import {
  disputeIndividualRoundStatus,
  disputeTeamRoundStatus,
  individualRoundStatusAfterEntry,
  submissionRoundStatus,
  teamRoundStatusAfterEntry,
  type IndividualGameRow,
} from "../round-status";

const STATUSES = ["PENDING", "PAIRED", "IN_PROGRESS", "COMPLETED"] as const;

function game(result: GameResult, extra: Partial<IndividualGameRow> = {}): IndividualGameRow {
  return {
    result,
    koBracketSlot: null,
    boardNumber: 1,
    whitePlayerId: "w",
    blackPlayerId: "b",
    koMatchNumber: null,
    ...extra,
  };
}

/** Three result states of a two-game round: none / some / all decided. */
const NONE = [game("NOT_PLAYED", { boardNumber: 1 }), game("NOT_PLAYED", { boardNumber: 2 })];
const SOME = [game("DRAW", { boardNumber: 1 }), game("NOT_PLAYED", { boardNumber: 2 })];
const ALL = [game("DRAW", { boardNumber: 1 }), game("WHITE_WIN", { boardNumber: 2 })];

describe("individualRoundStatusAfterEntry — non-KO types", () => {
  const round = (status: RoundStatus) => ({ status, koTiebreakStage: null });

  for (const type of ["SWISS", "ROUND_ROBIN", "WAM"] as const) {
    const tournament = { type, koGamesPerMatch: 1 };
    for (const status of STATUSES) {
      it(`${type} ${status}: all -> COMPLETED`, () => {
        expect(individualRoundStatusAfterEntry(round(status), tournament, ALL)).toBe("COMPLETED");
      });
      it(`${type} ${status}: some -> ${status === "PAIRED" ? "IN_PROGRESS" : "no write"}`, () => {
        expect(individualRoundStatusAfterEntry(round(status), tournament, SOME)).toBe(
          status === "PAIRED" ? "IN_PROGRESS" : null,
        );
      });
      it(`${type} ${status}: none -> no write (never back to PAIRED)`, () => {
        expect(individualRoundStatusAfterEntry(round(status), tournament, NONE)).toBeNull();
      });
    }
  }

  it("a bye game's result counts as decided", () => {
    const rows = [game("DRAW"), game("BYE", { blackPlayerId: null, boardNumber: 2 })];
    expect(individualRoundStatusAfterEntry(round("PAIRED"), { type: "SWISS", koGamesPerMatch: 1 }, rows)).toBe(
      "COMPLETED",
    );
  });

  // Decision D7-8: a bye row is decided from the pairing on; it does not start the round.
  it.each(["BYE", "HALF_POINT_BYE", "ZERO_POINT_BYE"] as const)("a %s row alone does not move PAIRED -> IN_PROGRESS", (bye) => {
    const rows = [game("NOT_PLAYED"), game(bye, { blackPlayerId: null, boardNumber: 2 })];
    for (const type of ["SWISS", "ROUND_ROBIN", "WAM", "KNOCKOUT"] as const) {
      expect(individualRoundStatusAfterEntry(round("PAIRED"), { type, koGamesPerMatch: 1 }, rows)).toBeNull();
    }
  });

  it("a knockout round with a bye slot starts with the first real result, not with the bye", () => {
    const ko = { type: "KNOCKOUT" as const, koGamesPerMatch: 2 };
    const bye = game("WHITE_WIN", { blackPlayerId: null, koBracketSlot: 2, koMatchNumber: 1, boardNumber: 2 });
    const open = game("NOT_PLAYED", { koBracketSlot: 1, koMatchNumber: 1 });
    expect(individualRoundStatusAfterEntry(round("PAIRED"), ko, [open, bye])).toBeNull();
    const played = game("DRAW", { koBracketSlot: 1, koMatchNumber: 1 });
    expect(individualRoundStatusAfterEntry(round("PAIRED"), ko, [played, bye])).toBe("IN_PROGRESS");
  });

  it("an empty round counts as complete (no unplayed game)", () => {
    expect(individualRoundStatusAfterEntry(round("PAIRED"), { type: "SWISS", koGamesPerMatch: 1 }, [])).toBe(
      "COMPLETED",
    );
  });

  it("a missing tournament takes the non-KO rule", () => {
    expect(individualRoundStatusAfterEntry(round("PAIRED"), null, SOME)).toBe("IN_PROGRESS");
    expect(individualRoundStatusAfterEntry(round("PAIRED"), null, ALL)).toBe("COMPLETED");
  });
});

describe("individualRoundStatusAfterEntry — KNOCKOUT", () => {
  const slot = (slotNo: number, matchNo: number, result: GameResult, white = "A", black: string | null = "B") =>
    game(result, { koBracketSlot: slotNo, koMatchNumber: matchNo, boardNumber: slotNo, whitePlayerId: white, blackPlayerId: black });

  it("one-game match decided -> COMPLETED", () => {
    expect(
      individualRoundStatusAfterEntry({ status: "PAIRED", koTiebreakStage: null }, { type: "KNOCKOUT", koGamesPerMatch: 1 }, [
        slot(1, 1, "WHITE_WIN"),
      ]),
    ).toBe("COMPLETED");
  });

  it("koGamesPerMatch null falls back to one game", () => {
    expect(
      individualRoundStatusAfterEntry({ status: "PAIRED", koTiebreakStage: null }, { type: "KNOCKOUT", koGamesPerMatch: null }, [
        slot(1, 1, "WHITE_WIN"),
      ]),
    ).toBe("COMPLETED");
  });

  it("two-game match after one game is ongoing -> IN_PROGRESS from PAIRED, nothing otherwise", () => {
    const rows = [slot(1, 1, "WHITE_WIN"), slot(1, 2, "NOT_PLAYED", "B", "A")];
    const t = { type: "KNOCKOUT" as TournamentType, koGamesPerMatch: 2 };
    expect(individualRoundStatusAfterEntry({ status: "PAIRED", koTiebreakStage: null }, t, rows)).toBe("IN_PROGRESS");
    expect(individualRoundStatusAfterEntry({ status: "IN_PROGRESS", koTiebreakStage: null }, t, rows)).toBeNull();
  });

  it("a tied slot counts as not ongoing -> COMPLETED", () => {
    const rows = [slot(1, 1, "WHITE_WIN"), slot(1, 2, "WHITE_WIN", "B", "A")];
    expect(
      individualRoundStatusAfterEntry({ status: "IN_PROGRESS", koTiebreakStage: null }, { type: "KNOCKOUT", koGamesPerMatch: 2 }, rows),
    ).toBe("COMPLETED");
  });

  it("a RAPID tiebreak round uses two games regardless of koGamesPerMatch", () => {
    const rows = [slot(1, 1, "WHITE_WIN"), slot(1, 2, "BLACK_WIN", "B", "A")];
    expect(
      individualRoundStatusAfterEntry({ status: "IN_PROGRESS", koTiebreakStage: "RAPID" }, { type: "KNOCKOUT", koGamesPerMatch: 5 }, rows),
    ).toBe("COMPLETED");
    // Without the stage the 5-game match is still ongoing.
    expect(
      individualRoundStatusAfterEntry({ status: "IN_PROGRESS", koTiebreakStage: null }, { type: "KNOCKOUT", koGamesPerMatch: 5 }, rows),
    ).toBeNull();
  });

  it("an ARMAGEDDON tiebreak round uses one game", () => {
    expect(
      individualRoundStatusAfterEntry({ status: "PAIRED", koTiebreakStage: "ARMAGEDDON" }, { type: "KNOCKOUT", koGamesPerMatch: 5 }, [
        slot(1, 1, "DRAW"),
      ]),
    ).toBe("COMPLETED");
  });

  it("no pairings -> nothing (summary reports neither completed nor any result)", () => {
    expect(
      individualRoundStatusAfterEntry({ status: "PAIRED", koTiebreakStage: null }, { type: "KNOCKOUT", koGamesPerMatch: 1 }, []),
    ).toBeNull();
  });

  it("no results in a multi-game match -> nothing", () => {
    expect(
      individualRoundStatusAfterEntry({ status: "PAIRED", koTiebreakStage: null }, { type: "KNOCKOUT", koGamesPerMatch: 2 }, [
        slot(1, 1, "NOT_PLAYED"),
        slot(1, 2, "NOT_PLAYED", "B", "A"),
      ]),
    ).toBeNull();
  });
});

describe("teamRoundStatusAfterEntry", () => {
  const board = (result: GameResult, blackPlayerId: string | null = "b") => ({ result, blackPlayerId });

  for (const status of STATUSES) {
    it(`${status}: every non-bye board decided -> COMPLETED`, () => {
      expect(teamRoundStatusAfterEntry(status, [board("DRAW"), board("WHITE_WIN")])).toBe("COMPLETED");
    });
    it(`${status}: some decided -> ${status === "PAIRED" ? "IN_PROGRESS" : "no write"}`, () => {
      expect(teamRoundStatusAfterEntry(status, [board("DRAW"), board("NOT_PLAYED")])).toBe(
        status === "PAIRED" ? "IN_PROGRESS" : null,
      );
    });
    it(`${status}: none decided -> no write`, () => {
      expect(teamRoundStatusAfterEntry(status, [board("NOT_PLAYED"), board("NOT_PLAYED")])).toBeNull();
    });
  }

  it("an unplayed bye board does not block completion", () => {
    expect(teamRoundStatusAfterEntry("PAIRED", [board("DRAW"), board("NOT_PLAYED", null)])).toBe("COMPLETED");
  });

  it("only unplayed bye boards still complete the round", () => {
    expect(teamRoundStatusAfterEntry("PAIRED", [board("NOT_PLAYED", null)])).toBe("COMPLETED");
  });

  // Decision D7-8: a bye board is decided from the pairing on; it does not start the round.
  it("a decided bye board alone does not move PAIRED -> IN_PROGRESS", () => {
    expect(teamRoundStatusAfterEntry("PAIRED", [board("BYE", null), board("NOT_PLAYED")])).toBeNull();
  });

  it("is not KO-aware: a tied match still completes", () => {
    expect(teamRoundStatusAfterEntry("IN_PROGRESS", [board("WHITE_WIN"), board("BLACK_WIN")])).toBe("COMPLETED");
  });

  // Team leagues, Phase 4 review finding M1: a league match without its two
  // lineups has no boards — it keeps the round open.
  it("a match awaiting its lineups keeps the round open", () => {
    expect(teamRoundStatusAfterEntry("IN_PROGRESS", [board("DRAW"), board("WHITE_WIN")], { awaitingLineups: 1 })).toBeNull();
    expect(teamRoundStatusAfterEntry("PAIRED", [board("DRAW"), board("WHITE_WIN")], { awaitingLineups: 1 })).toBe("IN_PROGRESS");
    expect(teamRoundStatusAfterEntry("IN_PROGRESS", [board("DRAW")], { awaitingLineups: 0 })).toBe("COMPLETED");
  });
});

describe("submissionRoundStatus", () => {
  it("all decided -> COMPLETED", () => {
    expect(submissionRoundStatus([{ result: "DRAW" }, { result: "BYE" }])).toBe("COMPLETED");
  });
  it("some decided -> IN_PROGRESS (regardless of the current status)", () => {
    expect(submissionRoundStatus([{ result: "DRAW" }, { result: "NOT_PLAYED" }])).toBe("IN_PROGRESS");
  });
  it("none decided -> no write", () => {
    expect(submissionRoundStatus([{ result: "NOT_PLAYED" }])).toBeNull();
  });
  it("an empty round -> COMPLETED (every() over nothing)", () => {
    expect(submissionRoundStatus([])).toBe("COMPLETED");
  });
  it("a bye game's result counts like any other", () => {
    expect(submissionRoundStatus([{ result: "BYE" }, { result: "NOT_PLAYED" }])).toBe("IN_PROGRESS");
  });
});

describe("disputeTeamRoundStatus", () => {
  const board = (result: GameResult, blackPlayerId: string | null = "b") => ({ result, blackPlayerId });
  const ALL_B = [board("DRAW"), board("WHITE_WIN")];
  const SOME_B = [board("DRAW"), board("NOT_PLAYED")];
  const NONE_B = [board("NOT_PLAYED"), board("NOT_PLAYED")];

  const expected: Record<RoundStatus | "missing", [string | null, string | null, string | null]> = {
    // status: [all, some, none]
    PENDING: ["COMPLETED", null, null],
    PAIRED: ["COMPLETED", "IN_PROGRESS", null],
    IN_PROGRESS: ["COMPLETED", null, null],
    COMPLETED: ["COMPLETED", "IN_PROGRESS", "IN_PROGRESS"],
    missing: ["COMPLETED", null, null],
  };

  for (const status of Object.keys(expected) as (keyof typeof expected)[]) {
    const [all, some, none] = expected[status];
    const current = status === "missing" ? undefined : status;
    it(`${status}: all -> ${all}, some -> ${some}, none -> ${none}`, () => {
      expect(disputeTeamRoundStatus(current, ALL_B)).toBe(all);
      expect(disputeTeamRoundStatus(current, SOME_B)).toBe(some);
      expect(disputeTeamRoundStatus(current, NONE_B)).toBe(none);
    });
  }

  it("ignores unplayed bye boards for completion", () => {
    expect(disputeTeamRoundStatus("COMPLETED", [board("DRAW"), board("NOT_PLAYED", null)])).toBe("COMPLETED");
  });
});

/**
 * Final review, finding 9: a bracket round is recognised by the round's own
 * system (its stamped pairingSystem, else its stage's, else the tournament
 * type), not by the tournament type alone — a knockout stage appended to a
 * Swiss tournament keeps `type: "SWISS"`.
 */
describe("individualRoundStatusAfterEntry — the round's own system decides", () => {
  // Best of three, 2–0 after two games: game 3 is never played.
  const decided = [
    game("WHITE_WIN", { koBracketSlot: 1, koMatchNumber: 1, whitePlayerId: "A", blackPlayerId: "B" }),
    game("BLACK_WIN", { koBracketSlot: 1, koMatchNumber: 2, whitePlayerId: "B", blackPlayerId: "A" }),
    game("NOT_PLAYED", { koBracketSlot: 1, koMatchNumber: 3, whitePlayerId: "A", blackPlayerId: "B" }),
  ];
  const swiss = { type: "SWISS" as const, koGamesPerMatch: 3 };
  const round = (extra: Record<string, unknown>) => ({ status: "IN_PROGRESS" as const, koTiebreakStage: null, ...extra });

  it("a knockout stage of a Swiss pipeline (stamped KNOCKOUT): a 2–0 match completes the round", () => {
    expect(
      individualRoundStatusAfterEntry(round({ pairingSystem: "KNOCKOUT", koRoundIndex: 1 }), swiss, decided),
    ).toBe("COMPLETED");
  });

  it("an unstamped round falls back to its stage's system", () => {
    expect(
      individualRoundStatusAfterEntry(round({ pairingSystem: null, stagePairingSystem: "KNOCKOUT" }), swiss, decided),
    ).toBe("COMPLETED");
  });

  it("a placement bracket round is a bracket round too", () => {
    expect(
      individualRoundStatusAfterEntry(round({ pairingSystem: "PLACEMENT_BRACKET" }), swiss, decided),
    ).toBe("COMPLETED");
  });

  it("a Swiss round of the same tournament keeps the every-game rule", () => {
    expect(individualRoundStatusAfterEntry(round({ pairingSystem: "SWISS" }), swiss, decided)).toBeNull();
  });
});

// Decision D7-7: a round with an open game is not complete.
describe("disputeIndividualRoundStatus", () => {
  const round = (status: RoundStatus) => ({ status, koTiebreakStage: null });
  const swiss = { type: "SWISS" as const, koGamesPerMatch: 1 };
  it.each<[RoundStatus, IndividualGameRow[], string | null]>([
    ["COMPLETED", SOME, "IN_PROGRESS"],
    ["COMPLETED", NONE, "IN_PROGRESS"],
    ["COMPLETED", ALL, null],
    ["IN_PROGRESS", ALL, "COMPLETED"],
    ["IN_PROGRESS", SOME, null],
    ["PAIRED", SOME, "IN_PROGRESS"],
    ["PAIRED", NONE, null],
    ["PAIRED", ALL, "COMPLETED"],
  ])("%s + games -> %s", (status, games, expected) => {
    expect(disputeIndividualRoundStatus(round(status), swiss, games)).toBe(expected);
  });

  it("knockout: a completed round whose match stays decided (2-0) is not written", () => {
    const ko = { type: "KNOCKOUT" as const, koGamesPerMatch: 2 };
    const g = (n: number, r: GameResult) => game(r, { koBracketSlot: 1, koMatchNumber: n });
    expect(disputeIndividualRoundStatus(round("COMPLETED"), ko, [g(1, "WHITE_WIN"), g(2, "WHITE_WIN")])).toBeNull();
  });

  it("knockout: a match no longer decided reopens the completed round", () => {
    const ko = { type: "KNOCKOUT" as const, koGamesPerMatch: 2 };
    const g = (n: number, r: GameResult) => game(r, { koBracketSlot: 1, koMatchNumber: n });
    expect(disputeIndividualRoundStatus(round("COMPLETED"), ko, [g(1, "WHITE_WIN"), g(2, "NOT_PLAYED")])).toBe("IN_PROGRESS");
  });
});
