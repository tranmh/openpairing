/**
 * The shared shape of a team tournament import: what a team file importer
 * (today the SwissChess `.SWT` team files, `src/lib/parsers/swt/`) hands to
 * `persistTeamImportInput` (`./persist-team.ts`). Types only: the parser and
 * the writer both import it, neither imports the other.
 */
import type { GameResult, RoundStatus, TournamentStatus } from "@/generated/prisma/client";
import type { TournamentFormValues } from "@/lib/validations/tournament";
import type { TrfImportPlayer, TrfWarning } from "@/lib/trf/transform";

/** A team: its members as player pairing numbers, in board (roster) order. */
export interface TeamImportTeam {
  name: string;
  /** 1…n, the team's place in the file. Matches name teams by it. */
  startingRank: number;
  /** `TrfImportPlayer.pairingNumber`s; `TeamMember.boardNumber` = place in this list (1-based). */
  members: number[];
}

/** One board of a team match. A board without a black player is a bye board or a board won by forfeit. */
export interface TeamImportBoard {
  boardNumber: number;
  whitePairingNumber: number;
  blackPairingNumber: number | null;
  result: GameResult;
  /** The side the white player sits for (`BoardPairing.whiteIsHome`). */
  whiteIsHome: boolean;
}

export interface TeamImportMatch {
  /** `TeamImportTeam.startingRank` of the home team (the bye team of a bye). */
  homeTeam: number;
  /** `null`: a team bye. */
  awayTeam: number | null;
  /** In board order; a bye's boards are its seated members with the bye result. */
  boards: TeamImportBoard[];
}

export interface TeamImportRound {
  roundNumber: number;
  /** What the file shows; the writer derives the stored status with the app's team rule. */
  status: RoundStatus;
  /** In match order (`TeamPairing.matchNumber` = place in this list). */
  matches: TeamImportMatch[];
}

export interface TeamImportInput {
  /** `type` is a team type (SWISS_TEAM / RR_TEAM); `boardCount` and `colorForHome` set. */
  tournament: TournamentFormValues;
  /** `Tournament.allBoardsSameColor`: a column outside the tournament form, written by the import sink. */
  allBoardsSameColor: boolean;
  /** Pairing numbers 1…n; `startingRank` = pairing number. */
  players: TrfImportPlayer[];
  teams: TeamImportTeam[];
  rounds: TeamImportRound[];
  warnings: TrfWarning[];
  inferredStatus: TournamentStatus;
}
