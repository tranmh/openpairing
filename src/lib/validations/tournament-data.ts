import { roundPhasesText } from "@/lib/round-phases/phases";
import { Prisma } from "@/generated/prisma/client";
import type { TournamentFormValues } from "./tournament";
import { generateSlug } from "@/lib/slug";
import { sanitize } from "@/lib/description/sanitize";

/**
 * Transforms validated tournament form values into data suitable for Prisma.
 * Converts date strings to Date objects and empty strings to null for
 * nullable unique fields. Always ensures a publicSlug is set: the requested
 * one, else the tournament's current one (`current`, on update), else a new
 * one from the name.
 */
export function toTournamentDbData(
  validated: TournamentFormValues,
  current?: { publicSlug: string | null } | null,
) {
  return {
    ...validated,
    dateFrom: validated.dateFrom ? new Date(validated.dateFrom) : null,
    dateTo: validated.dateTo ? new Date(validated.dateTo) : null,
    cutoffDate: validated.cutoffDate ? new Date(validated.cutoffDate) : null,
    registrationDeadline: validated.registrationDeadline
      ? new Date(validated.registrationDeadline)
      : null,
    email: validated.email || null,
    // An update that leaves the slug out keeps the public URL (altbach-day
    // FINDING-08: a settings PUT without it once gave a running tournament a
    // new slug, breaking every public link, QR code and kiosk URL).
    // A match is one round of two players: registration is full after them.
    rounds: validated.isMatch ? 1 : validated.rounds,
    registrationMaxPlayers: validated.isMatch ? 2 : validated.registrationMaxPlayers,
    publicSlug: validated.publicSlug || current?.publicSlug || generateSlug(validated.name),
    eventId: validated.eventId || null,
    // Team leagues: "" (the form's "none") is no division above.
    parentDivisionId: validated.parentDivisionId || null,
    playoffDivisionId: validated.playoffDivisionId || null,
    // A JSON column is emptied with Prisma's own null; no round named = empty.
    koRoundGames:
      validated.koRoundGames === undefined ? undefined : validated.koRoundGames && Object.keys(validated.koRoundGames).length > 0 ? validated.koRoundGames : Prisma.DbNull,
    // Stored as JSON text; no section = one format.
    matchSections: sectionsText(validated.matchSections),
    koRoundSections: sectionsText(validated.koRoundSections),
    encounterSections: sectionsText(validated.encounterSections),
    roundPhases: validated.roundPhases === undefined ? undefined : roundPhasesText(validated.roundPhases),
    descriptionDe: validated.descriptionDe ? sanitize(validated.descriptionDe) : null,
    descriptionEn: validated.descriptionEn ? sanitize(validated.descriptionEn) : null,
  };
}

function sectionsText(value: object | null | undefined): string | null | undefined {
  if (value === undefined) return undefined;
  return value && Object.keys(value).length > 0 ? JSON.stringify(value) : null;
}

/**
 * The data of a settings PUT (`PUT /api/tournaments/[id]`, follow-up F-A6 of
 * Altbach FINDING-08): only the fields the body names. An omitted field
 * keeps its stored value; a field sent as `null` or `""` (where the schema
 * accepts it) is cleared. Before, the mapper and the schema defaults turned
 * an omitted field into a write: `eventId` → null (detached from its event),
 * `descriptionDe` / `descriptionEn` → null, `dateFrom` / `dateTo` /
 * `registrationDeadline` / `email` → null, `visibility` → PUBLISHED (a draft
 * went public), `fideRatingType` → FIDE_STANDARD. Every other optional field
 * already stayed untouched when omitted (undefined is no write); the required
 * fields cannot be omitted (400). The create path keeps `toTournamentDbData`.
 */
export function toTournamentUpdateData(
  validated: TournamentFormValues,
  body: object,
  current?: { publicSlug: string | null } | null,
): Partial<ReturnType<typeof toTournamentDbData>> {
  const full = toTournamentDbData(validated, current);
  const sent = new Set(Object.keys(body));
  return Object.fromEntries(Object.entries(full).filter(([key]) => sent.has(key))) as Partial<typeof full>;
}
