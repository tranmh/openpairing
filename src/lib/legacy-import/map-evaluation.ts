import { toFloatOrNull, toIntOrNull } from "./coerce";

/**
 * `portal64_bdw.evaluation` → `LegacyDwzEvaluation`.
 *
 * The row carries legacy surrogate ids only (`idPerson`, `idMaster`); both are
 * translated through injected lookups so the mapper stays pure:
 *
 *  - `idPerson` → the identity key produced by map-person.ts (PKZ or the
 *    `VKZ-Spielernummer` fallback). A person dropped by the Datenschutz gate
 *    simply doesn't resolve, which suppresses their evaluations too.
 *  - `idMaster` → the tournament's `legacyId` plus its `observedAt`
 *    (`computedOn ?? finishedOn`), denormalized onto the evaluation so
 *    per-player history queries and the WP2 flatten need no join.
 *
 * The output references the tournament by **legacyId**, not by the Postgres
 * cuid: the loader resolves the FK server-side with
 * `JOIN "LegacyDwzTournament" ON "legacyId" = …`, which keeps the whole import
 * streamable and idempotent.
 */

export interface RawEvaluationRow {
  id: number | string;
  idMaster?: number | string | null;
  idPerson?: number | string | null;
  eCoefficient?: number | string | null;
  we?: number | string | null;
  achievement?: number | string | null;
  level?: number | string | null;
  games?: number | string | null;
  unratedGames?: number | string | null;
  points?: number | string | null;
  dwzOld?: number | string | null;
  dwzOldIndex?: number | string | null;
  dwzNew?: number | string | null;
  dwzNewIndex?: number | string | null;
}

export type PersonKeyLookup = (personId: number) => string | null | undefined;

export interface TournamentRef {
  legacyId: number;
  observedAt: Date | null;
}

export type TournamentRefLookup = (
  tournamentId: number,
) => TournamentRef | null | undefined;

export interface MappedEvaluation {
  legacyId: number;
  pkz: string;
  tournamentLegacyId: number;
  dwzOld: number;
  dwzOldIndex: number;
  dwzNew: number;
  dwzNewIndex: number;
  games: number;
  unratedGames: number | null;
  points: number;
  we: number | null;
  eCoefficient: number | null;
  achievement: number | null;
  level: number | null;
  observedAt: Date | null;
}

export type EvaluationMapResult =
  | { kind: "mapped"; evaluation: MappedEvaluation }
  | {
      kind: "skipped";
      reason:
        | "no-legacy-id"
        | "unknown-person"
        | "unknown-tournament"
        | "no-rating";
    };

export function mapEvaluation(
  row: RawEvaluationRow,
  personLookup: PersonKeyLookup,
  tournamentLookup: TournamentRefLookup,
): EvaluationMapResult {
  const legacyId = toIntOrNull(row.id);
  if (legacyId === null) return { kind: "skipped", reason: "no-legacy-id" };

  const personId = toIntOrNull(row.idPerson);
  const pkz = personId !== null ? personLookup(personId) : null;
  if (!pkz) return { kind: "skipped", reason: "unknown-person" };

  const masterId = toIntOrNull(row.idMaster);
  const tournament = masterId !== null ? tournamentLookup(masterId) : null;
  if (!tournament) return { kind: "skipped", reason: "unknown-tournament" };

  const dwzNew = toIntOrNull(row.dwzNew);
  const dwzOld = toIntOrNull(row.dwzOld);
  // A row without a resulting DWZ carries no information for the archive or
  // for WP2's rating history — legacy placeholder rows exist with 0/NULL.
  if (dwzNew === null || dwzNew <= 0) {
    return { kind: "skipped", reason: "no-rating" };
  }

  return {
    kind: "mapped",
    evaluation: {
      legacyId,
      pkz,
      tournamentLegacyId: tournament.legacyId,
      // dwzOld is 0 for a player's first ever evaluation ("unrated start").
      dwzOld: dwzOld ?? 0,
      dwzOldIndex: toIntOrNull(row.dwzOldIndex) ?? 0,
      dwzNew,
      dwzNewIndex: toIntOrNull(row.dwzNewIndex) ?? 0,
      games: toIntOrNull(row.games) ?? 0,
      unratedGames: toIntOrNull(row.unratedGames),
      points: toFloatOrNull(row.points) ?? 0,
      we: toFloatOrNull(row.we),
      eCoefficient: toIntOrNull(row.eCoefficient),
      achievement: toFloatOrNull(row.achievement),
      level: toIntOrNull(row.level),
      observedAt: tournament.observedAt,
    },
  };
}
