/**
 * League mode (docs/plans/team-leagues.md, Phase 4): a team division whose
 * boards come from the two lineups of each match, not from the first active
 * members of a team. Pure: the generators ask it of the tournament row they
 * already hold, so a tournament not in league mode reads nothing more.
 *
 * In league mode a generated (or hand-made) team match is written without
 * board rows — its boards are built when both lineups are in
 * (src/lib/league/lineup-apply.ts) — and a team bye scores its board points
 * without board rows (nobody is seated on a bye). A team counts as a field
 * entrant while it is not withdrawn: it fields its players match by match.
 */
import type { MatchBoards } from "@/lib/pairing/team-board-generator";
import { isLeagueDivisionType } from "@/lib/tournament-types";

/** Whether a division builds its boards from lineups (the three team types, the switch on). */
export function isLineupDivision(t: { type: string; leagueLineups?: boolean | null }): boolean {
  return t.leagueLineups === true && isLeagueDivisionType(t.type);
}

/** The boards of a league match at generation: none yet, nothing scored. */
export function pendingLineupBoards(): MatchBoards {
  return { boards: [], homeScore: 0, awayScore: 0, shortHome: 0, shortAway: 0 };
}
