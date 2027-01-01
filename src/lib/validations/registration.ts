import { missedRoundsSchema } from "@/lib/late-entry/missed-rounds";
import { z } from "zod";
import { contactEmail } from "./email";
import { isEmptyOrParseableDateString } from "./date-string";
import { ratingSchema } from "./rating";

export const registrantBlockSchema = z.object({
  registrantName: z.string().min(1).optional(),
  registrantRelationship: z.enum(["SELF", "PARENT", "COACH", "OTHER"]).default("SELF"),
  preferredLocale: z.string().optional(),
});

export const consentBlockSchema = z.object({
  acceptedRulesVersion: z.string().optional(),
  acceptedPrivacyVersion: z.string().optional(),
  photoConsent: z.boolean().default(false),
  profileConsent: z.boolean().default(false),
});

export const registrationFormSchema = z.object({
  name: z.string().trim().min(1, "Player name is required"),
  title: z.string().optional(),
  ratingNational: ratingSchema,
  ratingInternational: ratingSchema,
  fideId: z.string().optional(),
  nationalId: z.string().optional(),
  // Public endpoint: buildApprovedPlayerData later runs `new Date(birthDate)`
  // and persists it — an unparseable value becomes an Invalid Date, Prisma
  // throws, and the registration can never be approved (500 for the arbiter).
  // Reject such values at submission time instead: a year ("1966", the
  // Jahrgang; `new Date("1966")` is 1 January) or a real ISO calendar date
  // (src/lib/validations/date-string.ts). An impossible date, a bare short
  // number or free text is refused instead of being stored as another day.
  birthDate: z
    .string()
    .optional()
    .refine((v) => (v !== undefined && /^\d{4}$/.test(v)) || isEmptyOrParseableDateString(v), {
      message: "Invalid date",
    }),
  federation: z.string().optional(),
  sex: z.string().optional(),
  club: z.string().optional(),
  clubNumber: z.number().int().min(0).optional(),
  pkz: z.string().optional(),
  dwzIndex: z.number().int().optional(),
  // School grade (Klassenstufe) of a school tournament's registrant (F-B1):
  // kept only when the tournament is a school tournament
  // (src/lib/registration/school-grade.ts), carried into Player.klassenstufe
  // on approval.
  klassenstufe: z.string().trim().max(20).optional(),
  // Player journey bundle: optional consent + registrant block, embedded in playerData
  registrantName: z.string().optional(),
  registrantRelationship: z.enum(["SELF", "PARENT", "COACH", "OTHER"]).optional(),
  preferredLocale: z.string().optional(),
  acceptedRulesVersion: z.string().optional(),
  acceptedPrivacyVersion: z.string().optional(),
  photoConsent: z.boolean().optional(),
  profileConsent: z.boolean().optional(),
});

export type RegistrationFormValues = z.infer<typeof registrationFormSchema>;

export const registrationDefaults: RegistrationFormValues = {
  name: "",
  ratingNational: 0,
  ratingInternational: 0,
};

/** Bulk registration: one registrant submits multiple players at once. */
export const bulkRegistrationSchema = z.object({
  registrant: registrantBlockSchema,
  consents: consentBlockSchema,
  players: z.array(registrationFormSchema).min(1).max(20),
});

export type BulkRegistrationValues = z.infer<typeof bulkRegistrationSchema>;

/** A registration changed or withdrawn by whoever made it; `token` from the personal link, absent for an account. */
export const registrationManageSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("withdraw"), token: z.string().max(200).optional() }),
  z.object({ action: z.literal("update"), token: z.string().max(200).optional(), player: registrationFormSchema }),
]);

export const magicLinkRequestSchema = z.object({
  // An internationalized domain is accepted (src/lib/validations/email.ts).
  email: contactEmail("Please enter a valid email address"),
});

export const registrationApprovalSchema = z.object({
  status: z.enum(["APPROVED", "REJECTED"]),
  rejectionNote: z.string().optional(),
});

/**
 * A player registration's approval: after the start, the rounds the late
 * entrant missed (bye rows; docs/plans/arbiter-flexibility.md Phase 4) and
 * acknowledgements (FIDE mode).
 */
export const playerRegistrationApprovalSchema = registrationApprovalSchema.extend({
  missedRounds: missedRoundsSchema.optional(),
  acknowledge: z.array(z.string()).optional(),
  breakGlass: z.boolean().optional(),
});

/**
 * A team registration's approval: after the start of a Swiss team tournament,
 * the rounds the late team missed (`BYE` = the pairing bye, `ZERO_POINT_BYE` =
 * nothing; like `POST …/teams`). FIDE mode is Swiss-individual only, so no
 * acknowledgements.
 */
export const teamRegistrationApprovalSchema = registrationApprovalSchema.extend({
  missedRounds: missedRoundsSchema.optional(),
});

/**
 * Bulk approve / reject. An approval after the start gives every approved
 * entrant the same missed rounds (like `POST …/players/bulk`), with the
 * acknowledgements of the single approval (FIDE mode).
 */
export const bulkRegistrationActionSchema = z.object({
  ids: z.array(z.string()).min(1),
  status: z.enum(["APPROVED", "REJECTED"]),
  rejectionNote: z.string().optional(),
  missedRounds: missedRoundsSchema.optional(),
  acknowledge: z.array(z.string()).optional(),
  breakGlass: z.boolean().optional(),
});
