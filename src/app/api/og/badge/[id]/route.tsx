import { ImageResponse } from "next/og";
import { db } from "@/lib/db";
import { badgeOgText } from "@/lib/badges/og";

export const runtime = "nodejs";

/** The TTLs of the sibling OG cards (og/player, og/compare). @vercel/og
 *  spreads its own `cache-control` under ours: keep the lower-case key. */
const SUCCESS_CACHE_CONTROL = "public, max-age=600, s-maxage=86400, stale-while-revalidate=604800";
const NOT_FOUND_CACHE_CONTROL = "public, max-age=300, s-maxage=300";

interface RouteParams {
  params: Promise<{ id: string }>;
}

export async function GET(_request: Request, { params }: RouteParams) {
  const { id } = await params;
  const badge = await db.achievementBadge.findUnique({
    where: { id },
    include: {
      profile: { include: { claimedByUser: { select: { name: true } } } },
    },
  });
  // What the player page shows: shipped badges of claimed, consenting
  // profiles keyed by a real identity.
  const text = badge ? await badgeOgText(badge) : null;
  if (!text) {
    return new Response("Not found", { status: 404, headers: { "cache-control": NOT_FOUND_CACHE_CONTROL } });
  }

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          padding: 60,
          background: "linear-gradient(135deg, #4338ca 0%, #18181b 100%)",
          color: "#fff",
          fontFamily: "sans-serif",
          justifyContent: "center",
          alignItems: "center",
          textAlign: "center",
        }}
      >
        <div style={{ fontSize: 96 }}>🏅</div>
        <div style={{ fontSize: 56, fontWeight: 700, marginTop: 24 }}>{text.title}</div>
        <div style={{ fontSize: 32, opacity: 0.8, marginTop: 16 }}>{text.name}</div>
      </div>
    ),
    { width: 1200, height: 630, headers: { "cache-control": SUCCESS_CACHE_CONTROL } }
  );
}
