/**
 * A device's follow set for one tournament (docs/plans/web-push-notifications.md §4).
 * The push endpoint is the device's credential: whoever holds it reads and
 * replaces its follows. Targets are validated by the caller
 * (`validatePushFollowTargets`) before `replaceFollows` writes them.
 */
import { db } from "@/lib/db";
import { isUniqueViolation } from "@/lib/db-errors";
import type { Prisma } from "@/generated/prisma/client";
import type { PushFollowTarget } from "./follows";
import type { PushEndpoint } from "./send";

/** A follow as the API answers it: the target plus the current name (erasure renames players). */
export type PushFollowTargetView =
  | { playerId: string; name: string }
  | { teamId: string; name: string }
  | { tournament: true };

export interface ReplaceFollowsResult {
  /** The device's subscription; null when the device follows nothing anywhere any more (row deleted) or never did. */
  subscriptionId: string | null;
  /** This device had no follow in this tournament before and has one now. */
  created: boolean;
  targets: PushFollowTargetView[];
}

type FollowClient = Pick<Prisma.TransactionClient, "pushSubscription" | "pushFollow">;

const FOLLOW_SELECT = {
  playerId: true,
  teamId: true,
  player: { select: { name: true } },
  team: { select: { name: true } },
} as const;

type FollowRow = {
  playerId: string | null;
  teamId: string | null;
  player: { name: string } | null;
  team: { name: string } | null;
};

/** Whole tournament first, then players, then teams, each by name. */
export function toTargetViews(rows: readonly FollowRow[]): PushFollowTargetView[] {
  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);
  const tournament = rows.some((r) => r.playerId === null && r.teamId === null);
  const players = rows
    .filter((r): r is FollowRow & { playerId: string } => r.playerId !== null)
    .map((r) => ({ playerId: r.playerId, name: r.player?.name ?? "" }))
    .sort(byName);
  const teams = rows
    .filter((r): r is FollowRow & { teamId: string } => r.teamId !== null)
    .map((r) => ({ teamId: r.teamId, name: r.team?.name ?? "" }))
    .sort(byName);
  return [...(tournament ? [{ tournament: true as const }] : []), ...players, ...teams];
}

async function loadTargets(client: FollowClient, subscriptionId: string, tournamentId: string) {
  const rows = await client.pushFollow.findMany({
    where: { subscriptionId, tournamentId },
    select: FOLLOW_SELECT,
  });
  return toTargetViews(rows);
}

function followData(subscriptionId: string, tournamentId: string, target: PushFollowTarget) {
  return {
    subscriptionId,
    tournamentId,
    playerId: "playerId" in target ? target.playerId : null,
    teamId: "teamId" in target ? target.teamId : null,
  };
}

/**
 * Replaces the device's follows in `tournamentId` with `targets`, in one
 * transaction: upsert the subscription by endpoint (keys and locale
 * refreshed), delete this tournament's follows, create the new set (delete +
 * create because the unique index does not dedupe NULL columns). A device
 * left without a follow in any tournament loses its subscription row; an
 * empty set for an unknown endpoint writes nothing.
 *
 * Two first saves of one endpoint at once (a double tap, two tabs) both miss
 * the row and race into the upsert's insert; the loser fails with P2002. The
 * transaction then runs once more, finds the winner's row and updates it,
 * instead of answering a 500. A second P2002, and any other error, throws.
 */
export async function replaceFollows(
  tournamentId: string,
  subscription: PushEndpoint,
  locale: string,
  targets: readonly PushFollowTarget[],
  client: Pick<typeof db, "$transaction"> = db,
): Promise<ReplaceFollowsResult> {
  try {
    return await replaceFollowsOnce(tournamentId, subscription, locale, targets, client);
  } catch (err) {
    if (!isUniqueViolation(err)) throw err;
    return replaceFollowsOnce(tournamentId, subscription, locale, targets, client);
  }
}

function replaceFollowsOnce(
  tournamentId: string,
  subscription: PushEndpoint,
  locale: string,
  targets: readonly PushFollowTarget[],
  client: Pick<typeof db, "$transaction">,
): Promise<ReplaceFollowsResult> {
  return client.$transaction(async (tx) => {
    if (targets.length === 0) {
      const existing = await tx.pushSubscription.findUnique({
        where: { endpoint: subscription.endpoint },
        select: { id: true },
      });
      if (!existing) return { subscriptionId: null, created: false, targets: [] };
      await tx.pushFollow.deleteMany({ where: { subscriptionId: existing.id, tournamentId } });
      const remaining = await tx.pushFollow.count({ where: { subscriptionId: existing.id } });
      if (remaining > 0) return { subscriptionId: existing.id, created: false, targets: [] };
      await tx.pushSubscription.deleteMany({ where: { id: existing.id } });
      return { subscriptionId: null, created: false, targets: [] };
    }

    const keys = { p256dh: subscription.keys.p256dh, auth: subscription.keys.auth, locale };
    const { id: subscriptionId } = await tx.pushSubscription.upsert({
      where: { endpoint: subscription.endpoint },
      update: keys,
      create: { endpoint: subscription.endpoint, ...keys },
      select: { id: true },
    });
    const { count: previous } = await tx.pushFollow.deleteMany({ where: { subscriptionId, tournamentId } });
    await tx.pushFollow.createMany({
      data: targets.map((target) => followData(subscriptionId, tournamentId, target)),
    });
    return {
      subscriptionId,
      created: previous === 0,
      targets: await loadTargets(tx, subscriptionId, tournamentId),
    };
  });
}

/** The device's follows in `tournamentId`; empty for an unknown endpoint. */
export async function readFollows(
  tournamentId: string,
  endpoint: string,
  client: Pick<typeof db, "pushFollow"> = db,
): Promise<PushFollowTargetView[]> {
  const rows = await client.pushFollow.findMany({
    where: { tournamentId, subscription: { endpoint } },
    select: FOLLOW_SELECT,
  });
  return toTargetViews(rows);
}
