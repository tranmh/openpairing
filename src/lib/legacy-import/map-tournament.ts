import { toDateOrNull, toIntOrNull, toStringOrNull } from "./coerce";

/**
 * `portal64_bdw.tournamentmaster` → `LegacyDwzTournament`.
 *
 * `idOrganisation` points at `mvdsb.organisation`; we store the human-facing
 * VKZ instead of the legacy surrogate id so the archive joins onto `Club`
 * (`clubKey = "vkz:<code>"`) and `RatingListEntry.nationalId` without carrying
 * the legacy id space forward. The resolver is injected — the ETL prefetches
 * the (small) organisation table into a Map.
 */

export interface RawTournamentRow {
  id: number | string;
  tname?: string | null;
  tcode?: string | null;
  rounds?: number | string | null;
  finishedOn?: Date | string | null;
  computedOn?: Date | string | null;
  idOrganisation?: number | string | null;
}

export type OrganisationVkzLookup = (
  organisationId: number,
) => string | null | undefined;

export interface MappedTournament {
  legacyId: number;
  tcode: string | null;
  name: string;
  organisationVkz: string | null;
  rounds: number | null;
  finishedOn: Date | null;
  computedOn: Date | null;
  /**
   * `computedOn ?? finishedOn` — denormalized onto every evaluation of this
   * tournament as `LegacyDwzEvaluation.observedAt` (see map-evaluation.ts).
   */
  observedAt: Date | null;
}

export type TournamentMapResult =
  | { kind: "mapped"; tournament: MappedTournament }
  | { kind: "skipped"; reason: "no-legacy-id" };

export function mapTournament(
  row: RawTournamentRow,
  organisationLookup?: OrganisationVkzLookup,
): TournamentMapResult {
  const legacyId = toIntOrNull(row.id);
  if (legacyId === null) return { kind: "skipped", reason: "no-legacy-id" };

  const tcode = toStringOrNull(row.tcode);
  const orgId = toIntOrNull(row.idOrganisation);
  const finishedOn = toDateOrNull(row.finishedOn);
  const computedOn = toDateOrNull(row.computedOn);

  return {
    kind: "mapped",
    tournament: {
      legacyId,
      tcode,
      // NOT NULL: fall back to the tournament code, then to the legacy id, so
      // the archive listing never renders an empty row.
      name: toStringOrNull(row.tname) ?? tcode ?? `Turnier ${legacyId}`,
      organisationVkz:
        orgId !== null ? (toStringOrNull(organisationLookup?.(orgId)) ?? null) : null,
      rounds: toIntOrNull(row.rounds),
      finishedOn,
      computedOn,
      observedAt: computedOn ?? finishedOn,
    },
  };
}
