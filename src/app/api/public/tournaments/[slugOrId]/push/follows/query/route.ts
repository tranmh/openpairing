import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { resolvePublicTournamentForApi } from "@/lib/public/resolve-public-tournament";
import { consumeRateLimit } from "@/lib/rate-limit";
import { clientIp } from "@/lib/legacy-archive/rate-limit";
import { pushEnabled } from "@/lib/push/config";
import { readFollows } from "@/lib/push/follow-store";
import { pushFollowsQuerySchema } from "@/lib/validations/push";
import { parseBody, route } from "@/lib/api/route";

const FIFTEEN_MIN_MS = 15 * 60 * 1000;
/**
 * Queries per client IP per 15 minutes. The follow dialog queries on every
 * open, and a tournament hall puts hundreds of phones behind ONE public IP
 * (the venue's Wi-Fi), so this is sized for a hall: four times the saves'
 * per-IP limit.
 */
const PER_IP_LIMIT = 2400;

type Params = { slugOrId: string };

/**
 * This device's follows in the tournament (docs/plans/web-push-notifications.md §4).
 * A POST so the endpoint (the device's credential) stays out of URLs and
 * logs. An unknown endpoint answers an empty list, like a device that
 * follows nothing here.
 */
export const POST = route<Params>(
  "POST /api/public/tournaments/[slugOrId]/push/follows/query",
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

    const limit = await consumeRateLimit(`push-follow-query:ip:${clientIp(request)}`, PER_IP_LIMIT, FIFTEEN_MIN_MS);
    if (!limit.allowed) {
      return NextResponse.json(
        { error: t("tooManyRequests") },
        { status: 429, headers: { "Retry-After": String(Math.ceil(limit.retryAfterMs / 1000)) } },
      );
    }

    const { endpoint } = await parseBody(request, pushFollowsQuerySchema, { ns: "common", key: "validationFailed" });
    return NextResponse.json({ targets: await readFollows(tournament.id, endpoint) });
  },
);
