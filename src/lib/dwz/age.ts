// src/lib/dwz/age.ts
//
// The age the DWZ preview takes for its E coefficient (src/lib/dwz/loader.ts):
// whole years of 365.2425 days between the birth date and the reference date;
// null without a birth date (the preview then counts an adult) or for a birth
// date after the reference date. Pure; shared with the DWZ engine test report
// (official/evaluate-tournament.ts) so its preview column matches the preview.
export function ageFromBirthDate(
  birthDate: Date | null,
  reference: Date,
): number | null {
  if (!birthDate) return null;
  const ms = reference.getTime() - birthDate.getTime();
  if (ms < 0) return null;
  return Math.floor(ms / (365.2425 * 24 * 60 * 60 * 1000));
}
