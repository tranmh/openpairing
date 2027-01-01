/**
 * A level team knockout match (D3.5, docs/plans/arbiter-case-decisions.md).
 *
 * KNOCKOUT_TEAM breaks a level match with the tournament's own knockout
 * tiebreak settings (`koTiebreakPolicy`), as the individual bracket does:
 *
 * - MANUAL: the arbiter picks who goes through (the tied-match resolver);
 *   the resolver shows the Berlin count of the match as a suggestion
 *   (`berlinCount`). DSB Turnierordnung H-4.8 (DPMM): "Bei unentschiedenem
 *   Ausgang eines Wettkampfes entscheidet die „Berliner Wertung": 1. Brett =
 *   4 Punkte, 2. Brett = 3 Punkte, 3. Brett = 2 Punkte, 4. Brett = 1 Punkt.
 *   Besteht auch danach Gleichstand, werden Blitzwettkämpfe mit
 *   unveränderter Mannschaftsaufstellung gespielt." Applying it on its own
 *   would need a setting (a column): not built, the arbiter applies it.
 * - RAPID / BLITZ stage: a tiebreak team match on every board with the
 *   unchanged lineup, two matches with home and away (so every colour)
 *   reversed (`gamesForStage`; DSB F-3.1.6.5: "zwei Blitzwettkämpfe … mit
 *   unveränderten Mannschaftsaufstellungen … Die Farbverteilung … wechselt
 *   anschließend").
 * - ARMAGEDDON stage: one game on board 1 only; the first-named (home) team
 *   of the match plays White, the other team Black with draw odds.
 *
 * A level match in which neither team played a board (`teamUnplayedTiedSlots`,
 * the team analogue of a double forfeit, D4.4) gets no tiebreak match: the
 * arbiter decides.
 *
 * Pure; the generator (`round-generation/knockout-team.ts`) reads the rows.
 */
import type { KoTiebreakStage } from "@/generated/prisma/client";
import { roundPoints } from "@/lib/match-format/sections";
import { berlinMatchCount, type BerlinBoard } from "@/lib/tiebreak/team-berlin";
import { teamMatchUnplayed, type TeamCreditBoard } from "@/lib/tiebreak/withdrawal";
import { aggregateTeamMatchResults, type KoTeamMatchResult, type TeamKoGameRow } from "./team-knockout";
import { gamesForStage } from "./tiebreak-policy";

/**
 * Aggregate the matches of a classical team round and its tiebreak sub-rounds
 * (`rounds`, the classical round first) per bracket slot. Each slot is
 * anchored on game 1 of the classical round (its home team = side A); every
 * later match's score is reattributed by who was home THAT match. A slot the
 * classical round does not hold is ignored; bye rows are skipped.
 */
export function aggregateTeamAcrossTiebreakChain(
  rounds: readonly { teamPairings: readonly TeamKoGameRow[] }[],
): KoTeamMatchResult[] {
  if (rounds.length === 0) return [];
  const bySlot = new Map(aggregateTeamMatchResults(rounds[0].teamPairings).map((m) => [m.slotNumber, { ...m }]));
  for (const round of rounds.slice(1)) {
    for (const row of round.teamPairings) {
      if (row.koBracketSlot === null || row.awayTeamId === null) continue;
      const anchor = bySlot.get(row.koBracketSlot);
      if (!anchor) continue;
      const anchorHome = row.homeTeamId === anchor.homeTeamId;
      anchor.homeScore = roundPoints(anchor.homeScore + (anchorHome ? row.homeScore : row.awayScore));
      anchor.awayScore = roundPoints(anchor.awayScore + (anchorHome ? row.awayScore : row.homeScore));
    }
  }
  return [...bySlot.values()].sort((a, b) => a.slotNumber - b.slotNumber);
}

export type { BerlinBoard };

/** One team match (one game of a multi-game knockout match) with its boards. */
export interface BerlinMatch {
  koBracketSlot: number | null;
  homeTeamId: string;
  awayTeamId: string | null;
  boardPairings: readonly BerlinBoard[];
}

/**
 * The Berlin count ("Berliner Wertung", DSB TO H-4.8) of one bracket match,
 * for side A (`anchorHomeId`) and side B: a board won is worth
 * `boardCount − board + 1` points (board 1 = boardCount, the last board 1;
 * DSB: 4 boards → 4, 3, 2, 1), a drawn board half of that to each side. A
 * board won by forfeit counts as won (its board point counts in the match);
 * an open board counts nothing. Every game of a multi-game match is added,
 * reattributed by who was home in it. Bye rows are skipped. The count of
 * one match is `berlinMatchCount` (`tiebreak/team-berlin.ts`), shared with
 * the league tiebreak TEAM_BERLIN.
 */
export function berlinCount(
  matches: readonly BerlinMatch[],
  slot: number,
  anchorHomeId: string,
  boardCount: number,
): { a: number; b: number } {
  let a = 0;
  let b = 0;
  for (const match of matches) {
    if (match.koBracketSlot !== slot || match.awayTeamId === null) continue;
    const anchorIsHome = match.homeTeamId === anchorHomeId;
    const { home, away } = berlinMatchCount(match.boardPairings, boardCount);
    a += anchorIsHome ? home : away;
    b += anchorIsHome ? away : home;
  }
  return { a, b };
}

/**
 * The level matches of a chain's latest round in which neither team played:
 * every team match of the slot there is one neither team came to
 * (`teamMatchUnplayed` for both sides: no board played at the board, none
 * won by forfeit against a seated opponent; a 0–0 without boards). No
 * tiebreak match is paired for it; the arbiter decides (D4.4 for teams).
 */
export function teamUnplayedTiedSlots(
  tiedSlots: readonly number[],
  tailMatches: readonly {
    koBracketSlot: number | null;
    homeTeamId: string;
    awayTeamId: string | null;
    homeScore: number;
    awayScore: number;
    boardPairings: readonly TeamCreditBoard[];
  }[],
): Set<number> {
  const out = new Set<number>();
  for (const slot of tiedSlots) {
    const games = tailMatches.filter((m) => m.koBracketSlot === slot && m.awayTeamId !== null);
    if (
      games.length > 0 &&
      games.every((m) => teamMatchUnplayed(m, m.homeTeamId) && teamMatchUnplayed(m, m.awayTeamId!))
    ) {
      out.add(slot);
    }
  }
  return out;
}

/** One team match of a tiebreak sub-round: who is home, its game number, the boards to seat. */
export interface TeamTiebreakGame {
  slotNumber: number;
  /** Game within the tiebreak block (1-based): `TeamPairing.koMatchNumber`. */
  matchNumber: number;
  homeTeamId: string;
  awayTeamId: string;
  /**
   * Board settings for `buildMatchBoards`: null = the tournament's own (every
   * board); an Armageddon seats board 1 only, the home team White.
   */
  boards: { boardCount: 1; colorForHome: "WHITE"; allBoardsSameColor: false } | null;
}

/**
 * The team matches of a tiebreak sub-round for the level matches `tied`
 * (side A = the classical match's game-1 home team): rapid / blitz two
 * matches on every board, side A home in the first and away in the second;
 * Armageddon one game on board 1, side A home with White, side B Black with
 * draw odds (a level Armageddon goes to side B, as `advanceTeams` and the
 * ranking read it).
 */
export function teamTiebreakGames(
  tied: readonly { slotNumber: number; homeTeamId: string; awayTeamId: string }[],
  stage: KoTiebreakStage,
): TeamTiebreakGame[] {
  const games = gamesForStage(stage);
  const armageddon = stage === "ARMAGEDDON";
  return tied.flatMap((m) =>
    Array.from({ length: games }, (_, i) => {
      const aHome = i % 2 === 0;
      return {
        slotNumber: m.slotNumber,
        matchNumber: i + 1,
        homeTeamId: aHome ? m.homeTeamId : m.awayTeamId,
        awayTeamId: aHome ? m.awayTeamId : m.homeTeamId,
        boards: armageddon ? { boardCount: 1 as const, colorForHome: "WHITE" as const, allBoardsSameColor: false as const } : null,
      };
    }),
  );
}
