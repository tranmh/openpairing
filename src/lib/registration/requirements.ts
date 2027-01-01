/**
 * What a tournament demands of a self-registration
 * (docs/plans/self-registration-v2.md). Pure: the form and the server share it.
 * The arbiter's own entry is never checked.
 */
export const REGISTRATION_FIELDS = ["FIDE_ID", "CLUB", "BIRTH_YEAR", "FEDERATION"] as const;
export type RegistrationField = (typeof REGISTRATION_FIELDS)[number];

/** The form field that answers a requirement. */
export const FIELD_OF = { FIDE_ID: "fideId", CLUB: "club", BIRTH_YEAR: "birthDate", FEDERATION: "federation" } as const satisfies Record<RegistrationField, string>;

export interface RequirementInput {
  name: string;
  fideId?: string | null;
  club?: string | null;
  birthDate?: string | null;
  federation?: string | null;
}

/** The stored list, unknown entries left out. */
export function requiredFields(stored: readonly string[] | null | undefined): RegistrationField[] {
  return REGISTRATION_FIELDS.filter((f) => stored?.includes(f));
}

export const isFideIdShaped = (value: string | null | undefined) => /^\d{3,12}$/.test(value?.trim() ?? "");

function given(player: RequirementInput, field: RegistrationField, now: Date): boolean {
  if (field === "FIDE_ID") return isFideIdShaped(player.fideId);
  if (field === "BIRTH_YEAR") {
    const year = Number(/^(\d{4})(-|$)/.exec(player.birthDate?.trim() ?? "")?.[1]);
    return year >= 1900 && year <= now.getFullYear();
  }
  return Boolean(player[FIELD_OF[field]]?.trim());
}

export function missingFields(player: RequirementInput, required: readonly RegistrationField[], now = new Date()): RegistrationField[] {
  return required.filter((f) => !given(player, f, now));
}
