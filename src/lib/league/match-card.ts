/**
 * The public match card of a league match (docs/plans/team-leagues.md,
 * Phase 6): both teams, date, venue, the boards with players, ratings,
 * colours and results, the match score, forfeits, the club remark — as a
 * visitor may see them.
 *
 * - Results follow the one rule `reportVisibility` (match-decided.ts): a
 *   captain result the division does not release before approval is held
 *   back (no score, every board open — `hideHeldResults`), with release
 *   shown and marked "unconfirmed"; a board scored with the director's
 *   official score is marked "official" (`boardHasOfficialScore`) and the
 *   match score is the effective one.
 * - Lineups (league mode, `isLineupDivision`) are public only once the match
 *   has both (its boards are built from the two lineups, Phase 4) and then
 *   per the division's `leagueReleaseLineups`: on — as soon as both are in;
 *   off — once a result of the match is public (the names come with the
 *   result, as a match report publishes them). Outside league mode the
 *   boards are the team rosters seated at generation and are shown as the
 *   public pairings show them.
 * - Names, titles and ratings only; never an e-mail, birth date, identity
 *   key, the director's note or who reported.
 *
 * Pure: the loader is `match-card-load.ts`.
 */
import type { GameResult } from "@/generated/prisma/client";
import { getScoreForBlack, getScoreForWhite } from "@/lib/tiebreak/score";
import { boardScoringResult } from "@/lib/pairing/team-score";
import { reportVisibility, type ResultView } from "./match-decided";
import { boardHasOfficialScore, matchLineupsPublic } from "./report-display";
import type { MatchFactsJson } from "./match-facts";

export interface CardPlayer {
  playerId: string;
  name: string;
  title: string | null;
  rating: number;
}

export interface CardBoardInput {
  boardNumber: number;
  result: GameResult;
  officialResult: GameResult | null;
  /** The home team's player has White. */
  homeWhite: boolean;
  white: CardPlayer;
  black: CardPlayer | null;
}

export interface CardBoard {
  board: number;
  /** null: an empty seat (or the names are not public yet). */
  home: CardPlayer | null;
  away: CardPlayer | null;
  homeColor: "white" | "black";
  /** The result as played (white's view); null: held back or not public. */
  result: GameResult | null;
  /** The director's official score, when it differs from the result played. */
  officialResult: GameResult | null;
  /** The points each side scores with the effective result; null when the result is not shown. */
  homePoints: number | null;
  awayPoints: number | null;
  forfeit: boolean;
}

export interface MatchCardInput {
  id: string;
  roundNumber: number;
  home: { id: string; name: string; clubId: string | null; clubName: string | null };
  away: { id: string; name: string; clubId: string | null; clubName: string | null } | null;
  homeScore: number;
  awayScore: number;
  reportStatus: string | null;
  boards: CardBoardInput[];
  /** League mode: the boards come from the two lineups. */
  lineupDivision: boolean;
  releaseLineups: boolean;
  facts: MatchFactsJson;
  /** The match is decided (`isMatchDecided`). */
  decided: boolean;
  /** League WTO port, phase 5: a struck team's match (SVW WTO § 8 (2)) — not played, counted for nobody. */
  struck?: boolean;
  /** League WTO port, phase 5: scored lost by forfeit by a team's withdrawal (§ 8 (2) S. 6). */
  withdrawalForfeit?: boolean;
}

export interface MatchCard {
  id: string;
  roundNumber: number;
  home: MatchCardInput["home"];
  away: MatchCardInput["away"];
  homeScore: number | null;
  awayScore: number | null;
  decided: boolean;
  /** "unconfirmed": a captain result shown before approval; "held": not public yet. */
  report: "unconfirmed" | "held" | null;
  official: boolean;
  /** The board names are public (see the module comment). */
  lineupsPublic: boolean;
  boards: CardBoard[];
  facts: MatchFactsJson;
  /** Struck (SVW WTO § 8 (2) S. 4): shown as struck, not "to play". */
  struck?: true;
  /** Scored lost by forfeit by a withdrawal (§ 8 (2) S. 6). */
  withdrawalForfeit?: true;
}

const FORFEITS: ReadonlySet<string> = new Set(["WHITE_WIN_FORFEIT", "BLACK_WIN_FORFEIT", "DOUBLE_FORFEIT", "DRAW_FORFEIT"]);

/** Whether a board's result is public and known (not open, not held). */
function hasResult(b: { result: GameResult }): boolean {
  return b.result !== "NOT_PLAYED";
}

/** The public match card. */
export function buildMatchCard(m: MatchCardInput, view: ResultView): MatchCard {
  const visibility = m.away ? reportVisibility(m.reportStatus, view) : "shown";
  const held = visibility === "held";
  const lineupsPublic = matchLineupsPublic({ lineupDivision: m.lineupDivision, releaseLineups: m.releaseLineups, boards: m.boards, held });
  const boards: CardBoard[] = m.boards.map((b) => {
    const homePlayer = b.homeWhite ? b.white : b.black;
    const awayPlayer = b.homeWhite ? b.black : b.white;
    const shown = !held && hasResult(b);
    const eff = boardScoringResult(b);
    const whitePts = getScoreForWhite(eff);
    const blackPts = b.black ? getScoreForBlack(eff) : 0;
    return {
      board: b.boardNumber,
      home: lineupsPublic ? homePlayer : null,
      away: lineupsPublic ? awayPlayer : null,
      homeColor: b.homeWhite ? "white" : "black",
      result: shown ? b.result : null,
      officialResult: shown && boardHasOfficialScore(b) ? b.officialResult : null,
      homePoints: shown ? (b.homeWhite ? whitePts : blackPts) : null,
      awayPoints: shown ? (b.homeWhite ? blackPts : whitePts) : null,
      forfeit: shown && (FORFEITS.has(eff) || b.black === null),
    };
  });
  return {
    id: m.id,
    roundNumber: m.roundNumber,
    home: m.home,
    away: m.away,
    homeScore: held ? null : m.homeScore,
    awayScore: held ? null : m.awayScore,
    decided: held ? false : m.decided,
    report: visibility === "shown" ? null : visibility,
    official: !held && m.boards.some(boardHasOfficialScore),
    lineupsPublic,
    boards,
    facts: m.facts,
    ...(m.struck ? { struck: true as const } : {}),
    ...(m.withdrawalForfeit ? { withdrawalForfeit: true as const } : {}),
  };
}
