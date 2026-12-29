/**
 * The round the withdraw dialog of a league division pre-selects
 * (docs/plans/team-leagues.md, Phase 2b, finding P7; review finding 2): the
 * last round in which the team has a decided match. A league's rounds
 * complete out of order (a postponed match), so the latest completed round of
 * the division is not the moment the team withdrew; the team's own last
 * result is. Only a suggestion: the director confirms it or names another
 * round (or none — the inference from the last appearance).
 *
 * Pure.
 */
import { isMatchDecided } from "./match-decided";

export interface WithdrawalRoundMatch {
  roundNumber: number;
  /** The round's status (`isMatchDecided`: a forfeit-only match counts once its round is completed). */
  roundStatus: string;
  homeTeamId: string;
  awayTeamId: string | null;
  boardPairings: readonly { result: string; blackPlayerId: string | null }[];
  /** The match report's status (`reportDecidesMatch`). */
  reportStatus?: string | null;
}

/** Per team: the last round with a decided match against another team (0 = none). */
export function lastDecidedRoundByTeam(matches: readonly WithdrawalRoundMatch[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const m of matches) {
    if (m.awayTeamId === null || !isMatchDecided(m, m.roundStatus)) continue;
    for (const id of [m.homeTeamId, m.awayTeamId]) {
      if ((out.get(id) ?? 0) < m.roundNumber) out.set(id, m.roundNumber);
    }
  }
  return out;
}
