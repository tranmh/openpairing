/** Internals shared by the kiosk snapshot builders. */
import { db } from "@/lib/db";
import { encounterScoreLabel } from "@/lib/encounter/display";
import type { KioskLiveGameRef } from "./types";

export const now = () => new Date().toISOString();

/** The `encounterScore` of a row, only for a Swiss encounter with an entered game. */
export function encounterScoreOf(row: { encounterResults?: unknown }): { encounterScore?: string } {
  const encounterScore = encounterScoreLabel(row);
  return encounterScore ? { encounterScore } : {};
}

export async function fetchTournamentMeta(tournamentId: string) {
  const t = await db.tournament.findUnique({
    where: { id: tournamentId },
    select: {
      id: true,
      name: true,
      type: true,
      rounds: true,
      koBracketFormat: true,
      koGrandFinalMode: true,
      ratedFide: true,
      fideRatingType: true,
      sortingDisplay: true,
      chess960: true,
      chess960Mode: true,
      chess960Sp: true,
      // Bracket depth for the stage-aware round labels (a KO stage's rounds are
      // labelled "Viertelfinale", not "Runde 5").
      koTotalRounds: true,
      isMatch: true,
      // Team leagues: a division table's promotion / relegation zones.
      promotionSlots: true,
      relegationSlots: true,
      promotionPlayoff: true,
      relegationPlayoff: true,
      // Phase 2b: the footnote "withdrawn teams ranked last".
      leagueWithdrawnLast: true,
      // Phase 6 review M1: board names of a lineup division (`matchLineupsPublic`).
      leagueLineups: true,
      leagueReleaseLineups: true,
      // The offline binary's season fact of a checked-out division (review m1).
      remoteLeagueSeason: true,
      // Phase 3: the match facts of a division of a league season only.
      eventId: true,
    },
  });
  if (!t) throw new Error(`Tournament not found: ${tournamentId}`);
  return t;
}

/** Matched broadcast games of a round, keyed by pairingId/boardPairingId. */
export async function liveGameRefsForRound(roundId: string): Promise<Map<string, KioskLiveGameRef>> {
  const games = await db.broadcastGame.findMany({
    where: { roundId, OR: [{ pairingId: { not: null } }, { boardPairingId: { not: null } }] },
    select: { id: true, status: true, pairingId: true, boardPairingId: true },
  });
  const map = new Map<string, KioskLiveGameRef>();
  for (const g of games) {
    const ref = { id: g.id, live: g.status === "LIVE" };
    if (g.pairingId) map.set(g.pairingId, ref);
    if (g.boardPairingId) map.set(g.boardPairingId, ref);
  }
  return map;
}
