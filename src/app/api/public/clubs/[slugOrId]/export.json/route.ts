import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { consumeRateLimit } from "@/lib/rate-limit";
import { loadClubRoster } from "@/lib/clubs/load-club-roster";
import { wrapDirectoryExport } from "@/lib/export/public-directory-json";
import { jsonDownloadHeaders } from "@/lib/export/public-json";
import { route } from "@/lib/api/route";

/**
 * Public JSON download of a single club's member roster (forced download).
 * Mirrors the club profile page `/public/clubs/[slugOrId]` — same club + merged
 * DWZ/FIDE roster — but streams it as a downloadable file. Resolves by slug
 * first, then by id. No auth; rate-limited per IP like the other exports.
 */

const RATE_LIMIT_MAX = 20;
const RATE_LIMIT_WINDOW_MS = 60 * 1000;

type Params = { slugOrId: string };

export const GET = route<Params>(
  "GET /api/public/clubs/[slugOrId]/export.json",
  { ns: "apiError" },
  async (request, { slugOrId }) => {
    const t = await getTranslations("apiError");
    const ip =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      request.headers.get("x-real-ip") ||
      "unknown";
    const rl = await consumeRateLimit(
      `clubs-roster-export:${ip}`,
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
      select: { slug: true, name: true, clubKey: true },
    });

    if (!club) {
      return NextResponse.json({ error: t("notFound") }, { status: 404 });
    }

    const roster = await loadClubRoster({
      clubKey: club.clubKey,
      name: club.name,
    });

    // clubKey is an internal grouping detail — never expose it in the export.
    const envelope = wrapDirectoryExport(
      "club-roster",
      { slug: club.slug, name: club.name },
      roster,
      { capped: false, generatedAt: new Date().toISOString() },
    );
    return new NextResponse(JSON.stringify(envelope, null, 2), {
      headers: jsonDownloadHeaders(`${club.slug}.json`),
    });
  },
);
