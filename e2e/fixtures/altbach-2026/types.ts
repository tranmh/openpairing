/**
 * Shape of the pseudonymized Altbach 2026 fixtures (`*.json` next to this
 * file), decoded from the SwissChess `.SWT` files of one real tournament day
 * by `scripts/decode-swt.ts`. See README.md.
 */

/** Result of a game, named exactly like Prisma's `GameResult` enum. */
export type AltbachGameResult =
  | "WHITE_WIN"
  | "BLACK_WIN"
  | "DRAW"
  | "WHITE_WIN_FORFEIT"
  | "BLACK_WIN_FORFEIT"
  | "DOUBLE_FORFEIT"
  | "DRAW_FORFEIT";

/** Bye result, named exactly like Prisma's `GameResult` enum. */
export type AltbachByeResult = "BYE" | "HALF_POINT_BYE" | "ZERO_POINT_BYE";

export type AltbachTournamentType = "SWISS" | "WAM";

export type AltbachTournamentId =
  | "wam"
  | "wjpt-u08"
  | "wjpt-u10"
  | "wjpt-u12"
  | "ssgt-kl1-2"
  | "ssgt-kl3-7";

export interface AltbachPlayer {
  /** Pseudonym, unique within a tournament ("A017"). The same person carries the same key in every tournament. */
  key: string;
  /** Pseudonymous person id ("P017"), shared by every row of the same real person across tournaments. */
  personKey: string;
  /** `"Player A017"` — the app's single name field. */
  name: string;
  firstName: string;
  lastName: string;
  /** Starting number in the source file (SwissChess sorts by rating; the bye dummy is dropped). */
  startingRank: number;
  /** National rating (DWZ), null when unrated. */
  dwz: number | null;
  /** FIDE rating (Elo), null when unrated. */
  elo: number | null;
  /** Pseudonymized club ("Club 03"), null when empty. */
  club: string | null;
  /** Federation code as in the source ("GER"), null when empty. */
  federation: string | null;
  birthYear: number | null;
  sex: "M" | "W" | null;
  /** Category as in the source ("Kl 3/4"), null when empty. */
  category: string | null;
  /** WAM only: the app's group letter (source group 1 → "A", … 23 → "W"). */
  group?: string;
  /** WAM only: the source group number (1-23). */
  groupNumber?: number;
  /** Withdrawn after this round (last round with a card); absent from every later round. */
  withdrawnAfterRound?: number;
}

export interface AltbachGame {
  /** Board number as recorded (WAM: board within the group). */
  board: number;
  /** Player keys. */
  white: string;
  black: string;
  result: AltbachGameResult;
  /** WAM only: group letter of both players. */
  group?: string;
}

export interface AltbachBye {
  player: string;
  result: AltbachByeResult;
}

export interface AltbachRound {
  number: number;
  games: AltbachGame[];
  /** Points without a game against the bye dummy ("spielfrei"). */
  byes: AltbachBye[];
  /** Players not paired in this round (withdrawn ones from the round after their withdrawal). */
  absent: string[];
}

export interface AltbachTournament {
  id: AltbachTournamentId;
  name: string;
  type: AltbachTournamentType;
  /** ISO date of the day. */
  date: string;
  /** Planned rounds (WAM: rounds per group). */
  roundCount: number;
  /** Time-control text as recorded by SwissChess. */
  timeControl: string;
  /** WAM only: group letters in order. */
  groups?: string[];
  players: AltbachPlayer[];
  rounds: AltbachRound[];
}

export interface AltbachWithdrawal {
  player: string;
  afterRound: number;
}

export interface AltbachForfeit {
  round: number;
  white: string;
  black: string;
  result: AltbachGameResult;
}

export interface AltbachExpectation {
  playerCount: number;
  /** Players not withdrawn at the end. */
  activeAtEnd: number;
  roundCount: number;
  /** WAM only: number of groups and players per group. */
  groupCount?: number;
  groupSize?: number;
  /** Games with a board (forfeits included, byes excluded). */
  games: number;
  /** Sum of all final scores (= games + full-point byes, no half-point byes in this data). */
  totalPoints: number;
  /** Final score per player key. */
  scores: Record<string, number>;
  withdrawals: AltbachWithdrawal[];
  /** Round number → player keys with a bye. */
  byesPerRound: Record<string, string[]>;
  forfeits: AltbachForfeit[];
}

export type AltbachExpectations = Record<AltbachTournamentId, AltbachExpectation> & {
  /** Person keys that appear in more than one tournament, with the tournaments. */
  sharedPersons: { personKey: string; key: string; tournaments: AltbachTournamentId[] }[];
};
