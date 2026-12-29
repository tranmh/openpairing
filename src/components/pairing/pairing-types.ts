/**
 * Shapes and small pure helpers shared by the dashboard pairing views
 * (`PairingsView` and its pieces, `TeamPairingsView`, and `KnockoutView`
 * through round-api.ts).
 */

export interface RoundSummary {
  id: string;
  roundNumber: number;
  status: string;
  /** ISO timestamp of when the round was paired (Round.createdAt). */
  createdAt?: string;
  /** The system that paired the round (Round.pairingSystem); null for rounds paired before it was recorded. */
  pairingSystem?: string | null;
}

export interface PlayerInfo {
  id: string;
  name: string;
  ratingNational: number;
  ratingInternational: number;
  startingRank: number;
}

export interface PairingData {
  id: string;
  boardNumber: number;
  result: string;
  whitePlayer: PlayerInfo;
  blackPlayer: PlayerInfo | null;
  chess960Sp?: number | null;
  /** Placed by hand in the pairing editor (or a round made by hand). */
  isManual?: boolean;
  /** Matched broadcast game (live badge). */
  broadcastGame?: { id: string; status: string } | null;
  /** The online game (online play): a started one locks the game in the editor. */
  onlineGame?: { status: string } | null;
}

export interface RoundData {
  id: string;
  roundNumber: number;
  status: string;
  createdAt?: string;
  chess960Sp?: number | null;
  pairings: PairingData[];
  /**
   * playerId → points taken INTO this round (standings after round n-1).
   * Only the round GET carries it; the view keeps it per round in
   * `scoresByRound` so mutation responses without it never wipe it.
   */
  scoresBefore?: Record<string, number>;
}

// --- TeamPairingsView's rounds (the round GET of a team tournament) ---

export interface BoardPairingData {
  id: string;
  boardNumber: number;
  result: string;
  whitePlayer: PlayerInfo;
  blackPlayer: PlayerInfo | null;
  /** The side white sat for when the board was seated (`BoardPairing.whiteIsHome`). */
  whiteIsHome?: boolean | null;
  chess960Sp?: number | null;
  /** Matched broadcast game (live badge). */
  broadcastGame?: { id: string; status: string } | null;
  /** The online game (online play): a started one locks the game in the editor. */
  onlineGame?: { status: string } | null;
  /** Team leagues, Phase 5: the director's official score of the board (null: the played result counts). */
  officialResult?: string | null;
}

export interface TeamMemberInfo {
  boardNumber: number;
  player: PlayerInfo;
}

export interface TeamInfo {
  id: string;
  name: string;
  shortName: string | null;
  members?: TeamMemberInfo[];
}

export interface TeamPairingData {
  id: string;
  homeScore: number;
  awayScore: number;
  homeTeam: TeamInfo;
  awayTeam: TeamInfo | null;
  boardPairings: BoardPairingData[];
  /** Knockout rounds: the match's bracket slot and game number. */
  koBracketSlot?: number | null;
  koMatchNumber?: number | null;
  /** Team leagues, Phase 5: the match report's status (OPEN … APPROVED). */
  reportStatus?: string;
  /** A captain's entry after the division's entry window. */
  reportLate?: boolean;
}

export interface TeamRoundData {
  id: string;
  roundNumber: number;
  status: string;
  chess960Sp?: number | null;
  /** A knockout tiebreak sub-round (RAPID / BLITZ / ARMAGEDDON); null / absent otherwise. */
  koTiebreakStage?: string | null;
  teamPairings: TeamPairingData[];
  /**
   * teamId -> match points taken INTO this round. Only the round GET carries
   * it (none for KO brackets); kept per round in `teamScoresByRound`.
   */
  teamScoresBefore?: Record<string, number>;
}

/** Chess960 config of a tournament; null/undefined when it is classical. */
export type Chess960Config = { mode: "TOURNAMENT" | "ROUND" | "GAME"; tournamentSp: number | null };

export function getDisplayRating(player: PlayerInfo, sortingDisplay: string): number {
  switch (sortingDisplay) {
    case "NATIONAL_RATING":
    case "NATIONAL_RATING_ONLY":
      return player.ratingNational;
    case "INTERNATIONAL_RATING":
    case "INTERNATIONAL_RATING_ONLY":
      return player.ratingInternational;
    case "INT_THEN_NAT_RATING":
      return player.ratingInternational > 0
        ? player.ratingInternational
        : player.ratingNational;
    case "NAT_THEN_INT_RATING":
      return player.ratingNational > 0
        ? player.ratingNational
        : player.ratingInternational;
    case "RATING_MAX":
      return Math.max(player.ratingNational, player.ratingInternational);
    default:
      return player.ratingNational;
  }
}

/**
 * Format a round's `createdAt` (ISO string) into a locale-aware HH:MM clock
 * time for the "paired at …" label. Returns null when there is no timestamp
 * (e.g. summaries that predate the field), so callers can skip rendering.
 * Pure and unit-testable; the optional `locales` arg makes tests deterministic.
 */
export function formatPairedTime(
  createdAt: string | undefined,
  locales?: string | string[]
): string | null {
  if (!createdAt) return null;
  const d = new Date(createdAt);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleTimeString(locales ?? [], {
    hour: "2-digit",
    minute: "2-digit",
  });
}
