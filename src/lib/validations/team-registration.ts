import { z } from "zod";
import {
  registrationFormSchema,
  registrantBlockSchema,
  consentBlockSchema,
} from "./registration";

/**
 * One roster entry of a captain's team submission. Same player fields as the
 * individual registration (so the approval path reuses
 * `buildApprovedPlayerData` unchanged) minus the per-player registrant/consent
 * fields — a team submission carries ONE registrant (the captain) and ONE
 * consent block for the whole roster.
 */
export const teamRegistrationPlayerSchema = registrationFormSchema.omit({
  registrantName: true,
  registrantRelationship: true,
  preferredLocale: true,
  acceptedRulesVersion: true,
  acceptedPrivacyVersion: true,
  photoConsent: true,
  profileConsent: true,
});

export type TeamRegistrationPlayerValues = z.infer<
  typeof teamRegistrationPlayerSchema
>;

/**
 * A captain's whole-team submission. `players` is in board order (index 0 =
 * board 1). The 20-player cap mirrors the bulk individual registration cap —
 * generous enough for any board count plus reserves.
 */
export const teamRegistrationSchema = z.object({
  teamName: z.string().trim().min(1, "Team name is required").max(200),
  teamShortName: z.string().max(50).optional(),
  captainName: z.string().max(200).optional(),
  players: z.array(teamRegistrationPlayerSchema).min(1).max(20),
  registrant: registrantBlockSchema.optional(),
  consents: consentBlockSchema,
});

export type TeamRegistrationValues = z.infer<typeof teamRegistrationSchema>;
