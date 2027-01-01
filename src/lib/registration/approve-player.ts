/**
 * Shared registration-approval logic used by BOTH the single-registration
 * PATCH route (`registrations/[registrationId]`) and the bulk-approval POST
 * route (`registrations/bulk`). Extracted so the two entry points cannot
 * silently diverge again — see the bulk-vs-single approval bug: the bulk
 * route used to build its own ad-hoc `Player` row from raw JSON casts,
 * dropping `entryFeeStatus` (always fell back to the schema default
 * `UNPAID` regardless of `tournament.defaultFeeStatus`), `userId` linking,
 * consents, `preferredLocale`, and `registeredBy`.
 *
 * Every DB call goes through the passed-in `Prisma.TransactionClient | db`
 * executor so callers can run this inside a `$transaction` (bulk route) or
 * against the plain singleton (tests / call sites that don't need a tx).
 */
import type { Prisma, FeeStatus, PrismaClient, Registration } from "@/generated/prisma/client";
import {
  registrationFormSchema,
  type RegistrationFormValues,
} from "@/lib/validations/registration";

type Executor = PrismaClient | Prisma.TransactionClient;

/** Raised when `registration.playerData` fails `registrationFormSchema`. */
export class InvalidRegistrationDataError extends Error {
  constructor(public readonly registrationId: string, cause: unknown) {
    super(`Registration ${registrationId} has invalid playerData`);
    this.cause = cause;
  }
}

/**
 * Parse `registration.playerData` with `registrationFormSchema`. Throws
 * `InvalidRegistrationDataError` on failure — callers decide whether that
 * means "reject the whole request" (bulk, validated up front) or "400 this
 * one registration" (single route).
 */
export function parseRegistrationPlayerData(
  registrationId: string,
  playerData: unknown,
): RegistrationFormValues {
  try {
    return registrationFormSchema.parse(playerData);
  } catch (err) {
    throw new InvalidRegistrationDataError(registrationId, err);
  }
}

/**
 * Journey-bundle fields the public registration endpoint stashes alongside
 * the player schema fields in the same JSON envelope (`_userId`,
 * `_consents`, `_registrant`, `_preferredLocale`). Pulled out here so both
 * routes read them identically.
 */
export interface RegistrationEnvelope {
  userId: string | null;
  /** The address was typed in, not proven: no account is linked by it. */
  addressUnverified?: boolean;
  registrant: Record<string, unknown> | null;
  preferredLocale: string;
  acceptedRulesVersion: string | null;
  acceptedPrivacyVersion: string | null;
  photoConsent: boolean;
  profileConsent: boolean;
}

export function readRegistrationEnvelope(
  rawPlayerData: unknown,
): RegistrationEnvelope {
  const rawJson = (rawPlayerData ?? {}) as Record<string, unknown>;
  const consents =
    (rawJson._consents as Record<string, unknown> | undefined) ?? {};
  const registrant =
    (rawJson._registrant as Record<string, unknown> | undefined) ?? null;
  const preferredLocale =
    (rawJson._preferredLocale as string | undefined) ?? "de";
  const userId = (rawJson._userId as string | undefined) ?? null;

  return {
    userId,
    ...(rawJson._addressUnverified === true ? { addressUnverified: true } : {}),
    registrant,
    preferredLocale,
    acceptedRulesVersion:
      (consents.acceptedRulesVersion as string | undefined) ?? null,
    acceptedPrivacyVersion:
      (consents.acceptedPrivacyVersion as string | undefined) ?? null,
    photoConsent: (consents.photoConsent as boolean | undefined) ?? false,
    profileConsent: (consents.profileConsent as boolean | undefined) ?? false,
  };
}

/**
 * Resolve the User to link the new Player to: `_userId` from the envelope
 * (set by the public registration endpoint for logged-in registrants) or,
 * failing that, a case-insensitive email match against existing Users
 * (covers legacy Registration rows created before Phase B).
 */
export async function resolveUserIdForRegistration(
  executor: Executor,
  envelopeUserId: string | null,
  email: string | null | undefined,
  addressUnverified = false,
): Promise<string | null> {
  if (envelopeUserId) return envelopeUserId;
  if (!email || addressUnverified) return null;

  const matched = await executor.user.findUnique({
    where: { email: email.toLowerCase().trim() },
    select: { id: true },
  });
  return matched?.id ?? null;
}

export interface PlayerCreateContext {
  tournamentId: string;
  defaultFeeStatus: FeeStatus;
  startingRank: number;
  roundsExist: boolean;
  email: string | null | undefined;
  /** The entry fee the registration fixed (src/lib/fees/tiers.ts). */
  fee?: Pick<Registration, "feeAmount" | "feeTier"> | null;
}

/**
 * Build the `Player.create` `data` object shared by both approval routes.
 * Pure — no DB access — so it's trivially unit-testable and guarantees the
 * two routes cannot drift on which fields get set.
 */
export function buildApprovedPlayerData(
  playerData: RegistrationFormValues,
  envelope: RegistrationEnvelope,
  userId: string | null,
  ctx: PlayerCreateContext,
): Prisma.PlayerUncheckedCreateInput {
  return {
    name: playerData.name,
    email: ctx.email,
    title: playerData.title || undefined,
    ratingNational: playerData.ratingNational ?? 0,
    ratingInternational: playerData.ratingInternational ?? 0,
    ...(ctx.roundsExist
      ? {
          ratingNationalAtStart: playerData.ratingNational ?? 0,
          ratingInternationalAtStart: playerData.ratingInternational ?? 0,
        }
      : {}),
    fideId: playerData.fideId || undefined,
    nationalId: playerData.nationalId || undefined,
    birthDate: playerData.birthDate ? new Date(playerData.birthDate) : undefined,
    federation: playerData.federation || undefined,
    sex: playerData.sex || undefined,
    club: playerData.club || undefined,
    clubNumber: playerData.clubNumber ?? undefined,
    pkz: playerData.pkz || undefined,
    dwzIndex: playerData.dwzIndex ?? undefined,
    klassenstufe: playerData.klassenstufe || undefined,
    startingRank: ctx.startingRank,
    tournamentId: ctx.tournamentId,
    // Phase B: link the Player to the registrant's User row.
    userId,
    // Journey-bundle fields
    preferredLocale: envelope.preferredLocale,
    registeredBy: envelope.registrant
      ? JSON.parse(JSON.stringify(envelope.registrant))
      : undefined,
    acceptedRulesVersion: envelope.acceptedRulesVersion,
    acceptedPrivacyVersion: envelope.acceptedPrivacyVersion,
    photoConsent: envelope.photoConsent,
    profileConsent: envelope.profileConsent ? "OPT_IN" : "NONE",
    // Nothing to pay: nothing is open.
    entryFeeStatus: ctx.fee?.feeAmount != null && Number(ctx.fee.feeAmount) === 0 ? "WAIVED" : ctx.defaultFeeStatus,
    ...(ctx.fee?.feeAmount != null ? { feeAmount: ctx.fee.feeAmount, feeTier: ctx.fee.feeTier as Prisma.InputJsonValue } : {}),
  };
}

/**
 * Phase B §B4 auto-claim: best-effort, non-blocking. Failures are logged
 * and swallowed — they must never roll back an approval that already
 * committed. Mirrors the single-approval route's inline logic exactly.
 */
export async function autoClaimProfileForApproval(
  userId: string | null,
  registrant: Record<string, unknown> | null,
  player: {
    fideId: string | null;
    pkz: string | null;
    dwzIndex: number | null;
    nationalId: string | null;
    email: string | null;
  },
): Promise<void> {
  if (!userId) return;
  try {
    const { shouldAutoClaim, autoClaimMatchingProfile } = await import(
      "@/lib/profile/user-resolver"
    );
    const { derivePlayerProfileKey } = await import("@/lib/profile/key");
    const relationship =
      (registrant?.registrantRelationship as
        | "SELF"
        | "PARENT"
        | "COACH"
        | "OTHER"
        | undefined) ?? null;
    if (!shouldAutoClaim(relationship)) return;
    const profileKey = derivePlayerProfileKey(player);
    if (!profileKey) return;
    await autoClaimMatchingProfile(profileKey, userId);
  } catch (err) {
    console.error(
      "[registration approval] auto-claim failed (non-blocking):",
      err,
    );
  }
}
