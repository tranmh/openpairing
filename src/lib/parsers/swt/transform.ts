import { TournamentStatus, TournamentType } from "@/generated/prisma/client";
import { tournamentDefaults } from "@/lib/validations/tournament";
import { isEndBeforeStart } from "@/lib/validations/date-string";
import type { TournamentFormValues } from "@/lib/validations/tournament";
import { detectTimeControlType, type TimeControlType } from "@/lib/trf/detect-time-control";
import {
  inferTournamentStatus,
  normalizeDate,
  type TrfImportInput,
  type TrfImportPairing,
  type TrfImportPlayer,
  type TrfImportRound,
  type TrfWarning,
} from "@/lib/trf/transform";
import { MAX_PLAYERS } from "@/lib/trf/validation";
import { isByeDummy, type SwtEntry, type SwtFile } from "./decode";
import type { SwtRound } from "./rounds";
import { SwtParseError, type SwtParseOptions } from "./types";
import { isTeamSystem } from "@/lib/tournament-types";

/**
 * Base minutes and increment seconds of a SwissChess time-control text:
 * "alle/0,5" (all moves in half an hour), "alle/1", "20 min", with an
 * increment "plus 30 Sekunden …" / "+ 30 Sek.". `null` when no base is found.
 */
export function parseSwissChessTimeControl(text: string): { baseMinutes: number; incrementSeconds: number } | null {
  let baseMinutes: number | null = null;
  const hours = /\balle?\s*\/\s*(\d+(?:[,.]\d+)?)/i.exec(text);
  if (hours) baseMinutes = Math.round(parseFloat(hours[1].replace(",", ".")) * 60);
  if (baseMinutes === null) {
    const minutes = /(\d+)\s*(?:min(?:uten)?\b|')/i.exec(text);
    if (minutes) baseMinutes = parseInt(minutes[1], 10);
  }
  if (baseMinutes === null || baseMinutes <= 0) return null;
  // Seconds as "30 Sek." / "30 sec" / "30 s" or in chess notation "30''" / 30".
  const inc = /(?:\bplus\b|\+)\s*(\d+)\s*(?:sek|sec|s\b|''|"|″)/i.exec(text);
  return { baseMinutes, incrementSeconds: inc ? parseInt(inc[1], 10) : 0 };
}

/**
 * FIDE's playing-rate thresholds (the same as `detectTimeControlType`): base
 * minutes + increment seconds ≤ 10 blitz, < 60 rapid, else standard. When the
 * text has no readable base, the TRF detector decides from keywords in the
 * name ("Blitz", "Schnellschach") and defaults to STANDARD.
 */
function timeControlType(timeControl: string, name: string): TimeControlType {
  const parsed = parseSwissChessTimeControl(timeControl);
  if (parsed) {
    const estimated = parsed.baseMinutes + parsed.incrementSeconds;
    if (estimated <= 10) return "BLITZ";
    if (estimated < 60) return "RAPID";
    return "STANDARD";
  }
  return detectTimeControlType({ name, timeControl, comments: [] });
}

function stripExtension(fileName: string | undefined): string {
  return (fileName ?? "").replace(/\.swt$/i, "").trim();
}

/** One entry of the file as an import player (shared by the individual and the team import). */
export function toPlayer(e: SwtEntry, pairingNumber: number): TrfImportPlayer {
  const player: TrfImportPlayer = {
    name: e.name,
    ratingNational: e.dwz ?? 0,
    ratingInternational: e.elo ?? 0,
    startingRank: pairingNumber,
    pairingNumber,
  };
  if (e.club) player.club = e.club;
  if (e.fideId) player.fideId = e.fideId;
  // The DSB person id is the app's `pkz`; `nationalId` is the per-club DSB
  // membership "<ZPS>-<member number>", exactly as the DWZ list import builds
  // it (src/lib/rating-lists/dwz-parser.ts), so "update ratings from a DWZ
  // list" finds an imported player.
  if (e.dsbId) player.pkz = e.dsbId;
  if (e.zps && e.memberNumber) player.nationalId = `${e.zps}-${e.memberNumber}`;
  if (e.federation) player.federation = e.federation;
  if (e.sex) player.sex = e.sex === "W" ? "F" : "M";
  if (e.birthDate) player.birthDate = e.birthDate;
  if (e.withdrawn) player.active = false;
  return player;
}

function toImportRound(r: SwtRound, pairingNumberOf: Map<number, number>): TrfImportRound {
  const pn = (entry: number) => pairingNumberOf.get(entry)!;
  const pairings: TrfImportPairing[] = [];
  for (const g of r.games) {
    pairings.push({
      boardNumber: pairings.length + 1,
      whitePairingNumber: pn(g.white),
      blackPairingNumber: pn(g.black),
      result: g.result,
      isManual: false,
    });
  }
  for (const b of [...r.byes].sort((x, y) => pn(x.entry) - pn(y.entry))) {
    pairings.push({
      boardNumber: pairings.length + 1,
      whitePairingNumber: pn(b.entry),
      blackPairingNumber: null,
      result: b.result,
      isManual: false,
    });
  }
  return { roundNumber: r.number, status: r.status, pairings };
}

/** The WITHDRAWN_PLAYERS warning, when any player is imported inactive. */
export function warnWithdrawn(players: readonly TrfImportPlayer[], warnings: TrfWarning[]): void {
  const withdrawn = players.filter((p) => p.active === false);
  if (withdrawn.length > 0) {
    warnings.push({
      code: "WITHDRAWN_PLAYERS",
      message: `${withdrawn.length} player(s) are withdrawn and imported as inactive.`,
      context: { count: withdrawn.length, pairingNumbers: withdrawn.map((p) => p.pairingNumber) },
    });
  }
}

/**
 * The tournament values of a file's header (shared by the individual and the
 * team import): name (with its fallbacks), dates, time control, arbiters,
 * place, federation, rating flags. Pushes NAME_FROM_FALLBACK / MISSING_DATE.
 */
export function importTournament(
  file: SwtFile,
  opts: SwtParseOptions,
  warnings: TrfWarning[],
  inferredStatus: TournamentStatus,
  type: TournamentType,
): TournamentFormValues {
  const h = file.header;
  let name = h.title || h.shortTitle;
  if (!name) {
    name = opts.fallbackName?.trim() || stripExtension(opts.fileName) || "Imported Tournament";
    warnings.push({
      code: "NAME_FROM_FALLBACK",
      message: `The file has no tournament name; using "${name}".`,
      context: { name },
    });
  }

  const dateFrom = normalizeDate(h.startDate);
  if (!h.startDate) {
    warnings.push({ code: "MISSING_DATE", message: "The file has no start date." });
  } else if (dateFrom === undefined) {
    warnings.push({
      code: "MISSING_DATE",
      message: `The start date "${h.startDate}" could not be parsed.`,
      context: { raw: h.startDate },
    });
  }

  let dateTo = normalizeDate(h.endDate);
  // An end date before the start date (a typo in the file) is dropped: the
  // start date stays, the import goes on, the warning names the date.
  if (isEndBeforeStart(dateFrom, dateTo)) {
    warnings.push({
      code: "MISSING_DATE",
      message: `The end date "${h.endDate}" lies before the start date; the end date was left empty.`,
      context: { raw: h.endDate },
    });
    dateTo = undefined;
  }
  if (inferredStatus === TournamentStatus.COMPLETED && !dateTo && dateFrom) dateTo = dateFrom;

  const remarks = ["Imported from SwissChess (.SWT)"];
  if (file.timeControl) remarks.push(`time control: ${file.timeControl}`);

  return {
    ...tournamentDefaults,
    // An imported tournament has its field.
    registrationOpen: false,
    name,
    type,
    rounds: file.rounds,
    timeControl: file.timeControl || undefined,
    timeControlType: timeControlType(file.timeControl, name),
    chiefArbiter: h.chiefArbiter || undefined,
    deputyChiefArbiter: h.deputyArbiter || undefined,
    federation: h.federation || undefined,
    location: h.place || undefined,
    dateFrom,
    dateTo,
    ratedFide: opts.ratedFide ?? false,
    ratedNational: opts.ratedNational ?? false,
    remarks: remarks.join(" | "),
  };
}

/**
 * A decoded file and its rounds → the shared import shape of
 * `persistTrfImportInput`. The bye dummy is not a player: the others keep the
 * file's order and are renumbered 1…n without it (starting rank = pairing
 * number). Throws `SwtParseError` (`NO_PLAYERS`, `TOO_MANY_PLAYERS`).
 */
export function swtToImportInput(file: SwtFile, rounds: SwtRound[], opts: SwtParseOptions = {}): TrfImportInput {
  if (opts.typeOverride && isTeamSystem(opts.typeOverride)) {
    throw new SwtParseError(
      "TYPE_OVERRIDE_MISMATCH",
      `The file is an individual tournament; it cannot be imported as ${opts.typeOverride}.`,
    );
  }
  const warnings: TrfWarning[] = [];
  const real = file.entries.filter((e) => !isByeDummy(e));
  if (real.length === 0) throw new SwtParseError("NO_PLAYERS", "The file has no players.");
  if (real.length > MAX_PLAYERS) {
    throw new SwtParseError("TOO_MANY_PLAYERS", `Player count ${real.length} exceeds the limit of ${MAX_PLAYERS}.`, undefined, {
      found: real.length,
      expected: MAX_PLAYERS,
    });
  }
  const pairingNumberOf = new Map<number, number>();
  const players = real.map((e, i) => {
    pairingNumberOf.set(e.number, i + 1);
    return toPlayer(e, i + 1);
  });

  warnWithdrawn(players, warnings);

  const importRounds = rounds.map((r) => toImportRound(r, pairingNumberOf));
  const inferredStatus = inferTournamentStatus(importRounds, file.rounds);
  const tournament = importTournament(
    file,
    opts,
    warnings,
    inferredStatus,
    opts.typeOverride ?? (file.roundRobin ? TournamentType.ROUND_ROBIN : TournamentType.SWISS),
  );

  return { tournament, players, rounds: importRounds, warnings, inferredStatus };
}
