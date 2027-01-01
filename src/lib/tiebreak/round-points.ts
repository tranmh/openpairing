import { roundPoints } from "@/lib/match-format/sections";
import { encounterOutcomePoints, encounterPoints, maxEncounterPoints } from "@/lib/encounter/points";
import { getPlayerScore, pointsForOutcome } from "./score";
import type { PairingData, RoundData, TournamentSettings } from "./types";

type Scale = Pick<TournamentSettings, "encounter"> & { pairingsAccordingTo?: TournamentSettings["pairingsAccordingTo"] | null };
type RoundKind = Pick<RoundData, "encounter" | "weight">;

/** Points times the weight of the round's section (`RoundData.weight`). */
const weighed = (round: RoundKind, points: number) => (round.weight === undefined ? points : roundPoints(points * round.weight));

/**
 * Table points of one player from one row of a round: the single source for
 * the score column and every tiebreak that reads points. An encounter round
 * (`RoundData.encounter`, several games per pairing) scores by the
 * tournament's encounter rules, every other round by `pairingsAccordingTo`.
 */
export function rowPoints(settings: Scale, round: RoundKind, pairing: PairingData, isWhite: boolean): number {
  return weighed(
    round,
    round.encounter && settings.encounter
      ? encounterPoints(pairing, isWhite, settings.encounter)
      : getPlayerScore(pairing.result, isWhite, settings.pairingsAccordingTo),
  );
}

/** What a drawn round is worth (the dummy opponent and the requested byes of FIDE C.07 art. 16). */
export function drawPoints(settings: Scale, round: RoundKind): number {
  return weighed(
    round,
    round.encounter && settings.encounter
      ? encounterOutcomePoints("draw", settings.encounter)
      : pointsForOutcome("draw", settings.pairingsAccordingTo),
  );
}

/** The most a player can score in a round. */
export function maxRoundPoints(settings: Scale, round: RoundKind): number {
  return weighed(
    round,
    round.encounter && settings.encounter
      ? maxEncounterPoints(settings.encounter)
      : pointsForOutcome("win", settings.pairingsAccordingTo),
  );
}
