import { generateToken, hashToken } from "./magic-link";
import { db } from "./db";

const TOKEN_EXPIRY_HOURS = 1;
const MAX_TOKENS_PER_HOUR = 3;

export async function createPasswordResetToken(
  email: string
): Promise<{ token: string } | { error: string } | null> {
  const normalizedEmail = email.toLowerCase().trim();

  // PLAYER and ARBITER may reset their password (both register with one).
  // ADMIN and SUPER_ADMIN go through dedicated admin tooling — anonymous
  // self-service is gated for *every* admin-tier role to avoid giving an
  // attacker a free probe against admin / bootstrap mailboxes.
  const user = await db.user.findUnique({
    where: { email: normalizedEmail },
    select: { role: true },
  });

  if (!user || user.role === "ADMIN" || user.role === "SUPER_ADMIN") {
    return null; // Silent — no info leak
  }

  // Clean up expired tokens first
  await db.passwordResetToken.deleteMany({
    where: { email: normalizedEmail, expiresAt: { lt: new Date() } },
  });

  // Rate limiting: count non-expired tokens created in the last hour
  const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
  const recentCount = await db.passwordResetToken.count({
    where: {
      email: normalizedEmail,
      createdAt: { gte: oneHourAgo },
    },
  });

  if (recentCount >= MAX_TOKENS_PER_HOUR) {
    return { error: "Too many reset requests. Please try again later." };
  }

  const rawToken = generateToken();
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(
    Date.now() + TOKEN_EXPIRY_HOURS * 60 * 60 * 1000
  );

  await db.passwordResetToken.create({
    data: {
      email: normalizedEmail,
      tokenHash,
      expiresAt,
    },
  });

  return { token: rawToken };
}

/**
 * Admin-triggered variant: bypasses the public path's no-ADMIN-self-reset
 * gate so an admin can issue a reset for any non-deleted user (including
 * other admins). Caller must verify admin role upstream.
 *
 * Same rate-limit, TTL, and storage as `createPasswordResetToken`.
 */
export async function createPasswordResetTokenForAdmin(
  email: string,
): Promise<{ token: string } | { error: string } | null> {
  const normalizedEmail = email.toLowerCase().trim();

  const user = await db.user.findUnique({
    where: { email: normalizedEmail },
    select: { role: true },
  });

  if (!user) return null;

  await db.passwordResetToken.deleteMany({
    where: { email: normalizedEmail, expiresAt: { lt: new Date() } },
  });

  const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
  const recentCount = await db.passwordResetToken.count({
    where: { email: normalizedEmail, createdAt: { gte: oneHourAgo } },
  });
  if (recentCount >= MAX_TOKENS_PER_HOUR) {
    return { error: "Too many reset requests. Please try again later." };
  }

  const rawToken = generateToken();
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(
    Date.now() + TOKEN_EXPIRY_HOURS * 60 * 60 * 1000,
  );
  await db.passwordResetToken.create({
    data: { email: normalizedEmail, tokenHash, expiresAt },
  });
  return { token: rawToken };
}

export async function consumePasswordResetToken(
  rawToken: string
): Promise<{ email: string } | null> {
  const tokenHash = hashToken(rawToken);

  const record = await db.passwordResetToken.findUnique({
    where: { tokenHash },
  });

  if (!record) return null;

  // Delete token (single-use)
  await db.passwordResetToken.delete({ where: { id: record.id } });

  if (record.expiresAt < new Date()) {
    return null;
  }

  return { email: record.email };
}
