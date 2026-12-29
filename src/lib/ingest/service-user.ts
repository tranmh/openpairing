// Resolves the owner (createdById) for cron-imported tournaments.
//
// Tournament.createdById is a mandatory FK, so machine imports need a real
// User. We use a dedicated login-disabled "Ingest Bot" account (passwordHash
// null, role ADMIN so imported tournaments are fully manageable). A feed may
// override the owner with a real userId; otherwise imports are owned by the bot
// and are auditable as system-created. The bot is created idempotently on first
// need (and at boot via instrumentation).

import { db } from "@/lib/db";

export const INGEST_BOT_EMAIL = "ingest-bot@openpairing.local";
const INGEST_BOT_NAME = "Ingest Bot";

/**
 * Return the ingest service user's id, creating the account if missing.
 * Idempotent — safe to call at boot and per-tick.
 */
export async function resolveIngestServiceUserId(): Promise<string> {
  const existing = await db.user.findUnique({
    where: { email: INGEST_BOT_EMAIL },
    select: { id: true },
  });
  if (existing) return existing.id;

  const created = await db.user.create({
    data: {
      email: INGEST_BOT_EMAIL,
      name: INGEST_BOT_NAME,
      role: "ADMIN",
      // passwordHash omitted → null → login disabled (magic-link/credential both fail).
    },
    select: { id: true },
  });
  return created.id;
}

/**
 * Resolve the owner id for a feed: the feed's explicit override if set and it
 * still exists, else the ingest service user.
 */
export async function resolveFeedOwnerId(ownerUserId: string | null | undefined): Promise<string> {
  if (ownerUserId) {
    const user = await db.user.findUnique({
      where: { id: ownerUserId },
      select: { id: true },
    });
    if (user) return user.id;
  }
  return resolveIngestServiceUserId();
}
