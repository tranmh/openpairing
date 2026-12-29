import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { loadPublicPlayersOf } from "@/lib/league/public-lineup-players";
import { resolvePublicTournamentForApi } from "@/lib/public/resolve-public-tournament";
import { consumeRateLimit } from "@/lib/rate-limit";
import { clientIp } from "@/lib/legacy-archive/rate-limit";
import { pushEnabled } from "@/lib/push/config";
import { validatePushFollowTargets } from "@/lib/push/follows";
import { replaceFollows } from "@/lib/push/follow-store";
import { sendFollowConfirmation } from "@/lib/push/confirm";
import { pushFollowsPutSchema } from "@/lib/validations/push";
import { parseBody, route } from "@/lib/api/route";

const FIFTEEN_MIN_MS = 15 * 60 * 1000;
/**
 * Saves per client IP per 15 minutes. Sized for a tournament hall, not one
 * device: players subscribe at check-in over the venue's Wi-Fi, so hundreds
 * of phones (up to 500 players plus parents) share ONE public IP within a few
 * minutes. One device is held back by `PER_DEVICE_LIMIT` instead.
 */
const PER_IP_LIMIT = 600;
/** Saves per push endpoint (one device) per 15 minutes: enough for edits, not for hammering. */
const PER_DEVICE_LIMIT = 20;
/** Saves per tournament per 15 minutes, whatever their source. */
const PER_TOURNAMENT_LIMIT = 2000;

/**
 * The per-device rate-limit key. The endpoint is the device's credential, so
 * only its SHA-256 hash is stored in the limiter table.
 */
function deviceRateLimitKey(endpoint: string): string {
  return `push-follow:device:${createHash("sha256").update(endpoint).digest("hex")}`;
}

async function rateLimited(key: string, max: number, tooMany: string) {
  const limit = await consumeRateLimit(key, max, FIFTEEN_MIN_MS);
  if (limit.allowed) return null;
  return NextResponse.json(
    { error: tooMany },
    { status: 429, headers: { "Retry-After": String(Math.ceil(limit.retryAfterMs / 1000)) } },
  );
}

type Params = { slugOrId: string };

/**
 * Replaces this device's follow set for the tournament
 * (docs/plans/web-push-notifications.md §4). Anonymous: the push endpoint is
 * the device's credential. Empty `targets` unfollows. A non-empty save sends
 * one confirmation push (fire-and-forget; a failed delivery never fails the
 * request).
 */
export const PUT = route<Params>(
  "PUT /api/public/tournaments/[slugOrId]/push/follows",
  { ns: "common" },
  async (request, { slugOrId }) => {
    const t = await getTranslations("apiError");
    if (!pushEnabled()) {
      const tPush = await getTranslations("push");
      return NextResponse.json({ error: tPush("api.disabled") }, { status: 404 });
    }
    const tournament = await resolvePublicTournamentForApi(slugOrId);
    if (!tournament) {
      return NextResponse.json({ error: t("tournamentNotFound") }, { status: 404 });
    }

    for (const [key, max] of [
      [`push-follow:ip:${clientIp(request)}`, PER_IP_LIMIT],
      [`push-follow:tournament:${tournament.id}`, PER_TOURNAMENT_LIMIT],
    ] as const) {
      const refused = await rateLimited(key, max, t("tooManyRequests"));
      if (refused) return refused;
    }

    const body = await parseBody(request, pushFollowsPutSchema, { ns: "common", key: "validationFailed" });
    // After validation: only a well-formed, allowed endpoint gets a counter row.
    const refused = await rateLimited(deviceRateLimitKey(body.subscription.endpoint), PER_DEVICE_LIMIT, t("tooManyRequests"));
    if (refused) return refused;

    // Withdrawn players and teams may be followed too: every row of the tournament counts.
    const [players, teams] = await Promise.all([
      db.player.findMany({ where: { tournamentId: tournament.id }, select: { id: true } }),
      db.team.findMany({ where: { tournamentId: tournament.id }, select: { id: true } }),
    ]);
    // A lineup division: only the players the targets list offers (team leagues, Phase 6 review M1).
    const visibility = await loadPublicPlayersOf(tournament);
    const violation = validatePushFollowTargets(body.targets, {
      playerIds: new Set(players.filter((p) => visibility.isPublic(tournament.id, p.id)).map((p) => p.id)),
      teamIds: new Set(teams.map((team) => team.id)),
    });
    if (violation) {
      const tPush = await getTranslations("push");
      return NextResponse.json({ error: tPush(violation.code, violation.params), code: violation.code }, { status: 400 });
    }

    const result = await replaceFollows(tournament.id, body.subscription, body.locale, body.targets);

    if (result.subscriptionId && result.targets.length > 0) {
      sendFollowConfirmation({
        subscriptionId: result.subscriptionId,
        subscription: body.subscription,
        locale: body.locale,
        tournament: { id: tournament.id, name: tournament.name, publicSlug: tournament.publicSlug },
        targets: result.targets,
      }).catch(console.error);
    }

    return NextResponse.json({ targets: result.targets });
  },
);
