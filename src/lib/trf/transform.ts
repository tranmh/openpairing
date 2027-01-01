import type { Tournament as TrfTournament, Player as TrfPlayer } from "@echecs/trf";
import { GameResult, RoundStatus, TournamentStatus, TournamentType } from "@/generated/prisma/client";
import type { TournamentFormValues } from "@/lib/validations/tournament";
import { tournamentDefaults } from "@/lib/validations/tournament";
import { isEndBeforeStart } from "@/lib/validations/date-string";
import type { PlayerFormValues } from "@/lib/validations/player";
import { detectTournamentFormat, detectTournamentFormatWithReason } from "./detect-format";
import { detectTimeControlType } from "./detect-time-control";
import { mapTrfResult } from "./result-mapping";

export type TrfWarningCode =
  | "ASYMMETRIC_RESULT"
  /** Both players of a played game lost ('0' / '0'): stored as a double forfeit (0-0). */
  | "BOTH_LOST"
  | "UNKNOWN_OPPONENT"
  | "DUPLICATE_NAME"
  | "MISSING_RANK"
  | "ROUND_COUNT_MISMATCH"
  /** No 092 type line; the round count is a round robin's, the games are not: imported as Swiss. */
  | "FORMAT_GUESSED"
  | "BARE_DASH_AS_WITHDRAWAL"
  | "DROPPED_ACCELERATION"
  | "DROPPED_PROHIBITED_PAIRING"
  | "DROPPED_BYE_TABLE_ENTRY"
  | "MISSING_DATE"
  | "MISSING_RATING"
  /** A round slot of a 001 line with a result / colour code TRF16 does not define (`normalizeTrfText`). */
  | "UNREADABLE_RESULT"
  // SwissChess .SWT import (src/lib/parsers/swt/):
  | "NAME_FROM_FALLBACK"
  | "WITHDRAWN_PLAYERS"
  | "OPPONENTS_RENUMBERED"
  // SwissChess .SWT team files:
  | "INFERRED_TEAM_ENCODING"
  | "TEAM_SCORING_DEFAULTS"
  | "BOARD_COUNT_MISMATCH";

export interface TrfWarning {
  code: TrfWarningCode;
  message: string;
  context?: Record<string, unknown>;
}

export interface TrfTransformOptions {
  ratedFide?: boolean;
  ratedNational?: boolean;
  fallbackName?: string;
  typeOverride?: typeof TournamentType.SWISS | typeof TournamentType.ROUND_ROBIN;
}

/**
 * A player row of an import. Beyond the form fields the TRF transform fills,
 * other importers may set `club`, `nationalId`, `clubNumber`, `pkz` (form
 * fields) and `active`; `persistTrfImportInput` writes them when present and
 * leaves the column default otherwise.
 */
export interface TrfImportPlayer extends PlayerFormValues {
  startingRank: number;
  pairingNumber: number;
  /** `false` imports the player as withdrawn; absent → the column default (active). */
  active?: boolean;
}

export interface TrfImportPairing {
  boardNumber: number;
  whitePairingNumber: number;
  blackPairingNumber: number | null;
  result: GameResult;
  isManual: false;
}

export interface TrfImportRound {
  roundNumber: number;
  status: RoundStatus;
  pairings: TrfImportPairing[];
}

export interface TrfImportInput {
  tournament: TournamentFormValues;
  players: TrfImportPlayer[];
  rounds: TrfImportRound[];
  warnings: TrfWarning[];
  /**
   * Tournament-level status inferred from how many rounds are fully played.
   * The TRF format itself has no "status" field, but most TRFs describe
   * finished events — defaulting to SETUP would silently hide them on the
   * public landing page (which filters SETUP by future date or open
   * registration). Callers should apply this to the persisted tournament.
   */
  inferredStatus: TournamentStatus;
}

export function trfToTournamentInput(
  trf: TrfTournament,
  opts: TrfTransformOptions = {},
): TrfImportInput {
  const warnings: TrfWarning[] = [];

  const validPlayers = trf.players.filter((p) => {
    if (typeof p.pairingNumber !== "number" || p.pairingNumber <= 0) {
      warnings.push({
        code: "MISSING_RANK",
        message: `Skipping player "${p.name}" — invalid pairingNumber.`,
        context: { name: p.name, pairingNumber: p.pairingNumber },
      });
      return false;
    }
    return true;
  });

  const playerById = new Map<number, TrfPlayer>();
  for (const p of validPlayers) playerById.set(p.pairingNumber, p);

  collectDuplicateNameWarnings(validPlayers, warnings);

  const players: TrfImportPlayer[] = validPlayers.map(toImportPlayer);
  const unrated = validPlayers.filter((p) => p.rating == null || p.rating === 0);
  if (unrated.length > 0) {
    warnings.push({
      code: "MISSING_RATING",
      message: `${unrated.length} player(s) have no FIDE rating.`,
      context: {
        count: unrated.length,
        pairingNumbers: unrated.map((p) => p.pairingNumber),
      },
    });
  }

  collectDroppedRecordWarnings(trf, warnings);

  const { rounds, byeMappingWarnings } = assemblePairings(validPlayers, playerById, warnings);
  warnings.push(...byeMappingWarnings);

  if (trf.rounds > rounds.length) {
    warnings.push({
      code: "ROUND_COUNT_MISMATCH",
      message: `TRF declares ${trf.rounds} rounds but only ${rounds.length} have results.`,
      context: { declared: trf.rounds, actual: rounds.length },
    });
  }

  // Compute round status by counting unique players-with-results per round.
  for (const r of rounds) {
    const distinctPlayers = new Set<number>();
    for (const pair of r.pairings) {
      distinctPlayers.add(pair.whitePairingNumber);
      if (pair.blackPairingNumber !== null) distinctPlayers.add(pair.blackPairingNumber);
    }
    r.status =
      distinctPlayers.size === validPlayers.length ? RoundStatus.COMPLETED : RoundStatus.IN_PROGRESS;
  }

  if (!trf.startDate) {
    warnings.push({ code: "MISSING_DATE", message: "TRF has no start date." });
  } else if (normalizeDate(trf.startDate) === undefined) {
    warnings.push({
      code: "MISSING_DATE",
      message: `TRF start date "${trf.startDate}" could not be parsed.`,
      context: { raw: trf.startDate },
    });
  }

  const inferredStatus = inferTournamentStatus(rounds, trf.rounds);
  // The highest round with results, not the count: a round nobody has an
  // entry for (a gap) must not leave a round numbered above `rounds`.
  const tournament = buildTournamentValues(trf, opts, rounds.at(-1)?.roundNumber ?? 0);
  // A round count like a round robin's, but no complete round robin in the
  // games: imported as Swiss, said in a warning (no override chosen).
  const formatDoubt = opts.typeOverride ? undefined : detectTournamentFormatWithReason(trf).doubt;
  if (formatDoubt) {
    warnings.push({
      code: "FORMAT_GUESSED",
      message: formatDoubt,
      context: { declaredRounds: trf.rounds, players: trf.players.length, type: tournament.type },
    });
  }
  // An end date before the start date (a typo in the file) is dropped: the
  // start date stays (age classes and rating periods read it), the import
  // goes on, the warning names the date (the tournament form refuses it).
  if (isEndBeforeStart(tournament.dateFrom, tournament.dateTo)) {
    warnings.push({
      code: "MISSING_DATE",
      message: `TRF end date "${trf.endDate}" lies before the start date; the end date was left empty.`,
      context: { raw: trf.endDate },
    });
    tournament.dateTo = undefined;
  }
  // When the TRF describes a finished event, fill in dateTo from dateFrom if
  // the file omits an end date — the archive and calendar views sort by it.
  if (inferredStatus === TournamentStatus.COMPLETED && !tournament.dateTo && tournament.dateFrom) {
    tournament.dateTo = tournament.dateFrom;
  }

  return {
    tournament,
    players,
    rounds,
    warnings,
    inferredStatus,
  };
}

/**
 * Infer a tournament's lifecycle status from the rounds we've extracted.
 *
 * - All declared rounds fully played → COMPLETED.
 * - At least one round fully played but not all → IN_PROGRESS.
 * - Nothing played → SETUP.
 *
 * A round is "fully played" when its status is COMPLETED (every player has a
 * row) AND every pairing has a non-NOT_PLAYED result.
 */
export function inferTournamentStatus(
  rounds: TrfImportRound[],
  declaredRounds: number,
): TournamentStatus {
  if (rounds.length === 0) return TournamentStatus.SETUP;

  const playedCount = rounds.filter(
    (r) =>
      r.status === RoundStatus.COMPLETED &&
      r.pairings.every((p) => p.result !== GameResult.NOT_PLAYED),
  ).length;

  if (playedCount === 0) return TournamentStatus.SETUP;

  // The TRF can either over-declare (`XXR 9` but only 5 rounds present) or
  // match exactly. Treat the larger of the two as the target so an
  // over-declared partial run doesn't accidentally read as COMPLETED.
  const target = Math.max(declaredRounds, rounds.length);
  if (playedCount >= target) return TournamentStatus.COMPLETED;
  return TournamentStatus.IN_PROGRESS;
}

function toImportPlayer(p: TrfPlayer): TrfImportPlayer {
  return {
    name: p.name,
    ratingInternational: p.rating ?? 0,
    // `@echecs/trf` reads any unknown three-letter code as a national rating
    // line, so an extension line (`XXA` acceleration, …) can land here; XX is
    // no federation.
    ratingNational: p.nationalRatings?.find((r) => !r.federation.startsWith("XX"))?.rating ?? 0,
    fideId: p.fideId,
    federation: p.federation,
    sex: p.sex,
    title: p.title,
    birthDate: normalizeDate(p.birthDate),
    startingRank: p.pairingNumber,
    pairingNumber: p.pairingNumber,
  };
}

/**
 * Records the import does not carry over (the arbiter re-enters them):
 * `250` accelerations, `260` prohibited pairings, `240` byes of rounds not
 * yet paired. Named, never dropped silently.
 */
function collectDroppedRecordWarnings(trf: TrfTournament, warnings: TrfWarning[]): void {
  if (trf.acceleratedRounds?.length) {
    warnings.push({
      code: "DROPPED_ACCELERATION",
      message: `${trf.acceleratedRounds.length} acceleration record(s) (250) are not imported; set up the acceleration again.`,
      context: { count: trf.acceleratedRounds.length },
    });
  }
  if (trf.prohibitedPairings?.length) {
    warnings.push({
      code: "DROPPED_PROHIBITED_PAIRING",
      message: `${trf.prohibitedPairings.length} prohibited-pairing record(s) (260) are not imported; enter the forbidden pairs again.`,
      context: { count: trf.prohibitedPairings.length, playerIds: trf.prohibitedPairings.map((p) => p.playerIds) },
    });
  }
  if (trf.byes?.length) {
    warnings.push({
      code: "DROPPED_BYE_TABLE_ENTRY",
      message: `${trf.byes.length} bye record(s) (240) are not imported; grant these byes again.`,
      context: { byes: trf.byes.map((b) => ({ type: b.type, round: b.round, playerIds: b.playerIds })) },
    });
  }
}

function collectDuplicateNameWarnings(players: TrfPlayer[], warnings: TrfWarning[]): void {
  const counts = new Map<string, number[]>();
  for (const p of players) {
    const arr = counts.get(p.name) ?? [];
    arr.push(p.pairingNumber);
    counts.set(p.name, arr);
  }
  for (const [name, ids] of counts) {
    if (ids.length > 1) {
      warnings.push({
        code: "DUPLICATE_NAME",
        message: `Duplicate player name "${name}" appears ${ids.length} times.`,
        context: { name, pairingNumbers: ids },
      });
    }
  }
}

function buildTournamentValues(
  trf: TrfTournament,
  opts: TrfTransformOptions,
  actualRoundCount: number,
): TournamentFormValues {
  const detected = opts.typeOverride ?? detectTournamentFormat(trf);
  const remarks = buildRemarks(trf);
  // Prefer the actual number of rounds with imported results — TRFs sometimes
  // declare a higher round count for the originally-scheduled tournament even
  // when only a partial run was completed (see ROUND_COUNT_MISMATCH warning).
  // Falling back to the declared count handles the empty-tournament edge case.
  const effectiveRounds = actualRoundCount > 0 ? actualRoundCount : trf.rounds > 0 ? trf.rounds : 1;
  return {
    ...tournamentDefaults,
    // An imported tournament has its field.
    registrationOpen: false,
    name: trf.name?.trim() || opts.fallbackName?.trim() || "Imported Tournament",
    type: detected,
    rounds: effectiveRounds,
    timeControl: trf.timeControl,
    timeControlType: detectTimeControlType(trf),
    chiefArbiter: trf.chiefArbiter,
    federation: trf.federation,
    location: trf.city,
    dateFrom: normalizeDate(trf.startDate),
    dateTo: normalizeDate(trf.endDate),
    colorForHome: trf.initialColour === "B" ? "BLACK" : "WHITE",
    ratedFide: opts.ratedFide ?? false,
    ratedNational: opts.ratedNational ?? false,
    remarks: remarks || undefined,
  };
}

function buildRemarks(trf: TrfTournament): string {
  const parts: string[] = ["Imported from TRF"];
  if (trf.pairingController) parts.push(`controller: ${trf.pairingController}`);
  if (trf.comments?.length) parts.push(...trf.comments);
  return parts.join(" | ");
}

export function normalizeDate(input: string | undefined): string | undefined {
  if (!input) return undefined;
  const trimmed = input.trim();
  if (!trimmed) return undefined;

  // 1) "YYYY/MM/DD" or "YYYY-MM-DD" — already ISO-like.
  const ymd = trimmed.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/);
  if (ymd) {
    const iso = `${ymd[1]}-${ymd[2]!.padStart(2, "0")}-${ymd[3]!.padStart(2, "0")}`;
    return isValidIsoDate(iso) ? iso : undefined;
  }
  // 2) European "DD/MM/YYYY", "DD-MM-YYYY", or "DD.MM.YYYY"
  // (Swiss-Chess / WinSwiss emits the dot-separated German variant in 042/052).
  const dmy = trimmed.match(/^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})$/);
  if (dmy) {
    const iso = `${dmy[3]}-${dmy[2]!.padStart(2, "0")}-${dmy[1]!.padStart(2, "0")}`;
    return isValidIsoDate(iso) ? iso : undefined;
  }
  // 2.5) Year-only. Swiss-Chess emits "YYYY/  /  " (and our column corrector
  // trims it to "YYYY/  /") when only the birth year is known; bare "YYYY" can
  // also appear. Keep the known year as Jan 1. Handle it definitively here so a
  // plausibility check applies and we don't fall through to lenient Date
  // parsing (which would accept absurd years like "0000"/"3000").
  const yearOnly = trimmed.match(/^(\d{4})[ /.\-]*$/);
  if (yearOnly) {
    const yyyy = Number(yearOnly[1]);
    return yyyy >= 1900 && yyyy <= 2100 ? `${yearOnly[1]}-01-01` : undefined;
  }
  // 3) Verbose formats like Lichess "MMM d, yyyy" — let Date parse. A day
  // and a year at least: V8 reads "Sommer 2026" as 2026-01-01, a date the
  // file never named.
  const parsed = new Date(trimmed);
  if ((trimmed.match(/\d+/g) ?? []).length >= 2 && !Number.isNaN(parsed.getTime())) {
    const yyyy = parsed.getFullYear();
    const mm = String(parsed.getMonth() + 1).padStart(2, "0");
    const dd = String(parsed.getDate()).padStart(2, "0");
    return `${yyyy}-${mm}-${dd}`;
  }
  // Unparseable: drop it so callers don't propagate a string that produces
  // `new Date("Invalid Date")` downstream and 500s the import.
  return undefined;
}

function isValidIsoDate(iso: string): boolean {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return false;
  // Reject roll-overs like "2026-13-01" → February 2027.
  return iso === `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

function assemblePairings(
  players: TrfPlayer[],
  playerById: Map<number, TrfPlayer>,
  warnings: TrfWarning[],
): { rounds: TrfImportRound[]; byeMappingWarnings: TrfWarning[] } {
  const byeMappingWarnings: TrfWarning[] = [];
  const roundMap = new Map<number, TrfImportPairing[]>();
  const emittedPlayedKeys = new Set<string>(); // "round:lo-hi"
  const emittedByeKeys = new Set<string>(); // "round:player"
  const reportedUnknownOpponents = new Set<string>(); // dedupe warnings

  // Sort by pairing number to make canonicalization deterministic.
  const sorted = [...players].sort((a, b) => a.pairingNumber - b.pairingNumber);

  for (const p of sorted) {
    for (const r of p.results) {
      const round = r.round;
      const isBye = r.opponentId == null || r.opponentId === 0;

      if (isBye) {
        const key = `${round}:${p.pairingNumber}`;
        if (emittedByeKeys.has(key)) continue;
        emittedByeKeys.add(key);

        const mapped = mapTrfResult({ color: r.color, result: r.result, hasOpponent: false });
        if (mapped.warning) {
          byeMappingWarnings.push({
            code: mapped.warning.code,
            message: `${mapped.warning.message} (player ${p.pairingNumber}, round ${round})`,
            context: { pairingNumber: p.pairingNumber, round },
          });
        }
        appendPairing(roundMap, round, {
          boardNumber: 0,
          whitePairingNumber: p.pairingNumber,
          blackPairingNumber: null,
          result: mapped.result,
          isManual: false,
        });
        continue;
      }

      const oppId = r.opponentId!;
      if (!playerById.has(oppId) || oppId === p.pairingNumber) {
        const tag = `${round}:${p.pairingNumber}-${oppId}`;
        if (!reportedUnknownOpponents.has(tag)) {
          reportedUnknownOpponents.add(tag);
          warnings.push({
            code: "UNKNOWN_OPPONENT",
            message:
              oppId === p.pairingNumber
                ? `Player ${p.pairingNumber} round ${round} is paired against itself.`
                : `Player ${p.pairingNumber} round ${round} references unknown opponent ${oppId}.`,
            context: { pairingNumber: p.pairingNumber, round, opponentId: oppId },
          });
        }
        continue;
      }

      const lo = Math.min(p.pairingNumber, oppId);
      const hi = Math.max(p.pairingNumber, oppId);
      const key = `${round}:${lo}-${hi}`;
      if (emittedPlayedKeys.has(key)) continue;
      emittedPlayedKeys.add(key);

      const loPlayer = playerById.get(lo)!;
      const hiPlayer = playerById.get(hi)!;
      const loRow = loPlayer.results.find(
        (rr) => rr.round === round && rr.opponentId === hi,
      );
      const hiRow = hiPlayer.results.find(
        (rr) => rr.round === round && rr.opponentId === lo,
      );

      // The row that names a colour decides who had White (a forfeit row
      // may carry '-' as its colour); else the lower number's row.
      const canonicalRow = loRow && loRow.color === "-" && hiRow && hiRow.color !== "-" ? hiRow : (loRow ?? hiRow);
      if (!canonicalRow) continue; // shouldn't happen given above logic

      const isLoRow = canonicalRow === loRow;
      let whiteId: number;
      let blackId: number;
      if (isLoRow) {
        whiteId = canonicalRow.color === "w" ? lo : hi;
        blackId = canonicalRow.color === "w" ? hi : lo;
      } else {
        whiteId = canonicalRow.color === "w" ? hi : lo;
        blackId = canonicalRow.color === "w" ? lo : hi;
      }

      // Both rows report a forfeit loss ('-' / 'L' on each side): TRF16's
      // encoding of a double forfeit (our own export writes it this way), not
      // two players each claiming the other won.
      const bothLost = !!loRow && !!hiRow && FORFEIT_LOSS_CODES.has(loRow.result) && FORFEIT_LOSS_CODES.has(hiRow.result);
      // Both rows report a loss of a played game ('0' / '0', e.g. both
      // players penalised by the arbiter): nobody scores. 0-0 is the double
      // forfeit, the one result that gives both nothing — as the SWT import
      // reads the same cards (decision D8). Said in a warning, since the
      // game was played.
      const bothZero = !!loRow && !!hiRow && loRow.result === "0" && hiRow.result === "0";
      if (bothZero) {
        warnings.push({
          code: "BOTH_LOST",
          message: `Players ${lo} and ${hi} both lost their round ${round} game (0-0); stored as a double forfeit: nobody scores.`,
          context: { round, pairingNumbers: [lo, hi] },
        });
      }
      const mapped =
        bothLost || bothZero
          ? { result: GameResult.DOUBLE_FORFEIT }
          : mapTrfResult({
              color: canonicalRow.color,
              result: canonicalRow.result,
              hasOpponent: true,
            });

      if (loRow && hiRow && !bothLost && !bothZero) {
        // A row without a colour ('-', a game not played) is read with the
        // colour the game was stored with, so a consistent forfeit
        // ('+' / '-' with '-' as colour on both rows) is no disagreement.
        const colourOf = (pn: number, c: "w" | "b" | "-"): "w" | "b" | "-" =>
          c !== "-" ? c : pn === whiteId ? "w" : "b";
        const loMapped = mapTrfResult({
          color: colourOf(lo, loRow.color),
          result: loRow.result,
          hasOpponent: true,
        });
        const hiMapped = mapTrfResult({
          color: colourOf(hi, hiRow.color),
          result: hiRow.result,
          hasOpponent: true,
        });
        if (!resultsAgree(loMapped.result, hiMapped.result)) {
          warnings.push({
            code: "ASYMMETRIC_RESULT",
            message: `Players ${lo} and ${hi} disagree on round ${round} result.`,
            context: {
              round,
              lower: { pairingNumber: lo, claim: loMapped.result },
              higher: { pairingNumber: hi, claim: hiMapped.result },
            },
          });
        }
      }

      appendPairing(roundMap, round, {
        boardNumber: 0,
        whitePairingNumber: whiteId,
        blackPairingNumber: blackId,
        result: mapped.result,
        isManual: false,
      });
    }
  }

  // Build sorted rounds with deterministic boardNumbers.
  const sortedRounds = Array.from(roundMap.keys()).sort((a, b) => a - b);
  const rounds: TrfImportRound[] = sortedRounds.map((roundNumber) => {
    const pairings = roundMap.get(roundNumber)!;
    pairings.forEach((p, idx) => (p.boardNumber = idx + 1));
    return {
      roundNumber,
      status: RoundStatus.COMPLETED, // overwritten by caller
      pairings,
    };
  });
  return { rounds, byeMappingWarnings };
}

/** Result codes of a player who lost without a rated game: forfeit loss, loss not rated. */
const FORFEIT_LOSS_CODES = new Set<string>(["-", "L"]);

function appendPairing(
  map: Map<number, TrfImportPairing[]>,
  round: number,
  pair: TrfImportPairing,
): void {
  const existing = map.get(round);
  if (existing) existing.push(pair);
  else map.set(round, [pair]);
}

function resultsAgree(a: GameResult, b: GameResult): boolean {
  // Two rows agree if they describe the same outcome from each side.
  // DRAW=DRAW, DOUBLE_FORFEIT=DOUBLE_FORFEIT, DRAW_FORFEIT=DRAW_FORFEIT.
  // A played draw ('=') against an unplayed one ('D') is a real disagreement.
  if (a === b) return true;
  if (a === GameResult.WHITE_WIN && b === GameResult.WHITE_WIN) return true;
  if (a === GameResult.BLACK_WIN && b === GameResult.BLACK_WIN) return true;
  if (a === GameResult.WHITE_WIN_FORFEIT && b === GameResult.WHITE_WIN_FORFEIT) return true;
  if (a === GameResult.BLACK_WIN_FORFEIT && b === GameResult.BLACK_WIN_FORFEIT) return true;
  return false;
}
