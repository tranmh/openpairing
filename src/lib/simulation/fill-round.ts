/**
 * Turns a round's games as the database holds them into the input of
 * `fillRandomResults` (docs/plans/arbiter-flexibility.md, Phase 6). Pure.
 *
 * Knockout matches are grouped exactly as the round-status rule and the
 * advancement group them: individual games by `koBracketSlot` (else the
 * board), anchored on game 1 (lowest `koMatchNumber`); team boards by the
 * match's `koBracketSlot` (else the team pairing), side A = the home team of
 * game 1, each board's orientation from the team its white player belongs to.
 */
import type { GameResult } from "@/generated/prisma/client";
import { boardWhiteIsHome } from "@/lib/pairing/team-score";
import type { RandomGame } from "./random-results";

export interface RatedPlayer {
  ratingNational: number;
  ratingInternational: number;
  ratingNationalAtStart: number | null;
  ratingInternationalAtStart: number | null;
}

/** The rating the simulation uses: the higher of the start (else current) ratings. */
export function simulationRating(p: RatedPlayer | null | undefined): number {
  if (!p) return 0;
  return Math.max(
    p.ratingNationalAtStart ?? p.ratingNational ?? 0,
    p.ratingInternationalAtStart ?? p.ratingInternational ?? 0,
  );
}

export type { RoundSystemShape as RoundShape } from "@/lib/results/round-system";
/**
 * A round of a bracket: its matches must produce a winner. The round's own
 * system decides (shared with the round-status rule, `round-system.ts`).
 */
export { isBracketRound } from "@/lib/results/round-system";

export interface IndividualGameRow {
  id: string;
  boardNumber: number;
  result: GameResult;
  koBracketSlot: number | null;
  koMatchNumber: number | null;
  whitePlayerId: string;
  blackPlayerId: string | null;
  whitePlayer: RatedPlayer | null;
  blackPlayer: RatedPlayer | null;
}

const byGameOrder = <T extends { boardNumber: number; koMatchNumber: number | null; id: string }>(a: T, b: T) =>
  a.boardNumber - b.boardNumber || (a.koMatchNumber ?? 1) - (b.koMatchNumber ?? 1) || a.id.localeCompare(b.id);

export function individualRandomGames(rows: readonly IndividualGameRow[], bracket: boolean): RandomGame[] {
  const sorted = [...rows].sort(byGameOrder);
  const anchorWhite = new Map<number, string>();
  if (bracket) {
    for (const g of [...sorted].sort((a, b) => (a.koMatchNumber ?? 1) - (b.koMatchNumber ?? 1))) {
      const slot = g.koBracketSlot ?? g.boardNumber;
      if (!anchorWhite.has(slot)) anchorWhite.set(slot, g.whitePlayerId);
    }
  }
  return sorted.map((g) => {
    const slot = g.koBracketSlot ?? g.boardNumber;
    return {
      id: g.id,
      whiteRating: simulationRating(g.whitePlayer),
      blackRating: simulationRating(g.blackPlayer),
      result: g.result,
      hasBlack: g.blackPlayerId !== null,
      ...(bracket ? { match: { key: `slot:${slot}`, aIsWhite: anchorWhite.get(slot) === g.whitePlayerId } } : {}),
    };
  });
}

export interface TeamMatchRow {
  id: string;
  koBracketSlot: number | null;
  koMatchNumber: number | null;
  homeTeamId: string;
  awayTeamId: string | null;
  homeTeam: { members: readonly { playerId: string }[] };
  awayTeam: { members: readonly { playerId: string }[] } | null;
  boardPairings: readonly {
    id: string;
    boardNumber: number;
    result: GameResult;
    whitePlayerId: string;
    blackPlayerId: string | null;
    /** The side white sat for when the board was seated (`BoardPairing.whiteIsHome`). */
    whiteIsHome?: boolean | null;
    whitePlayer: RatedPlayer | null;
    blackPlayer: RatedPlayer | null;
  }[];
}

export function teamRandomGames(matches: readonly TeamMatchRow[], bracket: boolean): RandomGame[] {
  const sorted = [...matches].sort(
    (a, b) =>
      (a.koBracketSlot ?? 0) - (b.koBracketSlot ?? 0) ||
      (a.koMatchNumber ?? 1) - (b.koMatchNumber ?? 1) ||
      a.id.localeCompare(b.id),
  );
  const keyOf = (m: TeamMatchRow) => (m.koBracketSlot != null ? `slot:${m.koBracketSlot}` : `tp:${m.id}`);
  // Side A of a match: the home team of its first game.
  const anchorHome = new Map<string, string>();
  for (const m of sorted) if (!anchorHome.has(keyOf(m))) anchorHome.set(keyOf(m), m.homeTeamId);

  const games: RandomGame[] = [];
  for (const m of sorted) {
    const home = new Set(m.homeTeam.members.map((mem) => mem.playerId));
    const away = new Set(m.awayTeamId && m.awayTeam ? m.awayTeam.members.map((mem) => mem.playerId) : []);
    const sideA = anchorHome.get(keyOf(m));
    const homeIsA = m.homeTeamId === sideA;
    for (const b of [...m.boardPairings].sort((x, y) => x.boardNumber - y.boardNumber)) {
      // The white player's team, as the match score (`calculateTeamMatchScore`)
      // counts it: the side recorded on the board, else the rosters.
      const whiteIsHome = boardWhiteIsHome(b, home, away);
      games.push({
        id: b.id,
        whiteRating: simulationRating(b.whitePlayer),
        blackRating: simulationRating(b.blackPlayer),
        result: b.result,
        hasBlack: b.blackPlayerId !== null,
        ...(bracket && m.awayTeamId ? { match: { key: keyOf(m), aIsWhite: whiteIsHome === homeIsA } } : {}),
      });
    }
  }
  return games;
}
