/**
 * Round-count suggestions for the create-tournament wizard.
 *
 * These are advisory only — the wizard pre-fills the suggested value but the
 * arbiter can always override it. The suggestion is derived from the expected
 * number of participants (players for individual events, teams for team
 * events) and is NOT persisted; it only seeds the `rounds` field.
 *
 * The table follows common Swiss practice: enough rounds for the field to
 * separate a clear winner (≈ ceil(log2(n)) as a floor) plus a buffer, capped
 * so very large opens stay practical. Round-robin and knockout derive their
 * round count from the player list, so they have no suggestion here.
 */

import type { TournamentType } from "@/generated/prisma/client";
import { isSwissSystem, isSystem } from "@/lib/tournament-types";

/** Whether this tournament type lets the arbiter set the round count manually. */
export function roundsAreManual(type: TournamentType | string): boolean {
  return isSwissSystem(type) || isSystem(type, "WAM");
}

/**
 * Suggest a sensible Swiss round count for an expected participant count.
 * Returns a value in [3, 13]. For non-positive / non-finite input the schema
 * default (7) is returned so the wizard always has a valid number.
 */
export function suggestSwissRounds(participants: number): number {
  if (!Number.isFinite(participants) || participants < 2) return 7;
  if (participants <= 4) return 3;
  if (participants <= 8) return 5;
  if (participants <= 16) return 6;
  if (participants <= 32) return 7;
  if (participants <= 64) return 9;
  if (participants <= 128) return 11;
  return 13;
}

/**
 * Suggested round count for a given type + expected participant count, or null
 * when the type derives rounds from the player list (round-robin, knockout).
 */
export function suggestRounds(
  type: TournamentType | string,
  participants: number,
): number | null {
  if (!roundsAreManual(type)) return null;
  return suggestSwissRounds(participants);
}
