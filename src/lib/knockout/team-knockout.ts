import { roundPoints, weightOf } from "@/lib/match-format/sections";
import type { KoBracketSlot, SlotWinner } from "./types";
import {
  generateBracketFromPlayerIds,
  generateKoRoundPairings,
  buildOpponentHistory,
  type OpponentHistory,
} from "./bracket";
import { seedByRating, seedRandomly, seedManually } from "./seeding";
import { advanceEntrants } from "./advancement";

// ─── Team Types ─────────────────────────────────────────

export interface KoTeam {
  teamId: string;
  avgRating: number;
  seed: number;
  /** BY_RATING tie-break: team name, like sortTeams(..., "rating_avg"). */
  name?: string;
}

export interface KoTeamMatch {
  slotNumber: number;
  homeTeamId: string;
  awayTeamId: string | null; // null = bye
  matchNumber: number; // game number within multi-game match
}

export interface KoTeamRound {
  matches: KoTeamMatch[];
}

// ─── Team Seeding ───────────────────────────────────────

export function seedTeams(
  teams: KoTeam[],
  method: "BY_RATING" | "RANDOM" | "MANUAL"
): KoTeam[] {
  const asPlayers = teams.map((t) => ({
    playerId: t.teamId,
    rating: t.avgRating,
    seed: t.seed,
  }));
  const nameOf = new Map(teams.map((t) => [t.teamId, t.name]));

  let seeded;
  switch (method) {
    case "BY_RATING":
      // Equal averages: team name (localeCompare), exactly as the team-list
      // sort "rating_avg" orders them — not DB order.
      seeded = seedByRating(asPlayers, (a, b) => {
        const na = nameOf.get(a.playerId);
        const nb = nameOf.get(b.playerId);
        return na !== undefined && nb !== undefined ? na.localeCompare(nb) : 0;
      });
      break;
    case "RANDOM":
      seeded = seedRandomly(asPlayers);
      break;
    case "MANUAL":
      seeded = seedManually(asPlayers);
      break;
  }

  const teamMap = new Map(teams.map((t) => [t.teamId, t]));
  return seeded.map((p) => {
    const orig = teamMap.get(p.playerId);
    if (!orig) throw new Error(`Team not found after seeding: ${p.playerId}`);
    return { ...orig, seed: p.seed };
  });
}

// ─── Team Bracket Generation ────────────────────────────

/**
 * Generate team bracket slots from seeded teams.
 * Uses the same bracket math as individual knockout.
 */
export function generateTeamBracket(seededTeams: KoTeam[]): KoBracketSlot[] {
  return generateBracketFromPlayerIds(seededTeams.map((t) => t.teamId));
}

/**
 * Build an {@link OpponentHistory} from prior team-vs-team encounters in
 * the same tournament. Bye rows (null `awayTeamId`) are skipped — only
 * real team encounters affect rematch balancing.
 *
 * The returned map reuses the {@link OpponentHistory} shape from the
 * individual-KO module: keys are unordered pairs of team IDs and values
 * are per-team HOME counts (the "white" count in the individual case).
 * `generateTeamKoRoundPairings` passes the same map through to
 * `generateKoRoundPairings`, which treats the IDs opaquely — so "more
 * whites" maps to "more home assignments" at the team level.
 *
 * Caller passes whatever subset of the tournament's team pairings is
 * relevant (typically: all completed team encounters up to but excluding
 * the round being generated). The function is pure and DB-agnostic.
 */
export function buildTeamOpponentHistory(
  priorTeamPairings: ReadonlyArray<{
    homeTeamId: string;
    awayTeamId: string | null;
  }>,
): OpponentHistory {
  // Reuse the individual-side helper by renaming home/away → white/black.
  // The semantics map cleanly because both the team and the individual
  // matches expose a binary "side A vs side B" with one ID per side, and
  // the rematch-balance heuristic is symmetric.
  return buildOpponentHistory(
    priorTeamPairings.map((tp) => ({
      whitePlayerId: tp.homeTeamId,
      blackPlayerId: tp.awayTeamId,
    })),
  );
}

/**
 * Generate team pairings for one K.O. round.
 * Converts bracket slots to team match format.
 *
 * Color/home assignment for game 1 of each match:
 *  1. If `opponentHistory` records prior team encounters between the two
 *     teams, "home" goes to whichever team has been AWAY more often
 *     against this specific opponent (i.e., balance the running
 *     home/away count).
 *  2. If history is balanced or empty, fall back to slot-based assignment
 *     (slot-A = home in game 1). This is identical to the pre-fix
 *     behavior when no history is provided.
 *
 * Within a multi-game match, games still alternate exactly as before —
 * the history only anchors which side is home in game 1.
 *
 * Follow-up to Bug 6b (individual KO). Team KO is single-elimination
 * only, so rematches only occur today via 3rd-place / consolation
 * rounds; wiring this through keeps team and individual KO symmetric
 * and defends against future bracket formats.
 *
 * Board-level color alternation within a team match (white/black per
 * board) is handled separately by `generateBoardPairings` in the API
 * caller and is unaffected by this map.
 *
 * @param gamesPerMatch Number of games per match (1 = single game).
 * @param opponentHistory Optional per-opponent home-count map.
 */
export function generateTeamKoRoundPairings(
  bracketSlots: KoBracketSlot[],
  gamesPerMatch: number,
  opponentHistory?: OpponentHistory,
): KoTeamRound {
  // Reuse the individual pairing logic (same structure)
  const individualRound = generateKoRoundPairings(
    bracketSlots,
    gamesPerMatch,
    opponentHistory,
  );

  const matches: KoTeamMatch[] = individualRound.matches.map((m) => ({
    slotNumber: m.slotNumber,
    homeTeamId: m.whitePlayerId,
    awayTeamId: m.blackPlayerId,
    matchNumber: m.matchNumber,
  }));

  return { matches };
}

// ─── Team Match Result ──────────────────────────────────

export interface KoTeamMatchResult {
  slotNumber: number;
  homeTeamId: string;
  awayTeamId: string;
  homeScore: number; // aggregate board points
  awayScore: number;
}

/**
 * One stored game of a team KO match, as persisted on `TeamPairing`.
 * Structurally compatible with Prisma `TeamPairing` rows.
 */
export interface TeamKoGameRow {
  koBracketSlot: number | null;
  koMatchNumber: number | null;
  homeTeamId: string;
  awayTeamId: string | null; // null = bye row
  homeScore: number;
  awayScore: number;
  /** The factor of the game's section; absent = 1. */
  gameWeight?: number | null;
}

/**
 * Aggregate per-game team pairing rows into one {@link KoTeamMatchResult}
 * per bracket slot.
 *
 * Multi-game team KO matches alternate home/away per game (see
 * {@link generateTeamKoRoundPairings}), so summing `homeScore` per slot
 * blindly attributes game-2's home score to game-1's home team. This
 * helper mirrors the individual-KO aggregation
 * (`aggregateAcrossTiebreakChain` / `aggregateMatchResults`):
 *
 * - The slot's identity anchor is the game with the LOWEST
 *   `koMatchNumber` (game 1) — never DB row order, which is unspecified.
 * - Every game's scores are reattributed to the anchor's home/away teams
 *   based on which team was home THAT game.
 * - Bye rows (`awayTeamId === null`) and rows without a bracket slot are
 *   skipped — the caller handles bye advancement separately.
 * - A `null` koMatchNumber is treated as game 1 (legacy single-game rows).
 *
 * Pure and DB-agnostic; output is sorted by `slotNumber`.
 */
export function aggregateTeamMatchResults(
  rows: ReadonlyArray<TeamKoGameRow>,
): KoTeamMatchResult[] {
  const games = rows
    .filter((r) => r.koBracketSlot !== null && r.awayTeamId !== null)
    .slice()
    .sort(
      (a, b) =>
        a.koBracketSlot! - b.koBracketSlot! ||
        (a.koMatchNumber ?? 1) - (b.koMatchNumber ?? 1),
    );

  const bySlot = new Map<number, KoTeamMatchResult>();
  for (const game of games) {
    const slot = game.koBracketSlot!;
    const existing = bySlot.get(slot);
    if (!existing) {
      // First game of the slot in (slot, matchNumber) order = the anchor.
      bySlot.set(slot, {
        slotNumber: slot,
        homeTeamId: game.homeTeamId,
        awayTeamId: game.awayTeamId!,
        homeScore: game.homeScore * weightOf(game),
        awayScore: game.awayScore * weightOf(game),
      });
      continue;
    }
    // Reattribute by who was home THIS game (colors alternate per game).
    const anchorHomeIsHomeThisGame = game.homeTeamId === existing.homeTeamId;
    const [anchorPoints, otherPoints] = anchorHomeIsHomeThisGame
      ? [game.homeScore, game.awayScore]
      : [game.awayScore, game.homeScore];
    existing.homeScore = roundPoints(existing.homeScore + anchorPoints * weightOf(game));
    existing.awayScore = roundPoints(existing.awayScore + otherPoints * weightOf(game));
  }

  // Map insertion happened in ascending slot order, but sort explicitly for
  // a deterministic contract.
  return Array.from(bySlot.values()).sort((a, b) => a.slotNumber - b.slotNumber);
}

interface AdvanceTeamsOptions {
  /**
   * When true, the round being aggregated is an Armageddon team tiebreak
   * (typically only the top board plays). Drawn matches count as away-team
   * wins (draw odds for the away/black side).
   */
  armageddon?: boolean;
}

/**
 * Determine team winners from match results.
 *
 * Tied matches go into `tiedMatches` rather than being silently awarded
 * to the away team. Armageddon mode treats drawn matches as decisive
 * away-team wins.
 */
export function advanceTeams(
  matchResults: KoTeamMatchResult[],
  opts: AdvanceTeamsOptions = {},
): {
  winners: string[];
  losers: string[];
  /**
   * Winners paired with the bracket slot they won. Manual resolutions are
   * appended to the flat `winners` array AFTER the decisive ones, so
   * consumers needing slot attribution must use this, never zip
   * `winners[i]` positionally against the match-result order.
   */
  winnersBySlot: SlotWinner[];
  nextSlots: KoBracketSlot[];
  tiedMatches: KoTeamMatchResult[];
} {
  return advanceEntrants(
    matchResults,
    (m) => ({ slotNumber: m.slotNumber, aId: m.homeTeamId, aScore: m.homeScore, bId: m.awayTeamId, bScore: m.awayScore }),
    opts,
  );
}
