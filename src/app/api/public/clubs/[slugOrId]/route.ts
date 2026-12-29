import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { consumeRateLimit } from "@/lib/rate-limit";
import { loadClubRoster } from "@/lib/clubs/load-club-roster";
import { route } from "@/lib/api/route";

/**
 * Public club profile: the club's metadata + aggregates, plus its member roster
 * (one row per human, each carrying DWZ + FIDE ratings via the shared merge).
 * Resolves by slug first, then by id. No auth — rate-limited per IP like the
 * other public club endpoints.
 */

const RATE_LIMIT_MAX = 60;
const RATE_LIMIT_WINDOW_MS = 60 * 1000;

type Params = { slugOrId: string };

export const GET = route<Params>(
  "GET /api/public/clubs/[slugOrId]",
  { ns: "apiError" },
  async (request, { slugOrId }) => {
    const t = await getTranslations("apiError");
    const ip =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      request.headers.get("x-real-ip") ||
      "unknown";
    const rl = await consumeRateLimit(
      `clubs-profile:${ip}`,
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

    const club = await db.club.findFirst({
      where: { OR: [{ slug: slugOrId }, { id: slugOrId }] },
      select: {
        slug: true,
        name: true,
        clubKey: true,
        federation: true,
        zps: true,
        postalCode: true,
        city: true,
        state: true,
        latitude: true,
        longitude: true,
        memberCount: true,
        avgDwz: true,
        topDwz: true,
        avgElo: true,
        topElo: true,
        computedAt: true,
      },
    });

    if (!club) {
      return NextResponse.json({ error: t("notFound") }, { status: 404 });
    }

    const roster = await loadClubRoster({
      clubKey: club.clubKey,
      name: club.name,
    });

    // clubKey is an internal grouping detail — don't leak it to the client.
    const { clubKey: _clubKey, ...publicClub } = club;
    return NextResponse.json({ club: publicClub, roster });
  },
);
