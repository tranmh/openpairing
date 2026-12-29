import { ImageResponse } from "next/og";
import { db } from "@/lib/db";

export const runtime = "nodejs";

interface RouteParams {
  params: Promise<{ id: string }>;
}

export async function GET(request: Request, { params }: RouteParams) {
  const { id } = await params;
  const url = new URL(request.url);
  const variant = url.searchParams.get("v") === "story" ? "story" : "feed";

  const highlight = await db.highlight.findUnique({
    where: { id },
    include: {
      player: {
        select: {
          id: true,
          name: true,
          club: true,
          ratingNational: true,
          tournament: { select: { name: true, isTestCopy: true } },
        },
      },
    },
  });

  // A highlight of a test copy (docs/plans/arbiter-flexibility.md, Phase 6)
  // is as invisible as a missing one.
  if (!highlight || highlight.player.tournament.isTestCopy) {
    return new Response("Not found", { status: 404 });
  }

  const dims = variant === "story" ? { width: 1080, height: 1920 } : { width: 1200, height: 630 };
  const pad = variant === "story" ? 80 : 60;

  const titles: Record<string, string> = {
    GIANT_SLAYER: "Giant Slayer!",
    UPSET_GIANT_SLAYER: "Upset of the Tournament!",
    STREAK_3: "3-Win Streak",
    STREAK_5: "5-Win Streak",
    COMEBACK: "Comeback Kid",
    CLUB_DERBY: "Club Derby Winner",
    PERFECT_HALF: "Perfect Half",
    BOARD_HERO: "Board Hero",
  };
  const title = titles[highlight.type] ?? highlight.type;

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          padding: pad,
          background: "linear-gradient(135deg, #18181b 0%, #3f3f46 100%)",
          color: "#fff",
          fontFamily: "sans-serif",
          justifyContent: "space-between",
        }}
      >
        {/* Satori requires a single string child on non-flex divs; an
            interpolated JSX mix compiles to an array and throws at render. */}
        <div style={{ fontSize: variant === "story" ? 96 : 64, fontWeight: 700 }}>{`🏆 ${title}`}</div>
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div style={{ fontSize: variant === "story" ? 80 : 48, fontWeight: 600 }}>
            {highlight.player.name}
          </div>
          {highlight.player.club ? (
            <div style={{ fontSize: variant === "story" ? 48 : 28, opacity: 0.7 }}>
              {highlight.player.club}
            </div>
          ) : null}
          <div style={{ fontSize: variant === "story" ? 36 : 24, opacity: 0.6, marginTop: 24 }}>
            {highlight.player.tournament.name}
          </div>
        </div>
      </div>
    ),
    { ...dims }
  );
}
