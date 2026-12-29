import type { PairingControls } from "./types";

interface TournamentConfig {
  accelerationType: string;
  initialColor: string;
  clubProtection: boolean;
  /** Round cutoff for Vereinsschutz. NULL = no cutoff (today's behavior). */
  clubProtectionUntilRound?: number | null;
  /** Score release threshold for Vereinsschutz. NULL = never release. */
  clubProtectionMinScore?: number | null;
  rounds: number;
  pairingAlgorithm?: string;
}

interface PlayerWithClub {
  id: string;
  clubNumber: number | null;
}

interface ForbiddenPairRow {
  player1Id: string;
  player2Id: string;
}

/**
 * Build pairing controls from tournament config, player data, and forbidden pairs.
 * Always carries totalRounds (TRF XXR) when the tournament has a round count;
 * returns undefined only when nothing at all is active.
 *
 * Vereinsschutz threshold semantics (TournamentConfig.clubProtection* fields):
 *   - Both thresholds NULL ⇒ today's behavior (all rounds, every player).
 *   - currentRound > clubProtectionUntilRound ⇒ release everyone for this
 *     round; no club groups are emitted.
 *   - playerScore >= clubProtectionMinScore ⇒ that player is released and
 *     omitted from the club groups passed to bbpPairings.
 *   - Either condition suffices (logical OR).
 *
 * @param currentRound  Round being paired (1-based). Optional for backward
 *                     compat — when omitted, thresholds are ignored.
 * @param playerScores  Map of player ID → cumulative score after the last
 *                     completed round. Optional; defaults to empty (no
 *                     player meets a score threshold).
 */
export function buildPairingControls(
  tournament: TournamentConfig,
  players: PlayerWithClub[],
  forbiddenPairs: ForbiddenPairRow[],
  currentRound?: number,
  playerScores?: Map<string, number>
): PairingControls | undefined {
  const controls: PairingControls = {};
  let hasControls = false;

  // Total rounds — always propagated so the TRF XXR field carries the real
  // tournament length. bbpPairings/JaVaFo apply FIDE C.04 last-round-only
  // exceptions (topscorer colour/score-group relaxations) whenever the round
  // being paired equals XXR, so falling back to the current round would turn
  // every round into a "last round".
  if (tournament.rounds > 0) {
    controls.totalRounds = tournament.rounds;
    hasControls = true;
  }

  // Initial color
  if (tournament.initialColor === "WHITE") {
    controls.initialColor = "W";
    hasControls = true;
  } else if (tournament.initialColor === "BLACK") {
    controls.initialColor = "B";
    hasControls = true;
  }

  // Baku acceleration
  if (tournament.accelerationType === "BAKU") {
    controls.accelerationType = "BAKU";
    hasControls = true;
  } else if (tournament.accelerationType === "STANDARD") {
    // Standard (classical/Haley) acceleration: top half gets +1 virtual
    // game point in rounds 1–2.
    controls.accelerationType = "STANDARD";
    hasControls = true;
  }

  // Manual forbidden pairs
  if (forbiddenPairs.length > 0) {
    controls.forbiddenPairs = forbiddenPairs.map((fp) => [
      fp.player1Id,
      fp.player2Id,
    ]);
    hasControls = true;
  }

  // Club protection: group players by clubNumber, honouring thresholds.
  if (tournament.clubProtection) {
    const untilRound = tournament.clubProtectionUntilRound ?? null;
    const minScore = tournament.clubProtectionMinScore ?? null;

    // Round-cutoff dominates: if currentRound is past the cutoff, every
    // player is released and we emit nothing.
    const pastRoundCutoff =
      untilRound != null &&
      currentRound != null &&
      currentRound > untilRound;

    // Compute the set of released player IDs. Past the round cutoff,
    // everyone is released; otherwise only those with score >= minScore.
    const released = new Set<string>();
    if (pastRoundCutoff) {
      for (const p of players) released.add(p.id);
    } else if (minScore != null && playerScores) {
      for (const p of players) {
        const s = playerScores.get(p.id);
        if (s != null && s >= minScore) released.add(p.id);
      }
    }

    if (released.size > 0) {
      controls.releasedPlayerIds = released;
      hasControls = true;
    }

    // Build groups from non-released, club-bearing players. Past the
    // round cutoff this produces no groups (released set contains all).
    if (!pastRoundCutoff) {
      const clubMap = new Map<number, string[]>();
      for (const p of players) {
        if (released.has(p.id)) continue;
        if (p.clubNumber != null && p.clubNumber > 0) {
          const group = clubMap.get(p.clubNumber) ?? [];
          group.push(p.id);
          clubMap.set(p.clubNumber, group);
        }
      }
      const groups = [...clubMap.values()].filter((g) => g.length >= 2);
      if (groups.length > 0) {
        controls.clubGroups = groups;
        hasControls = true;
      }
    }
  }

  // Pairing algorithm (DUTCH is default, BURSTEIN is alternative for bbpPairings)
  if (tournament.pairingAlgorithm === "BURSTEIN") {
    controls.algorithm = "BURSTEIN";
    hasControls = true;
  }

  return hasControls ? controls : undefined;
}
