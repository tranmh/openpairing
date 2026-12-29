import { describe, it, expect, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import React from "react";

/**
 * The lineup pickers of a team match card (TeamMatchCard): offered on a
 * board without a result; a board whose game is played online (started, not
 * aborted) keeps its players like a board with a result (the lineup PATCH
 * answers LINEUP_AFTER_RESULT for it).
 */

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

import { TeamMatchCard } from "../team-match-card";
import type { TeamRoundData } from "../pairing-types";
import { teamRound } from "./view-behaviour/team-data";

/** The lineup pickers (one per seat) of the match's boards. */
function lineupPickers(board1: { result?: string; onlineGame?: { status: string } | null }): number {
  const round = teamRound(1) as unknown as TeamRoundData;
  const tp = round.teamPairings[0];
  const withBoard = {
    ...tp,
    boardPairings: tp.boardPairings.map((bp, i) => (i === 0 ? { ...bp, ...board1 } : bp)),
  };
  const html = renderToStaticMarkup(
    <TeamMatchCard
      tp={withBoard}
      idx={0}
      roundData={{ ...round, status: "IN_PROGRESS" }}
      tournamentId="t1"
      chess960={null}
      readOnly={false}
      sortingDisplay="NATIONAL_RATING"
      currentTeamScores={{}}
      handlePlayerSwap={() => {}}
      handleBoardResultChange={() => {}}
      refreshRound={() => {}}
    />,
  );
  return (html.match(/h-7 w-full text-xs text-left/g) ?? []).length;
}

describe("TeamMatchCard lineup pickers and online play", () => {
  it("two boards without a result or game: four pickers", () => {
    expect(lineupPickers({})).toBe(4);
    expect(lineupPickers({ onlineGame: { status: "ABORTED" } })).toBe(4);
  });

  it("a board with a result keeps its players", () => {
    expect(lineupPickers({ result: "DRAW" })).toBe(2);
  });

  it.each(["ACTIVE", "PAUSED", "FINISHED"])("a board whose online game is %s keeps its players", (status) => {
    expect(lineupPickers({ onlineGame: { status } })).toBe(2);
  });
});
