import { ImageResponse } from "next/og";
import {
  resolvePlayerOgData,
  type PlayerOgChip,
  type PlayerOgRatingType,
} from "@/lib/public/resolve-player-profile";
import { buildSparklinePath } from "@/lib/public/og-sparkline";

export const runtime = "nodejs";

interface RouteParams {
  params: Promise<{ slugOrId: string }>;
}

/** German copy is hardcoded on purpose — the site default is DE and OG images
 *  render outside next-intl, matching the sibling og/badge + og/highlight
 *  routes. */
const RATING_LABEL: Record<PlayerOgRatingType, string> = {
  DWZ: "DWZ",
  FIDE_STANDARD: "Elo",
  FIDE_RAPID: "Elo Rapid",
  FIDE_BLITZ: "Elo Blitz",
};

const TREND_UP = "#4ade80";
const TREND_DOWN = "#f87171";
const TREND_FLAT = "#a1a1aa";

function trendColor(delta: number): string {
  if (delta > 0) return TREND_UP;
  if (delta < 0) return TREND_DOWN;
  return TREND_FLAT;
}

/** Arrow glyphs (▲▼) are not guaranteed in the default embedded font subset,
 *  so the direction indicator is drawn as SVG next to this plain-Latin text. */
function trendText(delta: number): string {
  if (delta > 0) return `+${delta} · 12 Monate`;
  if (delta < 0) return `-${Math.abs(delta)} · 12 Monate`;
  return `±0 · 12 Monate`;
}

function chipText(chip: PlayerOgChip): string {
  if (chip.kind === "rank") return `#${chip.rank} ${chip.scopeName}`;
  return chip.bracket === "ALL"
    ? `Top ${chip.share} %`
    : `Top ${chip.share} % ${chip.bracket}`;
}

function statsText(tournaments: number, games: number, wins: number): string {
  const t = `${tournaments} ${tournaments === 1 ? "Turnier" : "Turniere"}`;
  const g = `${games} ${games === 1 ? "Partie" : "Partien"}`;
  const w = `${wins} ${wins === 1 ? "Sieg" : "Siege"}`;
  return `${t} · ${g} · ${w}`;
}

const SPARK = { width: 420, height: 90, padding: 6 } as const;

/**
 * Caching. `ImageResponse` defaults to
 * `public, immutable, no-transform, max-age=31536000` in production — wrong
 * twice over here: the card prints a rating that changes daily, and a player
 * who opts out later would stay servable from shared caches for a year. Mirror
 * the badge route instead: a short browser TTL, a one-day CDN TTL and a week of
 * stale-while-revalidate.
 *
 * The key MUST stay lowercase — @vercel/og spreads these over its own
 * `"cache-control"` entry, and a differently-cased key would be appended
 * (comma-joined) rather than override it.
 */
const SUCCESS_CACHE_CONTROL =
  "public, max-age=600, s-maxage=86400, stale-while-revalidate=604800";
/** Cached briefly so a crawler hitting dead links cannot hammer the DB. */
const NOT_FOUND_CACHE_CONTROL = "public, max-age=300, s-maxage=300";

export async function GET(_request: Request, { params }: RouteParams) {
  const { slugOrId } = await params;
  const resolved = await resolvePlayerOgData(slugOrId);
  if (!resolved) {
    return new Response("Not found", {
      status: 404,
      headers: { "Cache-Control": NOT_FOUND_CACHE_CONTROL },
    });
  }

  const {
    name,
    tournaments,
    games,
    wins,
    title,
    club,
    primaryRating,
    secondaryRating,
    history,
    trendDelta,
    chip,
  } = resolved;

  const subline = [title, club].filter(Boolean).join(" · ");
  const hasActivity = tournaments > 0 || games > 0;
  const sparkPath = buildSparklinePath(
    history.map((p) => p.rating),
    SPARK,
  );
  const accent = trendDelta === null ? TREND_FLAT : trendColor(trendDelta);

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          padding: 60,
          background: "linear-gradient(135deg, #18181b 0%, #3f3f46 100%)",
          color: "#fff",
          fontFamily: "sans-serif",
          justifyContent: "space-between",
        }}
      >
        {/* Top row: branding + chip pill. Satori requires a single string
            child on non-flex divs; an interpolated JSX mix compiles to an
            array and throws at render — hence the template literals. */}
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <div style={{ fontSize: 28, opacity: 0.7 }}>openpairing.org</div>
          {chip ? (
            <div
              style={{
                fontSize: 28,
                fontWeight: 600,
                padding: "10px 26px",
                borderRadius: 999,
                background: "rgba(255,255,255,0.14)",
                border: "1px solid rgba(255,255,255,0.25)",
              }}
            >
              {chipText(chip)}
            </div>
          ) : null}
        </div>

        {/* Middle row: identity (left) + primary rating block (right). */}
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-end",
            gap: 48,
          }}
        >
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 14,
              flexGrow: 1,
              minWidth: 0,
            }}
          >
            <div
              style={{
                fontSize: name.length > 22 ? 52 : 64,
                fontWeight: 700,
                lineHeight: 1.05,
              }}
            >
              {name}
            </div>
            {subline ? (
              <div style={{ fontSize: 28, opacity: 0.75 }}>{subline}</div>
            ) : null}
          </div>

          {primaryRating ? (
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                alignItems: "flex-end",
                flexShrink: 0,
              }}
            >
              <div
                style={{
                  fontSize: 26,
                  letterSpacing: 4,
                  textTransform: "uppercase",
                  opacity: 0.6,
                }}
              >
                {RATING_LABEL[primaryRating.type]}
              </div>
              <div
                style={{
                  fontSize: 128,
                  fontWeight: 700,
                  lineHeight: 1,
                }}
              >
                {String(primaryRating.value)}
              </div>
              {trendDelta !== null ? (
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    marginTop: 8,
                  }}
                >
                  <svg width={22} height={18} viewBox="0 0 22 18">
                    {trendDelta === 0 ? (
                      <rect x={2} y={7} width={18} height={4} fill={accent} />
                    ) : (
                      <path
                        d={
                          trendDelta > 0
                            ? "M 11 0 L 22 18 L 0 18 Z"
                            : "M 11 18 L 22 0 L 0 0 Z"
                        }
                        fill={accent}
                      />
                    )}
                  </svg>
                  <div style={{ fontSize: 32, fontWeight: 600, color: accent }}>
                    {trendText(trendDelta)}
                  </div>
                </div>
              ) : null}
              {secondaryRating ? (
                <div style={{ fontSize: 28, opacity: 0.7, marginTop: 8 }}>
                  {`${RATING_LABEL[secondaryRating.type]} ${secondaryRating.value}`}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>

        {/* Bottom row: activity stats + rating sparkline. */}
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-end",
          }}
        >
          <div style={{ fontSize: 28, opacity: 0.7 }}>
            {hasActivity ? statsText(tournaments, games, wins) : "Schach-Spielerprofil"}
          </div>
          {sparkPath ? (
            <svg
              width={SPARK.width}
              height={SPARK.height}
              viewBox={`0 0 ${SPARK.width} ${SPARK.height}`}
            >
              <path
                d={sparkPath}
                fill="none"
                stroke={accent}
                strokeWidth={5}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          ) : null}
        </div>
      </div>
    ),
    {
      width: 1200,
      height: 630,
      headers: { "cache-control": SUCCESS_CACHE_CONTROL },
    }
  );
}
