import { toDateOrNull, toFloatOrNull, toIntOrNull, toStringOrNull } from "./coerce";
import type { PersonKeyLookup, TournamentRefLookup } from "./map-evaluation";

/**
 * `game` × `results` × `appointment` × `resultsDisplay` → one flat
 * `LegacyDwzGame` row.
 *
 * The legacy schema splits a single game across four tables:
 *
 *  - `game(id, idTournament, idAppointment, idResultsDisplayRating, board)` —
 *    the game itself. NB `game.idTournament` references the portal's
 *    `tournament` table, NOT `tournamentmaster` — the ETL resolves it to the
 *    master id via `tournament.idMaster` before calling this mapper (their id
 *    spaces overlap, so a missed join produces silently WRONG links, not
 *    misses; verified against the 2026-08-02 production dump),
 *  - `results(id, idPerson, idTournament, idGame, color, points, rating)` —
 *    **two rows per game**, one per side, `color` telling which,
 *  - `appointment(id, idTournament, round, appointment)` — round number + date,
 *  - `resultsDisplay(id, display, pointsWhite, pointsBlack)` — the printable
 *    result token ("1-0", "½-½", …) and its numeric form.
 *
 * `mapGame` takes the already-grouped bundle (the ETL streams `game` and joins
 * the three satellites in SQL / in memory) and flattens it. Player references
 * are resolved to identity keys via the same lookup the evaluations use, so a
 * Datenschutz-excluded person's games lose that side's reference; a game where
 * **neither** side resolves is dropped as orphaned.
 */

export interface RawGameRow {
  id: number | string;
  idTournament?: number | string | null;
  idAppointment?: number | string | null;
  idResultsDisplayRating?: number | string | null;
  board?: number | string | null;
}

export interface RawResultsRow {
  id?: number | string | null;
  idPerson?: number | string | null;
  idTournament?: number | string | null;
  idGame?: number | string | null;
  /** 1 / "w" / "white" = White, 0 / 2 / "s" / "b" / "black" = Black. */
  color?: string | number | null;
  points?: number | string | null;
  rating?: number | string | null;
}

export interface RawAppointmentRow {
  id?: number | string | null;
  idTournament?: number | string | null;
  round?: number | string | null;
  appointment?: Date | string | null;
}

export interface RawResultsDisplayRow {
  id?: number | string | null;
  display?: string | null;
  pointsWhite?: number | string | null;
  pointsBlack?: number | string | null;
}

/** One game plus the satellite rows the ETL joined to it. */
export interface RawGameBundle {
  game: RawGameRow;
  results?: RawResultsRow[] | null;
  appointment?: RawAppointmentRow | null;
  display?: RawResultsDisplayRow | null;
}

export interface MappedGame {
  legacyId: number;
  tournamentLegacyId: number;
  round: number | null;
  board: number | null;
  whitePkz: string | null;
  blackPkz: string | null;
  /** Display token, e.g. "1-0", "0-1", "½-½", "1-0 (f)". */
  result: string;
  pointsWhite: number | null;
  pointsBlack: number | null;
  playedOn: Date | null;
}

export type GameMapResult =
  | { kind: "mapped"; game: MappedGame }
  | {
      kind: "skipped";
      reason:
        | "no-legacy-id"
        | "unknown-tournament"
        | "orphan-players"
        | "no-result";
    };

export type GameColor = "white" | "black";

/** Legacy `results.color` → side. Unknown encodings return null. */
export function normalizeColor(value: unknown): GameColor | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") {
    if (value === 1) return "white";
    if (value === 0 || value === 2) return "black";
    return null;
  }
  const s = String(value).trim().toLowerCase();
  if (s === "") return null;
  if (s === "1" || s === "w" || s === "white" || s === "weiss" || s === "weiß") {
    return "white";
  }
  if (s === "0" || s === "2" || s === "b" || s === "s" || s === "black" || s === "schwarz") {
    return "black";
  }
  return null;
}

/** Numeric points → the display token the archive shows. */
export function formatResultToken(
  pointsWhite: number | null,
  pointsBlack: number | null,
): string | null {
  if (pointsWhite === null && pointsBlack === null) return null;
  const w = pointsWhite ?? 0;
  const b = pointsBlack ?? 0;
  if (w === 1 && b === 0) return "1-0";
  if (w === 0 && b === 1) return "0-1";
  if (w === 0.5 && b === 0.5) return "½-½";
  if (w === 0 && b === 0) return "0-0";
  return `${formatPoints(w)}-${formatPoints(b)}`;
}

// Not reports/format formatScore: renders 0.5 as "½" and other fractions unrounded.
function formatPoints(value: number): string {
  if (value === 0.5) return "½";
  return Number.isInteger(value) ? String(value) : String(value);
}

export function mapGame(
  bundle: RawGameBundle,
  personLookup: PersonKeyLookup,
  tournamentLookup: TournamentRefLookup,
): GameMapResult {
  const legacyId = toIntOrNull(bundle.game.id);
  if (legacyId === null) return { kind: "skipped", reason: "no-legacy-id" };

  const tournamentId = toIntOrNull(bundle.game.idTournament);
  const tournament =
    tournamentId !== null ? tournamentLookup(tournamentId) : null;
  if (!tournament) return { kind: "skipped", reason: "unknown-tournament" };

  let whitePkz: string | null = null;
  let blackPkz: string | null = null;
  let whitePointsFromResults: number | null = null;
  let blackPointsFromResults: number | null = null;

  for (const res of bundle.results ?? []) {
    const color = normalizeColor(res.color);
    if (!color) continue;
    const personId = toIntOrNull(res.idPerson);
    const key = personId !== null ? (personLookup(personId) ?? null) : null;
    const points = toFloatOrNull(res.points);
    if (color === "white") {
      whitePkz = whitePkz ?? key;
      whitePointsFromResults = whitePointsFromResults ?? points;
    } else {
      blackPkz = blackPkz ?? key;
      blackPointsFromResults = blackPointsFromResults ?? points;
    }
  }

  // Orphan: neither side references a person we imported (missing `results`
  // rows, or both players dropped by the Datenschutz gate). Nothing to show,
  // nothing to join on — counted and dropped.
  if (!whitePkz && !blackPkz) {
    return { kind: "skipped", reason: "orphan-players" };
  }

  const pointsWhite =
    toFloatOrNull(bundle.display?.pointsWhite) ?? whitePointsFromResults;
  const pointsBlack =
    toFloatOrNull(bundle.display?.pointsBlack) ?? blackPointsFromResults;

  const result =
    toStringOrNull(bundle.display?.display) ??
    formatResultToken(pointsWhite, pointsBlack);
  if (!result) return { kind: "skipped", reason: "no-result" };

  return {
    kind: "mapped",
    game: {
      legacyId,
      tournamentLegacyId: tournament.legacyId,
      round: toIntOrNull(bundle.appointment?.round),
      board: toIntOrNull(bundle.game.board),
      whitePkz,
      blackPkz,
      result,
      pointsWhite,
      pointsBlack,
      playedOn: toDateOrNull(bundle.appointment?.appointment),
    },
  };
}
