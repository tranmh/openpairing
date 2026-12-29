import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { loadPlayerBadgeData } from "@/lib/public/player-badge-data";
import {
  BADGE_RATING_TYPES,
  buildPlayerBadgeSvg,
  explicitBadgeRatingParam,
  parseBadgeTrendParam,
  type BadgeStyle,
} from "@/lib/public/player-badge";
import { route } from "@/lib/api/route";

/**
 * Live rating badge — `GET /api/public/players/{slugOrId}/badge.svg`.
 *
 * A shields.io-style SVG clubs embed on their own site or in a forum
 * signature; every embed is a permanent backlink to the player's public
 * profile. Unauthenticated and heavily cached (see below), so it needs no rate
 * limit: the CDN absorbs hotlink traffic and the origin sees roughly one hit
 * per player per day.
 *
 * Query params
 *   - `type=dwz|elo|rapid|blitz` — default: `dwz` for a DSB identity,
 *     `elo` for a FIDE identity, decided from the RESOLVED profile key (not the
 *     URL segment, which may be a vanity slug). Unknown values fall back to it.
 *   - `trend=1|0` — default `1`. `0` drops the 12-month delta segment (and
 *     skips its query).
 *   - `style=flat|flat-square` — default `flat`.
 *
 * Caching: `s-maxage=86400` with `stale-while-revalidate`. DWZ/FIDE data syncs
 * daily, so a badge lagging by a day is correct-enough and keeps the origin
 * cold. 404s are cached briefly so a mistyped embed cannot hammer the DB.
 *
 * Unknown or opted-out player → 404 JSON (per `src/app/api/CLAUDE.md`), not an
 * SVG: an embed pointing at a non-existent player should visibly break rather
 * than silently render a placeholder. A player who *exists* but has no rating
 * of the requested type does get an SVG, with "–" as the value.
 */

const SUCCESS_CACHE_CONTROL =
  "public, max-age=600, s-maxage=86400, stale-while-revalidate=604800";
const NOT_FOUND_CACHE_CONTROL = "public, max-age=60, s-maxage=300";

function parseStyleParam(raw: string | null): BadgeStyle {
  return raw?.trim().toLowerCase() === "flat-square" ? "flat-square" : "flat";
}

type Params = { slugOrId: string };

export const GET = route<Params>(
  "GET /api/public/players/[slugOrId]/badge.svg",
  { ns: "apiError" },
  async (request, { slugOrId }) => {
    const t = await getTranslations("apiError");

    const { searchParams } = new URL(request.url);
    // Only an EXPLICIT ?type= is decided here; the default is the loader's job
    // (it knows the resolved profile key, which a vanity publicSlug hides).
    const ratingParam = explicitBadgeRatingParam(searchParams.get("type"));
    const trend = parseBadgeTrendParam(searchParams.get("trend"));
    const style = parseStyleParam(searchParams.get("style"));

    const data = await loadPlayerBadgeData({ slugOrId, ratingParam, trend });
    if (!data) {
      return NextResponse.json(
        { error: t("playerNotFound") },
        { status: 404, headers: { "Cache-Control": NOT_FOUND_CACHE_CONTROL } },
      );
    }

    const svg = buildPlayerBadgeSvg({
      name: data.name,
      ratingLabel: BADGE_RATING_TYPES[data.ratingParam].label,
      rating: data.rating,
      delta: data.delta,
      style,
    });

    return new NextResponse(svg, {
      status: 200,
      headers: {
        "Content-Type": "image/svg+xml; charset=utf-8",
        "Cache-Control": SUCCESS_CACHE_CONTROL,
        // The badge is meant to be hotlinked from anywhere.
        "Access-Control-Allow-Origin": "*",
        // `X-Content-Type-Options: nosniff` is not set here on purpose — the
        // global header block in next.config.ts already applies it to every
        // path, and setting it twice yields a duplicated header value.
      },
    });
  },
);
