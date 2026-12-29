/**
 * SwissChess (WinSwiss) `.SWT` tournament importer: the binary file →
 * either `TrfImportInput` (individual Swiss / round robin; a WAM group is
 * one round-robin file), the shape every individual file importer hands to
 * `persistTrfImportInput` (src/lib/ingest/persist.ts), or `TeamImportInput`
 * (Swiss team / team round robin) for `persistTeamImportInput`
 * (src/lib/ingest/persist-team.ts).
 *
 * The layout is verified against one SwissChess version (see `decode.ts`;
 * the team layout against one sample file); a file of another layout fails
 * the size check and is refused with `SIZE_MISMATCH` rather than misread.
 */
import { decodeSwt } from "./decode";
import { extractRoundsRecovering, extractTeamRounds } from "./rounds";
import { swtTeamToImportInput } from "./team-transform";
import { swtToImportInput } from "./transform";
import { SwtParseError, type SwtParseOptions } from "./types";
import type { TrfImportInput } from "@/lib/trf/transform";
import type { TeamImportInput } from "@/lib/ingest/team-import";

export type SwtParseResult =
  | { ok: true; kind: "individual"; input: TrfImportInput }
  | { ok: true; kind: "team"; input: TeamImportInput }
  | { ok: false; error: SwtParseError };

/**
 * Parse a `.SWT` file. Never throws for a bad file: every refusal is
 * `{ ok: false, error }` with a typed `SwtParseError` (`error.toJSON()` is the
 * `{ code, message, round? }` for a 400's `details`). A file that declares
 * teams is a team tournament (`kind: "team"`). `input.inferredStatus` is
 * already set (IN_PROGRESS for a file with an open round).
 */
export function parseSwt(bytes: Uint8Array, options: SwtParseOptions = {}): SwtParseResult {
  try {
    const file = decodeSwt(bytes);
    if (file.kind === "team") {
      return { ok: true, kind: "team", input: swtTeamToImportInput(file, extractTeamRounds(file), options) };
    }
    const { rounds, renumbered } = extractRoundsRecovering(file);
    const input = swtToImportInput(file, rounds, options);
    if (renumbered.length > 0) {
      input.warnings.push({
        code: "OPPONENTS_RENUMBERED",
        message: `SwissChess sorted the starting list again after round ${renumbered[0].toRound} was paired but kept the old opponent numbers on the cards; the games were read by board.`,
        context: { runs: renumbered },
      });
    }
    return { ok: true, kind: "individual", input };
  } catch (error) {
    if (error instanceof SwtParseError) return { ok: false, error };
    throw error;
  }
}

export {
  CARD_SIZE,
  HEADER_SIZE,
  OFF,
  RECORD_MEMBER_NUMBER_COPY,
  RECORD_SIZE,
  RECORD_WIDTH,
  TEAM_NAME_WIDTH,
  TEAM_OPPONENT_BASE,
  decodeSwt,
  expectedSize,
  isByeDummy,
  parseBirth,
  readText,
} from "./decode";
export type { SwtCard, SwtEntry, SwtFile, SwtHeader, SwtTeam, SwtTeamCard, TextSlot } from "./decode";
export {
  deriveBoardColours,
  extractRounds,
  extractRoundsRecovering,
  extractTeamRounds,
  homeIsWhiteOn,
  renumberOpponentsByBoard,
  teamRosters,
} from "./rounds";
export type {
  SwtBoardColours,
  SwtBye,
  SwtByeResult,
  SwtGame,
  SwtInferredCase,
  SwtInferredKind,
  SwtRenumberedRounds,
  SwtRound,
  SwtTeamBoard,
  SwtTeamExtraction,
  SwtTeamMatch,
  SwtTeamRound,
} from "./rounds";
export { parseSwissChessTimeControl, swtToImportInput } from "./transform";
export { swtTeamToImportInput } from "./team-transform";
export { SwtParseError } from "./types";
export type { SwtParseErrorCode, SwtParseOptions, SwtTypeOverride } from "./types";
