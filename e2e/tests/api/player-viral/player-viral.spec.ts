import { test, expect } from "../../../fixtures/base";
import type { APIRequestContext } from "@playwright/test";

/**
 * Contract coverage for the "viral" public-player surfaces: the biggest-movers
 * board + its JSON feed, the embeddable rating badge, the head-to-head compare
 * page, the profile page's share/embed/compare affordances, the OG image
 * routes, and the crawler entry points (sub-sitemap + robots.txt).
 *
 * DATA INDEPENDENCE — these endpoints all read the materialized rating
 * directories, which on a real dev/CI database are populated by DWZ/FIDE
 * imports, not by this suite. Seeding a synthetic mover would mean writing
 * RatingHistorySnapshot rows *and* rebuilding RankingEntry (a ~1 min full-table
 * job, see tests/api/rankings). So instead every player-scoped assertion runs
 * against a slug HARVESTED at runtime from movers.json (fallback:
 * rankings.json) — the same trick the public feeds themselves would hand a
 * crawler. When the database has no rating data at all the harvest comes back
 * empty and the player-scoped tests skip rather than fail: the shape-only
 * assertions (validation, sitemap, robots, page titles) still run.
 *
 * Tolerances baked in on purpose:
 *   - FIDE snapshots may be sparse, so the harvest asks for DWZ only and the
 *     badge is always requested with an explicit `?type=dwz` (the route's
 *     DEFAULT type is derived from the resolved profile key — a fide-keyed
 *     person defaults to Elo and would legitimately render "–").
 *   - The 365-day window is used for harvesting (widest net); the narrower
 *     30-day window is exercised for shape only.
 */

const HARVEST_LIMIT = 20;
/** Public boards hit the big materialized tables; dev DB is production-scale. */
const SLOW = 180_000;

interface HarvestedPlayer {
  /** Path segment for /public/players/<slug> and the badge/OG routes. */
  slug: string;
  /** Full display name as the API returns it, e.g. "Mustermann,Max". */
  name: string;
  /** Current DWZ — the digits the badge must render for `?type=dwz`. */
  dwz: number;
}

/* ------------------------------------------------------------------ */
/* Harvest                                                             */
/* ------------------------------------------------------------------ */

/** Worker-local cache: every test in this file shares one harvest. */
let harvested: HarvestedPlayer[] | null = null;

function slugFromProfileHref(href: unknown): string | null {
  if (typeof href !== "string") return null;
  const prefix = "/public/players/";
  if (!href.startsWith(prefix)) return null;
  const slug = href.slice(prefix.length);
  return slug.length > 0 && !slug.includes("/") ? slug : null;
}

/** Movers first (gives slug + name + rating in one shot), rankings as backup. */
async function harvestPlayers(
  request: APIRequestContext,
): Promise<HarvestedPlayer[]> {
  if (harvested) return harvested;
  const out: HarvestedPlayer[] = [];

  const movers = await request.get(
    `/api/public/players/movers.json?type=DWZ&window=365&direction=up&limit=${HARVEST_LIMIT}`,
    { timeout: SLOW },
  );
  if (movers.status() === 200) {
    for (const row of (await movers.json()).movers ?? []) {
      const slug = slugFromProfileHref(row.profileHref);
      if (!slug || typeof row.name !== "string") continue;
      if (!Number.isFinite(row.currentRating)) continue;
      out.push({ slug, name: row.name, dwz: Number(row.currentRating) });
    }
  }

  if (out.length < 2) {
    // No movers (a DB with only ONE import has no deltas yet) — fall back to
    // the plain ranking directory and rebuild the fide-keyed profile slug.
    const rankings = await request.get(
      "/api/public/players/rankings.json?perPage=25",
      { timeout: SLOW },
    );
    if (rankings.status() === 200) {
      for (const row of (await rankings.json()).rankings ?? []) {
        if (typeof row.fideId !== "string" || !row.fideId) continue;
        if (typeof row.name !== "string" || !Number.isFinite(row.dwz)) continue;
        const slug = `fide-${row.fideId}`;
        if (out.some((p) => p.slug === slug)) continue;
        out.push({ slug, name: row.name, dwz: Number(row.dwz) });
      }
    }
  }

  harvested = out;
  return out;
}

/** Skip-with-reason when the database carries no usable rating data. */
async function requirePlayers(
  request: APIRequestContext,
  count: number,
): Promise<HarvestedPlayer[]> {
  const players = await harvestPlayers(request);
  test.skip(
    players.length < count,
    `needs ${count} harvestable public player(s); found ${players.length} — DB has no rating data`,
  );
  return players;
}

/* ------------------------------------------------------------------ */
/* HTML helpers                                                        */
/* ------------------------------------------------------------------ */

/** Decode the entity forms Next/React emit, so assertions can use plain text. */
function decodeEntities(html: string): string {
  return html
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) =>
      String.fromCodePoint(parseInt(hex, 16)),
    )
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

/** German is the site default, but pin it so title assertions can't drift. */
const DE = { Cookie: "NEXT_LOCALE=de" } as const;

/** Surname only: the rendered name may be split across markup (chips, table
 *  cells), but the family name is always one contiguous text run. */
function surname(name: string): string {
  return (name.split(",")[0] ?? name).trim();
}

/* ------------------------------------------------------------------ */
/* movers.json                                                         */
/* ------------------------------------------------------------------ */

test.describe("Public player viral surfaces", () => {
  test("movers.json returns a ranked board with signed deltas", async ({
    request,
  }) => {
    test.setTimeout(SLOW * 2);

    const up = await request.get(
      "/api/public/players/movers.json?type=DWZ&window=30&direction=up&limit=5",
      { timeout: SLOW },
    );
    expect(up.status()).toBe(200);
    const upBody = await up.json();
    expect(Array.isArray(upBody.movers)).toBe(true);
    expect(upBody).toMatchObject({
      type: "DWZ",
      windowDays: 30,
      direction: "up",
      limit: 5,
    });
    // Top-N board: `limit` is a hard cap, and `total` mirrors the page size.
    expect(upBody.movers.length).toBeLessThanOrEqual(5);
    expect(upBody.total).toBe(upBody.movers.length);
    expect(typeof upBody.windowStart).toBe("string");

    for (const [i, row] of upBody.movers.entries()) {
      expect(row.rank).toBe(i + 1);
      expect(typeof row.name).toBe("string");
      expect(typeof row.subjectKey).toBe("string");
      expect(Number.isFinite(row.currentRating)).toBe(true);
      expect(Number.isFinite(row.previousRating)).toBe(true);
      // The board's whole point: risers gained points.
      expect(row.delta).toBeGreaterThan(0);
      expect(row.delta).toBe(row.currentRating - row.previousRating);
    }
    // Ordering: deltas are non-increasing down the page.
    const upDeltas = upBody.movers.map((r: { delta: number }) => r.delta);
    for (let i = 1; i < upDeltas.length; i++) {
      expect(upDeltas[i]).toBeLessThanOrEqual(upDeltas[i - 1]);
    }

    const down = await request.get(
      "/api/public/players/movers.json?type=DWZ&window=365&direction=down&limit=5",
      { timeout: SLOW },
    );
    expect(down.status()).toBe(200);
    const downBody = await down.json();
    expect(downBody.direction).toBe("down");
    expect(downBody.windowDays).toBe(365);
    expect(downBody.movers.length).toBeLessThanOrEqual(5);
    for (const row of downBody.movers) {
      expect(row.delta).toBeLessThan(0);
      expect(row.delta).toBe(row.currentRating - row.previousRating);
    }
    // Losers are ordered by the steepest drop first (most negative on top).
    const downDeltas = downBody.movers.map((r: { delta: number }) => r.delta);
    for (let i = 1; i < downDeltas.length; i++) {
      expect(downDeltas[i]).toBeGreaterThanOrEqual(downDeltas[i - 1]);
    }

    // The default view is DWZ / 30d / up — same contract, no params.
    const defaults = await request.get("/api/public/players/movers.json", {
      timeout: SLOW,
    });
    expect(defaults.status()).toBe(200);
    expect(await defaults.json()).toMatchObject({
      type: "DWZ",
      windowDays: 30,
      direction: "up",
    });
  });

  test("movers.json validates input (400 with error + details)", async ({
    request,
  }) => {
    for (const query of [
      "type=NATIONAL", // not a RankingType
      "window=45", // window is a closed set: 30 / 90 / 365
      "direction=sideways",
      "limit=0", // below the minimum
      "limit=100000", // above MOVERS_MAX_LIMIT — no silent clamp on the API
    ]) {
      const res = await request.get(
        `/api/public/players/movers.json?${query}`,
        { timeout: SLOW },
      );
      expect(res.status(), `?${query} must be rejected`).toBe(400);
      const body = await res.json();
      expect(typeof body.error).toBe("string");
      expect(body.error.length).toBeGreaterThan(0);
      expect(Array.isArray(body.details)).toBe(true);
      expect(body.details.length).toBeGreaterThan(0);
    }
  });

  test("movers page renders the German board title", async ({ request }) => {
    test.setTimeout(SLOW);
    const res = await request.get("/public/players/movers", {
      headers: DE,
      timeout: SLOW,
    });
    expect(res.status()).toBe(200);
    const html = decodeEntities(await res.text());
    // messages/de.json → movers.title
    expect(html).toContain("Größte Wertungssprünge");
    // The page links its own JSON export — the feed asserted above.
    expect(html).toContain("/api/public/players/movers.json");
  });

  /* ---------------------------------------------------------------- */
  /* badge.svg                                                         */
  /* ---------------------------------------------------------------- */

  test("badge.svg renders an SVG with the player's rating and CDN caching", async ({
    request,
  }) => {
    test.setTimeout(SLOW * 2);
    const [player] = await requirePlayers(request, 1);

    const res = await request.get(
      `/api/public/players/${encodeURIComponent(player!.slug)}/badge.svg?type=dwz`,
      { timeout: SLOW },
    );
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toContain("image/svg+xml");
    // Hotlinked from club sites and forum signatures.
    expect(res.headers()["access-control-allow-origin"]).toBe("*");
    // Daily rating sync → long shared-cache TTL, short browser TTL.
    const cacheControl = res.headers()["cache-control"] ?? "";
    expect(cacheControl).toContain("s-maxage");
    expect(cacheControl).toContain("public");

    const svg = (await res.text()).trim();
    expect(svg.startsWith("<svg")).toBe(true);
    expect(svg).toContain("</svg>");
    expect(svg).toContain(String(player!.dwz));
    expect(decodeEntities(svg)).toContain(surname(player!.name));

    // Style variant is a rendering switch, not a different resource.
    const square = await request.get(
      `/api/public/players/${encodeURIComponent(player!.slug)}/badge.svg?type=dwz&style=flat-square&trend=0`,
      { timeout: SLOW },
    );
    expect(square.status()).toBe(200);
    expect((await square.text()).trim().startsWith("<svg")).toBe(true);
  });

  test("badge.svg 404s (as JSON) for an unknown player", async ({
    request,
  }) => {
    test.setTimeout(SLOW);
    const res = await request.get(
      "/api/public/players/dsb-NOSUCHPLAYER00000-9/badge.svg",
      { timeout: SLOW },
    );
    expect(res.status()).toBe(404);
    // A broken embed must visibly break rather than render a placeholder SVG.
    expect(res.headers()["content-type"]).toContain("application/json");
    expect(typeof (await res.json()).error).toBe("string");
  });

  /* ---------------------------------------------------------------- */
  /* compare                                                           */
  /* ---------------------------------------------------------------- */

  test("compare page shows both players for ?a=&b=", async ({ request }) => {
    test.setTimeout(SLOW * 2);
    const players = await requirePlayers(request, 2);
    const [a, b] = players;

    const res = await request.get(
      `/public/players/compare?a=${encodeURIComponent(a!.slug)}&b=${encodeURIComponent(b!.slug)}`,
      { headers: DE, timeout: SLOW },
    );
    expect(res.status()).toBe(200);
    const html = decodeEntities(await res.text());
    expect(html).toContain(surname(a!.name));
    expect(html).toContain(surname(b!.name));
    // messages/de.json → playerCompare.statsHeading / .title
    expect(html).toContain("Spielervergleich");
  });

  test("compare page falls back to the picker state with one/no slug", async ({
    request,
  }) => {
    test.setTimeout(SLOW * 2);
    const [a] = await requirePlayers(request, 1);

    const oneSide = await request.get(
      `/public/players/compare?a=${encodeURIComponent(a!.slug)}`,
      { headers: DE, timeout: SLOW },
    );
    expect(oneSide.status()).toBe(200);
    const oneHtml = decodeEntities(await oneSide.text());
    expect(oneHtml).toContain(surname(a!.name));
    // playerCompare.pickOpponent — the second-side picker.
    expect(oneHtml).toContain("Mit wem vergleichen?");

    const noSide = await request.get("/public/players/compare", {
      headers: DE,
      timeout: SLOW,
    });
    expect(noSide.status()).toBe(200);
    const noHtml = decodeEntities(await noSide.text());
    expect(noHtml).toContain("Ersten Spieler wählen");
    expect(noHtml).toContain("Zweiten Spieler wählen");
  });

  /* ---------------------------------------------------------------- */
  /* profile page affordances                                          */
  /* ---------------------------------------------------------------- */

  test("player profile page ships the embed panel and the compare button", async ({
    request,
  }) => {
    test.setTimeout(SLOW * 2);
    const [player] = await requirePlayers(request, 1);

    const res = await request.get(
      `/public/players/${encodeURIComponent(player!.slug)}`,
      { headers: DE, timeout: SLOW },
    );
    expect(res.status()).toBe(200);
    const html = decodeEntities(await res.text());
    expect(html).toContain(surname(player!.name));
    // Embed panel — a harvested (rating-list backed) key is never email-keyed,
    // so the badge snippets must be present.
    expect(html).toContain("badge.svg");
    // Compare button: a button without an href (no per-player URL for
    // scrapers, components/profile/uncrawled-link.tsx).
    expect(html).toContain("Vergleichen");
    expect(html).not.toContain("/public/players/compare?a=");
  });

  test("a profile with tournament history also shows its rating-list identity", async ({
    request,
  }) => {
    test.setTimeout(SLOW * 2);

    // Seeded canonical profile: "Maximilian Fischer" (GM, SK Berlin) is on the
    // seeded DWZ list AND claimed with tournament history — exactly the case
    // where the page must render the rating-list view PLUS the activity tiles.
    const res = await request.get("/public/players/fide-12345001", {
      headers: DE,
      timeout: SLOW,
    });
    expect(res.status()).toBe(200);
    const html = decodeEntities(await res.text());
    // notFound() streams with HTTP 200 app-wide, so a status check can't tell
    // "seed absent" apart from "page rendered" — key off the player's full
    // name instead (bare "Fischer" also matches the embedded i18n bundle's
    // "Chess960 (Fischer-Random)" copy).
    test.skip(
      !html.includes("Maximilian Fischer") && !html.includes("Fischer, Maximilian"),
      "seeded player fide-12345001 not present",
    );
    // Rating-list identity: club text and the rating-tile labels.
    expect(html).toContain("SK Berlin");
    expect(html).toContain("Schnellschach");
    // Tournament activity tiles render alongside, not instead.
    expect(html).toContain("Turniere");
    expect(html).toContain("Siegquote");
  });

  /* ---------------------------------------------------------------- */
  /* OG images                                                         */
  /* ---------------------------------------------------------------- */

  test("OG player image renders a revalidatable PNG", async ({ request }) => {
    test.setTimeout(SLOW * 2);
    const [player] = await requirePlayers(request, 1);

    const res = await request.get(
      `/api/og/player/${encodeURIComponent(player!.slug)}`,
      { timeout: SLOW },
    );
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toContain("image/png");
    const body = await res.body();
    expect(body.byteLength).toBeGreaterThan(1000);
    // PNG magic number — proves it's a real render, not an error page.
    expect([...body.subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
    // Ratings change daily: the image must stay revalidatable.
    expect(res.headers()["cache-control"] ?? "").not.toContain("immutable");
  });

  test("OG compare image renders a PNG for two players", async ({
    request,
  }) => {
    test.setTimeout(SLOW * 2);
    const players = await requirePlayers(request, 2);
    const [a, b] = players;

    // Rate limit is 60/min/IP — a handful of requests per run is well under it.
    const res = await request.get(
      `/api/og/compare?a=${encodeURIComponent(a!.slug)}&b=${encodeURIComponent(b!.slug)}`,
      { timeout: SLOW },
    );
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toContain("image/png");
    const body = await res.body();
    expect(body.byteLength).toBeGreaterThan(1000);
    expect([...body.subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
    expect(res.headers()["cache-control"] ?? "").not.toContain("immutable");
  });

  /* ---------------------------------------------------------------- */
  /* crawler entry points                                              */
  /* ---------------------------------------------------------------- */

  test("player sub-sitemap and robots.txt are crawlable", async ({
    request,
  }) => {
    test.setTimeout(SLOW * 2);

    const sitemap = await request.get("/public/players/sitemap.xml", {
      timeout: SLOW,
    });
    expect(sitemap.status()).toBe(200);
    expect(sitemap.headers()["content-type"] ?? "").toContain("xml");
    const xml = await sitemap.text();
    expect(xml).toContain("<urlset");
    expect(xml).toContain("/public/players");
    // The tool hubs are unconditional entries (no DB rows required).
    expect(xml).toContain("/public/players/movers");
    expect(xml).toContain("/public/players/rankings");

    const robots = await request.get("/robots.txt", { timeout: SLOW });
    expect(robots.status()).toBe(200);
    const txt = (await robots.text()).toLowerCase();
    expect(txt).toContain("sitemap");
    // robots.ts must advertise the nested player sitemap — Next does not link
    // nested sitemaps into the root one.
    expect(txt).toContain("/public/players/sitemap.xml");
  });
});
