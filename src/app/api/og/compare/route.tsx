import { ImageResponse } from "next/og";
import { consumeRateLimit } from "@/lib/rate-limit";
import { loadCompareOgData, type CompareOgSide } from "@/lib/public/compare-players";

export const runtime = "nodejs";

/**
 * Caching + rate limiting.
 *
 * `ImageResponse` would otherwise declare this card
 * `public, immutable, max-age=31536000`: a year of immutability for two ratings
 * that change daily, and a year of shared-cache life for a player who may opt
 * out tomorrow. Same TTLs as the badge route.
 *
 * Unlike `/api/og/player` (linked from every profile's metadata, so crawler
 * traffic is legitimate and caching is the whole defence), this route takes two
 * ARBITRARY slugs from the query string: an attacker can mint unlimited distinct
 * cache keys, each costing two profile resolutions plus a Satori render. Hence
 * the same per-IP limit the cheaper movers.json feed already carries.
 *
 * The success key MUST stay lowercase — @vercel/og spreads these over its own
 * `"cache-control"` entry, and a differently-cased key would be appended
 * (comma-joined) rather than override it.
 */
const SUCCESS_CACHE_CONTROL =
  "public, max-age=600, s-maxage=86400, stale-while-revalidate=604800";
const NOT_FOUND_CACHE_CONTROL = "public, max-age=300, s-maxage=300";
const RATE_LIMIT_MAX = 60;
const RATE_LIMIT_WINDOW_MS = 60 * 1000;

/** German type labels — OG copy is hardcoded German like the other OG routes
 *  (static image generation can't resolve the viewer's locale). */
const TYPE_LABEL: Record<string, string> = {
  DWZ: "DWZ",
  FIDE_STANDARD: "Elo",
  FIDE_RAPID: "Elo (Schnell)",
  FIDE_BLITZ: "Elo (Blitz)",
};

function deltaText(delta: number | null): string {
  if (delta === null) return "";
  const sign = delta > 0 ? "+" : delta < 0 ? "−" : "±";
  return `${sign}${Math.abs(delta)} in 12 Monaten`;
}

function deltaColor(delta: number | null): string {
  if (delta === null || delta === 0) return "rgba(255,255,255,0.6)";
  return delta > 0 ? "#7ee2a1" : "#f2a3a3";
}

function Side({ side, label }: { side: CompareOgSide; label: string | null }) {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        textAlign: "center",
        flex: 1,
        minWidth: 0,
        padding: "0 20px",
      }}
    >
      <div
        style={{
          fontSize: side.name.length > 24 ? 34 : 42,
          fontWeight: 700,
          maxWidth: 440,
        }}
      >
        {side.name}
      </div>
      {/* Stringified on purpose: Satori rejects a bare NUMBER child ("Expected
          <div> to have explicit display: flex … if it has more than one child
          node"), so an unwrapped `side.rating` made every card with a rating
          throw at render time. Same guard as the og/player route. */}
      <div style={{ fontSize: 110, fontWeight: 800, marginTop: 12 }}>
        {String(side.rating ?? "—")}
      </div>
      {label && (
        <div style={{ fontSize: 26, opacity: 0.7, marginTop: 4 }}>{label}</div>
      )}
      {side.delta12m !== null && (
        <div
          style={{
            fontSize: 26,
            marginTop: 10,
            color: deltaColor(side.delta12m),
          }}
        >
          {deltaText(side.delta12m)}
        </div>
      )}
    </div>
  );
}

export async function GET(request: Request) {
  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip") ||
    "unknown";
  const rl = await consumeRateLimit(
    `og-compare:${ip}`,
    RATE_LIMIT_MAX,
    RATE_LIMIT_WINDOW_MS,
  );
  if (!rl.allowed) {
    // Plain text, like this route's own 404 — an OG endpoint is consumed by
    // crawlers and unfurlers, not by the app's i18n error surface. Never
    // cacheable: the long TTL must not outlive the rate-limit window.
    return new Response("Too many requests", {
      status: 429,
      headers: {
        "Retry-After": String(Math.ceil(rl.retryAfterMs / 1000)),
        "Cache-Control": "no-store",
      },
    });
  }

  const { searchParams } = new URL(request.url);
  const a = searchParams.get("a") ?? "";
  const b = searchParams.get("b") ?? "";

  const data = await loadCompareOgData(a, b);
  if (!data) {
    return new Response("Not found", {
      status: 404,
      headers: { "Cache-Control": NOT_FOUND_CACHE_CONTROL },
    });
  }

  const label = data.sharedType ? TYPE_LABEL[data.sharedType] ?? null : null;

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
        }}
      >
        <div
          style={{
            display: "flex",
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "center",
            width: "100%",
          }}
        >
          <Side side={data.a} label={label} />
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 64,
              fontWeight: 800,
              opacity: 0.85,
              padding: "0 12px",
            }}
          >
            VS
          </div>
          <Side side={data.b} label={label} />
        </div>
        <div
          style={{
            display: "flex",
            justifyContent: "center",
            fontSize: 26,
            opacity: 0.6,
            marginTop: 48,
          }}
        >
          DWZ/Elo-Vergleich · OpenPairing
        </div>
      </div>
    ),
    {
      width: 1200,
      height: 630,
      headers: { "cache-control": SUCCESS_CACHE_CONTROL },
    },
  );
}
