import crypto from "node:crypto";

export const ERASURE_GRACE_DAYS = 7;

export function computeExecuteAt(now: Date = new Date()): Date {
  return new Date(now.getTime() + ERASURE_GRACE_DAYS * 24 * 60 * 60 * 1000);
}

/**
 * Anonymized PII fields for a Player row whose profile has been erased.
 * Keeps the row alive (so crosstable history is preserved per legitimate-
 * interest carve-out) but strips identifying data.
 */
export interface AnonymizedPlayerFields {
  name: string;
  email: null;
  nationalId: null;
  pkz: null;
  dwzIndex: null;
  fideId: null;
  birthDate: null;
  preferredLocale: "de";
  profileConsent: "OPT_OUT";
  registeredBy: null;
  withdrawnReason: null;
  // Free-text notes may name or describe the person.
  publicRemark: null;
  staffRemark: null;
}

export function anonymizedPlayerFields(profileKey: string): AnonymizedPlayerFields {
  // Generate a stable but non-reversible hash so multiple anonymized players
  // from the same profile carry the same display name across tournaments.
  const hash = crypto.createHash("sha256").update(profileKey).digest("hex").slice(0, 6);
  return {
    name: `Anonym-${hash}`,
    email: null,
    nationalId: null,
    pkz: null,
    dwzIndex: null,
    fideId: null,
    birthDate: null,
    preferredLocale: "de",
    profileConsent: "OPT_OUT",
    registeredBy: null,
    withdrawnReason: null,
    publicRemark: null,
    staffRemark: null,
  };
}

export function isErasureExecutable(
  request: { executeAt: Date; executedAt: Date | null; cancelledAt: Date | null },
  now: Date = new Date()
): boolean {
  if (request.cancelledAt) return false;
  if (request.executedAt) return false;
  return now.getTime() >= request.executeAt.getTime();
}

function getErasureSecret(): string {
  // Production must fail closed — a deploy without NEXTAUTH_SECRET would
  // otherwise sign every erasure receipt with a publicly-known constant.
  const explicit = process.env.NEXTAUTH_SECRET;
  if (explicit) return explicit;
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "NEXTAUTH_SECRET must be set in production — refusing to sign erasure receipts with a known constant",
    );
  }
  return "dev-erasure-secret";
}

export function generateErasureSignature(profileKey: string, requestedAt: Date): string {
  return crypto
    .createHmac("sha256", getErasureSecret())
    .update(`${profileKey}|${requestedAt.toISOString()}`)
    .digest("base64url");
}
