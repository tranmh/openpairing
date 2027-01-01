/**
 * `loadRound` (`../load-round.ts`) issues, per option, exactly the query its
 * callers issued before Issue 3 merged them (`git show 0ef0d649:<route>`):
 * the round route's `getRound` (`teamMatches: true`) and the colour swap's
 * `getRoundWithPairings` (`teamMatches: false`). The pairing editor's save
 * read the colour swap's query without `broadcastGame`; since the fix that
 * keeps the live badge after a manual edit it reads the colour swap's query.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({
  db: {
    tournament: { findUnique: vi.fn() },
    round: { findUnique: vi.fn() },
  },
}));

import { db } from "@/lib/db";
import { loadRound } from "../load-round";

const tournamentFindUnique = vi.mocked(db.tournament.findUnique);
const roundFindUnique = vi.mocked(db.round.findUnique);

const PLAYER = {
  select: { id: true, name: true, ratingNational: true, ratingInternational: true, startingRank: true },
};

/** The former queries' `pairings` include (the round route and the colour swap: identical). */
const FORMER_PAIRINGS = {
  // The games of a knockout match share a board: then by game.
  orderBy: [{ boardNumber: "asc" }, { koMatchNumber: "asc" }],
  include: {
    whitePlayer: PLAYER,
    blackPlayer: PLAYER,
    broadcastGame: { select: { id: true, status: true } },
    // Online play: a started game locks its pairing in the editors.
    onlineGame: { select: { status: true } },
  },
};

const FORMER_ROSTER = {
  select: {
    id: true,
    name: true,
    shortName: true,
    members: {
      orderBy: { boardNumber: "asc" },
      include: { player: PLAYER },
    },
  },
};

/** The former round route's `teamPairings` include of a team tournament. */
const FORMER_TEAM_PAIRINGS = {
  // TEAM_MATCH_ORDER, as the former query spelled it.
  orderBy: [{ matchNumber: "asc" }, { id: "asc" }],
  include: {
    homeTeam: FORMER_ROSTER,
    awayTeam: FORMER_ROSTER,
    boardPairings: {
      orderBy: { boardNumber: "asc" },
      include: {
        whitePlayer: PLAYER,
        blackPlayer: PLAYER,
        broadcastGame: { select: { id: true, status: true } },
        onlineGame: { select: { status: true } },
      },
    },
  },
};

const WHERE = { tournamentId_roundNumber: { tournamentId: "t1", roundNumber: 3 } };

beforeEach(() => {
  tournamentFindUnique.mockReset();
  roundFindUnique.mockReset();
  roundFindUnique.mockResolvedValue({ id: "r3" } as never);
});

describe("loadRound", () => {
  it("teamMatches, a team tournament: the type read first, then the round route's former query", async () => {
    tournamentFindUnique.mockResolvedValue({ type: "SWISS_TEAM" } as never);
    expect(await loadRound("t1", 3, { teamMatches: true })).toEqual({ id: "r3" });
    expect(tournamentFindUnique).toHaveBeenCalledWith({ where: { id: "t1" }, select: { type: true } });
    expect(roundFindUnique).toHaveBeenCalledWith({
      where: WHERE,
      include: { pairings: FORMER_PAIRINGS, teamPairings: FORMER_TEAM_PAIRINGS },
    });
    expect(tournamentFindUnique.mock.invocationCallOrder[0]).toBeLessThan(roundFindUnique.mock.invocationCallOrder[0]);
  });

  it.each(["SWISS", "ROUND_ROBIN", "WAM", "KNOCKOUT"])(
    "teamMatches, %s: the round route's former query with teamPairings false",
    async (type) => {
      tournamentFindUnique.mockResolvedValue({ type } as never);
      await loadRound("t1", 3, { teamMatches: true });
      expect(roundFindUnique).toHaveBeenCalledWith({
        where: WHERE,
        include: { pairings: FORMER_PAIRINGS, teamPairings: false },
      });
    },
  );

  it.each(["RR_TEAM", "KNOCKOUT_TEAM"])("teamMatches, %s: the team matches included", async (type) => {
    tournamentFindUnique.mockResolvedValue({ type } as never);
    await loadRound("t1", 3, { teamMatches: true });
    expect(roundFindUnique.mock.calls[0][0]).toMatchObject({ include: { teamPairings: FORMER_TEAM_PAIRINGS } });
  });

  it("teamMatches, the tournament gone: teamPairings false", async () => {
    tournamentFindUnique.mockResolvedValue(null as never);
    await loadRound("t1", 3, { teamMatches: true });
    expect(roundFindUnique.mock.calls[0][0]).toMatchObject({ include: { teamPairings: false } });
  });

  it("without teamMatches: no type read, the colour swap's former query", async () => {
    expect(await loadRound("t1", 3, { teamMatches: false })).toEqual({ id: "r3" });
    expect(tournamentFindUnique).not.toHaveBeenCalled();
    expect(roundFindUnique).toHaveBeenCalledWith({ where: WHERE, include: { pairings: FORMER_PAIRINGS } });
  });
});
