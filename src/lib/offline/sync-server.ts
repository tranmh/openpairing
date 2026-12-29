/**
 * Is this server a sync server (docs/plans/offline-single-binary.md,
 * isolation rule 4)? The checkout / push / check-in / status routes answer
 * 404 unless the runtime setting `offline.syncEnabled` is on (Admin →
 * System; default off). A binary (the offline profile) is never one.
 *
 * Finding 56 (4): the setting gates NEW checkouts and the feature's
 * visibility. A checkout opened while it was on keeps working after it is
 * switched off — push, check-in, break-glass release and status of that
 * tournament stay open, so a laptop is never stranded with a lock nobody can
 * lift (`isSyncRouteOpen`). With the setting off and no open checkout every
 * sync route stays the empty 404.
 */
import { db } from "@/lib/db";
import { resolveSetting } from "@/lib/app-settings";
import { isOfflineProfile } from "./profile";

/**
 * May this sync route run? `newCheckout`: the checkout POST — only while the
 * setting is on. Any other sync route of `tournamentId`: while the setting is
 * on, or while that tournament has an open checkout (one primary-key read of
 * one column, made only when the setting is off).
 */
export async function isSyncRouteOpen(tournamentId: string, options: { newCheckout?: boolean } = {}): Promise<boolean> {
  if (isOfflineProfile()) return false;
  if (await resolveSetting("offline.syncEnabled")) return true;
  if (options.newCheckout) return false;
  const row = await db.tournament.findUnique({ where: { id: tournamentId }, select: { checkedOutAt: true } });
  return row?.checkedOutAt != null;
}

/**
 * Phase 3b: the server-wide sync routes (`/api/offline/server`, the upload
 * of a tournament made offline, the rating-list downloads): only while the
 * setting is on. `heldBy`: a user who still holds a checkout keeps the
 * server-info route after the setting was switched off (finding 56 (4)'s
 * rule: an open checkout is never stranded).
 */
export async function isSyncServerOn(options: { heldBy?: string } = {}): Promise<boolean> {
  if (isOfflineProfile()) return false;
  if (await resolveSetting("offline.syncEnabled")) return true;
  if (!options.heldBy) return false;
  const [t, e] = await Promise.all([
    db.tournament.count({ where: { checkedOutById: options.heldBy } }),
    db.event.count({ where: { checkedOutById: options.heldBy } }),
  ]);
  return t + e > 0;
}

/** As `isSyncRouteOpen`, for an event (Phase 3b). */
export async function isEventSyncRouteOpen(eventId: string, options: { newCheckout?: boolean } = {}): Promise<boolean> {
  if (isOfflineProfile()) return false;
  if (await resolveSetting("offline.syncEnabled")) return true;
  if (options.newCheckout) return false;
  const row = await db.event.findUnique({ where: { id: eventId }, select: { checkedOutAt: true } });
  return row?.checkedOutAt != null;
}
