import { toDateOrNull, toIntOrNull, toStringOrNull } from "./coerce";
import type { PersonKeyLookup } from "./map-evaluation";
import type { OrganisationVkzLookup } from "./map-tournament";

/**
 * `mvdsb.mitgliedschaft` (+ `organisation`) → `LegacyMembership`.
 *
 * One row per club-membership period. `bis` null means the period was still
 * open when the dump was taken. Persons dropped by the Datenschutz gate don't
 * resolve, so their memberships are suppressed with them.
 */

export interface RawMembershipRow {
  id: number | string;
  person?: number | string | null;
  organisation?: number | string | null;
  spielernummer?: number | string | null;
  von?: Date | string | null;
  bis?: Date | string | null;
  stat1?: string | number | null;
  stat2?: string | number | null;
  status?: string | number | null;
}

export interface MappedMembership {
  legacyId: number;
  pkz: string;
  clubVkz: string;
  spielernummer: string | null;
  von: Date | null;
  bis: Date | null;
}

export type MembershipMapResult =
  | { kind: "mapped"; membership: MappedMembership }
  | {
      kind: "skipped";
      reason: "no-legacy-id" | "unknown-person" | "unknown-club";
    };

export function mapMembership(
  row: RawMembershipRow,
  personLookup: PersonKeyLookup,
  organisationLookup: OrganisationVkzLookup,
): MembershipMapResult {
  const legacyId = toIntOrNull(row.id);
  if (legacyId === null) return { kind: "skipped", reason: "no-legacy-id" };

  const personId = toIntOrNull(row.person);
  const pkz = personId !== null ? personLookup(personId) : null;
  if (!pkz) return { kind: "skipped", reason: "unknown-person" };

  const orgId = toIntOrNull(row.organisation);
  const clubVkz = orgId !== null ? toStringOrNull(organisationLookup(orgId)) : null;
  if (!clubVkz) return { kind: "skipped", reason: "unknown-club" };

  return {
    kind: "mapped",
    membership: {
      legacyId,
      pkz,
      clubVkz,
      spielernummer: toStringOrNull(row.spielernummer),
      von: toDateOrNull(row.von),
      bis: toDateOrNull(row.bis),
    },
  };
}
