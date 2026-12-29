import type { Tournament as TrfTournament } from "@echecs/trf";

export const MAX_PLAYERS = 2000;
export const MAX_ROUNDS = 50;

export type ValidationErrorCode =
  | "TEAM_TOURNAMENT"
  | "KNOCKOUT_TOURNAMENT"
  | "EMPTY_PLAYERS"
  | "TOO_MANY_PLAYERS"
  | "TOO_MANY_ROUNDS"
  | "DUPLICATE_PAIRING_NUMBER";

export interface ValidationResult {
  ok: boolean;
  error?: { code: ValidationErrorCode; message: string };
}

const KNOCKOUT_TYPE_PATTERN =
  /knock[- ]?out|elimination|single[- ]?elim|double[- ]?elim|cup|bracket/i;

export function validateTrfStructure(trf: TrfTournament): ValidationResult {
  if (trf.teams && trf.teams.length > 0) {
    return {
      ok: false,
      error: {
        code: "TEAM_TOURNAMENT",
        message: "Team tournaments are not supported in this import mode. Use individual SWISS or ROUND_ROBIN only.",
      },
    };
  }
  const declaredType = trf.tournamentType?.trim() ?? "";
  if (declaredType && KNOCKOUT_TYPE_PATTERN.test(declaredType)) {
    return {
      ok: false,
      error: {
        code: "KNOCKOUT_TOURNAMENT",
        message: `Knockout tournaments cannot be imported via TRF — the format only supports Swiss/Round-Robin pairings (declared type: "${declaredType}"). Create the tournament in OpenPairing directly.`,
      },
    };
  }
  if (!trf.players || trf.players.length === 0) {
    return { ok: false, error: { code: "EMPTY_PLAYERS", message: "TRF contains no players." } };
  }
  if (trf.players.length > MAX_PLAYERS) {
    return {
      ok: false,
      error: {
        code: "TOO_MANY_PLAYERS",
        message: `Player count ${trf.players.length} exceeds limit of ${MAX_PLAYERS}.`,
      },
    };
  }
  // Two 001 lines with one pairing number: every game naming that number
  // is ambiguous (the importer would give all of them to one of the two).
  const seen = new Set<number>();
  for (const p of trf.players) {
    if (p.pairingNumber > 0 && seen.has(p.pairingNumber)) {
      return {
        ok: false,
        error: {
          code: "DUPLICATE_PAIRING_NUMBER",
          message: `Pairing number ${p.pairingNumber} is used by more than one player ("${p.name}"); the games cannot be told apart.`,
        },
      };
    }
    seen.add(p.pairingNumber);
  }
  if (trf.rounds > MAX_ROUNDS) {
    return {
      ok: false,
      error: { code: "TOO_MANY_ROUNDS", message: `Round count ${trf.rounds} exceeds limit of ${MAX_ROUNDS}.` },
    };
  }
  return { ok: true };
}
