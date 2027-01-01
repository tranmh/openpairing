import crypto from "node:crypto";
import { db } from "@/lib/db";
import type { EmailPreferenceKind } from "@/generated/prisma/client";

function getSecret(): string {
  // Read at call time so tests can swap secrets across HMAC operations.
  // In production, REFUSE to fall back to the constant — a deploy without
  // NEXTAUTH_SECRET would otherwise sign every unsubscribe URL with a
  // publicly-known string, making them universally forgeable.
  const explicit = process.env.UNSUBSCRIBE_SECRET || process.env.NEXTAUTH_SECRET;
  if (explicit) return explicit;
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "NEXTAUTH_SECRET (or UNSUBSCRIBE_SECRET) must be set in production — refusing to sign unsubscribe tokens with a known constant",
    );
  }
  return "dev-unsubscribe-secret";
}

/** The server's signature of a text; each kind of link starts its text with its own word. */
export function sign(payload: string): string {
  return crypto.createHmac("sha256", getSecret()).update(payload).digest("base64url");
}

export interface UnsubscribeTokenPayload {
  email: string;
  kind: EmailPreferenceKind;
  exp?: number;
}

export function makeUnsubscribeToken(email: string, kind: EmailPreferenceKind): string {
  const payload = `${email}|${kind}`;
  const signature = sign(payload);
  return Buffer.from(`${payload}|${signature}`).toString("base64url");
}

export function verifyUnsubscribeToken(token: string): UnsubscribeTokenPayload | null {
  try {
    const decoded = Buffer.from(token, "base64url").toString("utf8");
    const parts = decoded.split("|");
    if (parts.length !== 3) return null;
    const [email, kind, sig] = parts;
    const expected = sign(`${email}|${kind}`);
    if (sig !== expected) return null;
    return { email, kind: kind as EmailPreferenceKind };
  } catch {
    return null;
  }
}

export function makeUnsubscribeUrl(baseUrl: string, email: string, kind: EmailPreferenceKind): string {
  const token = makeUnsubscribeToken(email, kind);
  return `${baseUrl}/public/email-preferences?token=${encodeURIComponent(token)}`;
}

/**
 * Returns true if the recipient has opted out of this kind of email
 * (either specifically or via the ALL master kill).
 * Transactional emails (magic-link, password reset) bypass this check.
 */
export async function isOptedOut(email: string, kind: EmailPreferenceKind): Promise<boolean> {
  // Case-insensitive: an opt-out stored under the address as once typed
  // ("Anna@X.com") also holds for its normalized form, and vice versa.
  const prefs = await db.emailPreference.findMany({
    where: { email: { equals: email, mode: "insensitive" }, kind: { in: [kind, "ALL"] } },
  });
  return prefs.some((p) => p.optedOut);
}

export async function setOptedOut(
  email: string,
  kind: EmailPreferenceKind,
  optedOut: boolean
): Promise<void> {
  await db.emailPreference.upsert({
    where: { email_kind: { email, kind } },
    create: { email, kind, optedOut },
    update: { optedOut },
  });
}

export async function getAllPreferences(email: string) {
  return db.emailPreference.findMany({ where: { email } });
}
