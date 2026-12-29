import type {
  GameResult,
  PairingsAccordingTo,
  SortingDisplay,
  TiebreakType,
} from "@/generated/prisma/client";

export interface TeamData {
  id: string;
  name: string;
  shortName: string | null;
  startingRank: number;
  averageRating: number;
  /**
   * Withdrawn from the tournament (Team.active = false): kept, marked. Keeps
   * every match it came to and the byes before the withdrawal; a bye / match
   * not come to after it credits nothing (`tiebreak/withdrawal.ts`).
   */
  withdrawn?: boolean;
}

export interface TeamRoundData {
  roundNumber: number;
  /**
   * Written with a whole schedule (team round robin), so a withdrawn team has
   * rows after the withdrawal (`isScheduledRound`). Also the pre-determined
   * pairings of FIDE C.07 art. 15.2 (`team-unplayed-rounds.ts`). Absent =
   * paired on its own.
   */
  scheduled?: boolean;
  /**
   * A league round robin's round not completed yet (Phase 3, part C;
   * `playedRoundsOf`): the teams whose match is still open and was left out.
   * Such a team is absent from the round because its match waits for its new
   * date — no bye, no unplayed round (review finding 4).
   */
  openTeamIds?: ReadonlySet<string>;
  teamPairings: TeamPairingData[];
}

export interface TeamPairingData {
  homeTeamId: string;
  awayTeamId: string | null;
  homeScore: number;
  awayScore: number;
  /** League WTO port, phase 5 (SVW WTO § 8 (2) S. 6): scored lost by forfeit by a team's withdrawal. */
  withdrawalForfeit?: boolean;
  boardPairings: {
    boardNumber: number;
    whitePlayerId: string;
    blackPlayerId: string | null;
    result: GameResult;
    /** The played result when an official score overrides it (`result` is then the official one); SVW § 15 (6). */
    playedResult?: GameResult;
    /** `BoardPairing.whiteIsHome` (the side white sits for); absent / null: unknown. */
    whiteIsHome?: boolean | null;
  }[];
}

export interface TeamTournamentSettings {
  pairingsAccordingTo: PairingsAccordingTo;
  sortingDisplay: SortingDisplay;
  pointsForBye: number;
  matchPointsForBye: number;
  boardCount: number;
  /**
   * A league division's scoring (docs/plans/team-leagues.md, Phase 2b):
   * match points per outcome, the "buli" mode (`TeamScoringSettings`,
   * src/lib/team/bye-points.ts). Absent / null: the scoring system's values.
   */
  leagueMatchPointsWin?: number | null;
  leagueMatchPointsDraw?: number | null;
  leagueMatchPointsLoss?: number | null;
  leagueMatchPointsForfeitLoss?: number | null;
  leagueOutcomeHalfBoards?: boolean | null;
}

export interface TeamOpponentResult {
  opponentId: string;
  matchPoints: number;
  gamePoints: number;
  roundNumber: number;
}

export interface TeamContext {
  teams: Map<string, TeamData>;
  rounds: TeamRoundData[];
  teamMatchPoints: Map<string, number>;
  teamGamePoints: Map<string, number>;
  teamOpponents: Map<string, TeamOpponentResult[]>;
  tournament: TeamTournamentSettings;
  /**
   * Withdrawn team → last round whose bye / match not come to counts
   * (`tiebreak/withdrawal.ts`). Absent in hand-built contexts: everything counts.
   */
  creditCutoffs?: ReadonlyMap<string, number>;
  /**
   * Team → the rounds whose match was struck (the struck team's and its
   * opponents', `struckTeamIds` of `buildTeamContext`): no round of theirs —
   * not an unplayed one — for the unplayed-rounds rule of Buchholz / SB.
   */
  struckRounds?: ReadonlyMap<string, ReadonlySet<number>>;
  /**
   * Changes of a team's own totals the ranking applies (docs/plans/team-leagues.md,
   * Phase 2b): point deductions (`TeamPenalty`) and the board points of the
   * SVW § 15 (6) deduction, as negative deltas. Read by the row's totals and
   * TEAM_MATCH_POINTS / TEAM_GAME_POINTS — not by the opponents' Buchholz /
   * Sonneborn-Berger (a deduction is the team's, not its results').
   */
  totalsAdjustment?: ReadonlyMap<string, { matchPoints: number; gamePoints: number }>;
}

export type TeamTiebreakFn = (
  ctx: TeamContext,
  teamId: string,
  params?: Record<string, unknown>,
) => number;

export interface TeamStandingsRow {
  rank: number;
  teamId: string;
  name: string;
  shortName: string | null;
  averageRating: number;
  startingRank: number;
  matchPoints: number;
  gamePoints: number;
  tiebreaks: { type: TiebreakType; value: number }[];
  /** Withdrawn from the tournament (Team.active = false). */
  withdrawn?: boolean;
  /** Point deductions taken off its totals (`TeamPenalty`, summed; Phase 2b): shown as a footnote. */
  penalty?: { matchPoints: number; boardPoints: number };
  /** Board points deducted by the SVW § 15 (6) rule (final table only): shown as a footnote. */
  forfeitDeduction?: number;
  /**
   * League WTO port, phase 5 (SVW WTO § 8 (2)): a withdrawn team's treatment —
   * its matches struck, or its unfinished matches scored lost by forfeit.
   * Shown as a footnote; absent for every other row.
   */
  withdrawal?: "STRUCK" | "FORFEIT_REST";
}

export interface TeamStandingsResult {
  rows: TeamStandingsRow[];
  tiebreakColumns: { type: TiebreakType; abbreviation: string }[];
  /**
   * Team leagues, Phase 5 review M1: the captain reports awaiting approval
   * among the table's matches — `unconfirmed` counted (marked by the table's
   * footnote), `held` left out (a public table of a division that does not
   * release results before approval). Absent when both are 0.
   */
  reportCounts?: { unconfirmed: number; held: number };
  /**
   * The withdrawn teams whose matches the table strikes (`loadStruckTeamIds`;
   * final review: the dashboard's board performance leaves the same matches
   * out). Absent when none is.
   */
  struckTeamIds?: string[];
}
