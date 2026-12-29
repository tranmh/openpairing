/**
 * Zod schemas of the squad lists and match lineups (docs/plans/team-leagues.md,
 * Phase 4): a squad entry and its changes, a club's rank order, the season's
 * squad settings, a division's lineup rules, a lineup submission and a team's
 * participation confirmation. Forms reuse them through `@hookform/resolvers`.
 */
import { z } from "zod";
import { isValidBirthDateInput } from "./player";
import { isParseableDateString } from "./date-string";
import { ratingSchema } from "./rating";

const acknowledge = z.array(z.string().max(64)).max(30).optional();
const id = z.string().min(1).max(64);
const optionalText = (max: number) => z.string().trim().max(max).nullable().optional();
/** A calendar day (`YYYY-MM-DD`) or an ISO date-time; null clears it. */
const day = z
  .string()
  .trim()
  .refine((v) => isParseableDateString(v), { message: "A date (YYYY-MM-DD)" })
  .nullable()
  .optional();

/** The person of a squad entry: the identity keys `isSamePerson` compares, ratings, title. */
const personFields = {
  name: z.string().trim().min(1).max(200),
  birthDate: z
    .string()
    .trim()
    .refine((v) => v === "" || isValidBirthDateInput(v), { message: "Enter a year (e.g. 1966) or a full date (YYYY-MM-DD)" })
    .nullable()
    .optional(),
  fideId: optionalText(20),
  nationalId: optionalText(40),
  pkz: optionalText(20),
  dwzIndex: z.number().int().min(0).max(9999).nullable().optional(),
  email: optionalText(254),
  title: optionalText(10),
  federation: optionalText(10),
  sex: optionalText(10),
  ratingNational: ratingSchema.optional(),
  ratingInternational: ratingSchema.optional(),
};

/**
 * The squad facts of an entry: regular of club team `teamNumber`, reserve of
 * club team `reserveTeamNumber` at place `reserveRank` among its reserves
 * (league WTO port, phase 2; SVW WTO § 12 (3): one team as a regular, one
 * other as a reserve). Both teams null = on no team's list.
 */
const squadFacts = {
  teamNumber: z.number().int().min(1).max(30).nullable().optional(),
  reserveTeamNumber: z.number().int().min(1).max(30).nullable().optional(),
  reserveRank: z.number().int().min(1).max(99).nullable().optional(),
  isGuest: z.boolean().optional(),
  validFrom: day,
  validUntil: day,
};

const validRange = <T extends { validFrom?: string | null; validUntil?: string | null }>(v: T) =>
  !v.validFrom || !v.validUntil || v.validFrom.slice(0, 10) <= v.validUntil.slice(0, 10);

/**
 * A new squad entry. `rank` omitted = after the club's last entry;
 * `approve: true` = the director approves it at once.
 */
export const squadEntryCreateSchema = z
  .object({
    leagueClubId: id,
    rank: z.number().int().min(1).max(999).optional(),
    ...personFields,
    ...squadFacts,
    approve: z.boolean().optional(),
    acknowledge,
  })
  .refine(validRange, { message: "The end of the validity lies before its start", path: ["validUntil"] });
export type SquadEntryCreate = z.infer<typeof squadEntryCreateSchema>;

/** A change of an entry; `status` is the director's decision. */
export const squadEntryPatchSchema = z
  .object(personFields)
  .partial()
  .extend({
    ...squadFacts,
    status: z.enum(["PENDING", "APPROVED", "REJECTED"]).optional(),
    acknowledge,
  })
  .refine(validRange, { message: "The end of the validity lies before its start", path: ["validUntil"] });
export type SquadEntryPatch = z.infer<typeof squadEntryPatchSchema>;

/** A club's squad list in its new order (every entry of the club, once). */
export const squadOrderSchema = z.object({
  leagueClubId: id,
  entryIds: z.array(id).min(1).max(999),
  acknowledge,
});

/**
 * The season's squad settings (null clears a rule). The guest quota, lock-in
 * and lists per player are division rules since the WTO port
 * (`divisionLineupRulesSchema`, `divisionSquadRulesSchema`).
 */
export const squadSettingsSchema = z.object({
  squadDeadline: day,
  participationDeadline: day,
});
export type SquadSettings = z.infer<typeof squadSettingsSchema>;

export { divisionLineupRulesSchema, type DivisionLineupRulesInput } from "./lineup-rules";

/**
 * One side's lineup: the staffed boards, each with a squad entry (the
 * player is materialised from it) or a player of the team (outside the
 * squad list). A board left empty is absent; an empty list = the team did
 * not come.
 */
export const lineupSubmitSchema = z.object({
  entries: z
    .array(
      z
        .object({
          board: z.number().int().min(1).max(30),
          squadEntryId: id.nullable().optional(),
          playerId: id.nullable().optional(),
        })
        .refine((e) => Boolean(e.squadEntryId) !== Boolean(e.playerId), {
          message: "A squad entry or a player, one of the two",
        }),
    )
    .max(30)
    .refine((list) => new Set(list.map((e) => e.board)).size === list.length, { message: "One player per board" })
    // One player on one board only (review finding m1: the `duplicate` rule
    // is not switchable — the submission itself refuses it).
    .refine(
      (list) => {
        const ids = list.map((e) => (e.squadEntryId ? `s:${e.squadEntryId}` : `p:${e.playerId}`));
        return new Set(ids).size === ids.length;
      },
      { message: "One board per player" },
    ),
  acknowledge,
});
export type LineupSubmit = z.infer<typeof lineupSubmitSchema>;

/** A team's participation confirmation (true = confirmed now, false = withdrawn). */
export const participationSchema = z.object({
  confirmed: z.boolean(),
  acknowledge,
});

/**
 * The squad list editor's entry form (strings of the inputs, "" = empty);
 * `entryBody` (components/league/squads/squad-logic.ts) turns it into the
 * request body the schemas above check again on the server.
 */
export const squadEntryFormSchema = z
  .object({
    name: z.string().trim().min(1).max(200),
    birthDate: z
      .string()
      .trim()
      .refine((v) => v === "" || isValidBirthDateInput(v), { message: "Enter a year (e.g. 1966) or a full date (YYYY-MM-DD)" }),
    fideId: z.string().trim().max(20),
    nationalId: z.string().trim().max(40),
    ratingNational: z.string().trim().regex(/^\d{0,4}$/, { message: "0..4000" }),
    teamNumber: z.string().trim().regex(/^([1-9]|[12]\d|30)?$/, { message: "1..30" }),
    reserveTeamNumber: z.string().trim().regex(/^([1-9]|[12]\d|30)?$/, { message: "1..30" }),
    reserveRank: z.string().trim().regex(/^([1-9]\d?)?$/, { message: "1..99" }),
    isGuest: z.boolean(),
    validFrom: z.string().trim().refine((v) => v === "" || isParseableDateString(v), { message: "A date (YYYY-MM-DD)" }),
    validUntil: z.string().trim().refine((v) => v === "" || isParseableDateString(v), { message: "A date (YYYY-MM-DD)" }),
  })
  .refine(validRange, { message: "The end of the validity lies before its start", path: ["validUntil"] })
  .refine((v) => v.teamNumber === "" || v.teamNumber !== v.reserveTeamNumber, { message: "A reserve of another team than the own", path: ["reserveTeamNumber"] });

/** The season settings form (strings of the inputs, "" = no rule). */
export const squadSettingsFormSchema = z.object({
  squadDeadline: z.string().trim().refine((v) => v === "" || isParseableDateString(v), { message: "A date (YYYY-MM-DD)" }),
  participationDeadline: z.string().trim().refine((v) => v === "" || isParseableDateString(v), { message: "A date (YYYY-MM-DD)" }),
});
export type SquadSettingsFormValues = z.infer<typeof squadSettingsFormSchema>;
