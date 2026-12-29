import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { consumeRateLimit } from "@/lib/rate-limit";
import type { Prisma } from "@/generated/prisma/client";
import { route } from "@/lib/api/route";

/**
 * Lightweight club markers for the map view: only clubs that have coordinates
 * and members. Supports an optional bounding-box filter (minLat/maxLat/minLng/
 * maxLng) so a zoomed-in map fetches only what's visible. No auth.
 *
 * Co-located with the dynamic [slugOrId] route; Next resolves the static "map"
 * segment first, so a (vanishingly unlikely) club slug "map" simply isn't
 * reachable as a profile.
 *
 * Rate-limited per IP. The limit is higher than the directory's because every
 * pan/zoom of the map issues a fresh bounding-box request.
 */

const MAX_MARKERS = 5000;
const RATE_LIMIT_MAX = 240;
const RATE_LIMIT_WINDOW_MS = 60 * 1000;

function num(raw: string | null): number | null {
  if (raw === null) return null;
  const n = parseFloat(raw);
  return Number.isFinite(n) ? n : null;
}

export const GET = route(
  "GET /api/public/clubs/map",
  { ns: "apiError" },
  async (request) => {
    const t = await getTranslations("apiError");
    const ip =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      request.headers.get("x-real-ip") ||
      "unknown";
    const rl = await consumeRateLimit(
      `clubs-map:${ip}`,
      RATE_LIMIT_MAX,
      RATE_LIMIT_WINDOW_MS,
    );
    if (!rl.allowed) {
      return NextResponse.json(
        { error: t("tooManyRequests") },
        {
          status: 429,
          headers: { "Retry-After": String(Math.ceil(rl.retryAfterMs / 1000)) },
        },
      );
    }

    const { searchParams } = new URL(request.url);
    const minLat = num(searchParams.get("minLat"));
    const maxLat = num(searchParams.get("maxLat"));
    const minLng = num(searchParams.get("minLng"));
    const maxLng = num(searchParams.get("maxLng"));
    const q = (searchParams.get("q") ?? "").trim();
    const postalCode = (searchParams.get("postalCode") ?? "").trim();
    const city = (searchParams.get("city") ?? "").trim();

    const where: Prisma.ClubWhereInput = {
      memberCount: { gt: 0 },
      latitude: { not: null },
      longitude: { not: null },
    };
    if (minLat !== null && maxLat !== null) {
      where.latitude = { gte: minLat, lte: maxLat };
    }
    if (minLng !== null && maxLng !== null) {
      where.longitude = { gte: minLng, lte: maxLng };
    }
    // Mirror the directory's name/postcode/city filters so the map narrows in
    // lock-step with the list view.
    if (q.length > 0) where.name = { contains: q, mode: "insensitive" };
    if (postalCode.length > 0) where.postalCode = { startsWith: postalCode };
    if (city.length > 0) where.city = { contains: city, mode: "insensitive" };

    const clubs = await db.club.findMany({
      where,
      select: {
        slug: true,
        name: true,
        city: true,
        latitude: true,
        longitude: true,
        memberCount: true,
        avgDwz: true,
      },
      orderBy: { memberCount: "desc" },
      take: MAX_MARKERS,
    });

    return NextResponse.json({ clubs, capped: clubs.length === MAX_MARKERS });
  },
);
