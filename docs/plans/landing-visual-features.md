# Landing page: 4 visual features (map, highlights reel, live ticker, animated stat charts)

## Context

The public landing page (`src/app/page.tsx`) already has a hero, a 4-tile stats strip, a
searchable/filterable tournament explorer, and a sidebar (activity feed + leaderboards). It is
intentionally minimal — CSS-only animation, no data viz, no map. Yet the data to make it much more
visual already exists and is unused:

- **`recharts`** is already a proven dependency (`src/components/charts/measured-chart.tsx`, DWZ charts) — no new dep for charts.
- **Highlights are persisted** (`Highlight` model: type/payload/createdAt/playerId, written on result-confirm) but never surfaced publicly.
- **`ViewMode` already declares `"map"`**; tournaments already carry `latitude`/`longitude` — only a `grid` view is built.
- **Kiosk snapshot helpers** (`getStandingsSnapshot`) already compute live standings per tournament.

This plan adds four missing, high-visual-impact features, all reusing existing data/infra. TDD
throughout. **All work happens in a fresh git worktree** (per repo workflow — parallel Claude tabs).

Confirmed decisions: **Leaflet + OpenStreetMap raster tiles** (no CSP changes; geolocation "near me"
deferred — blocked by `Permissions-Policy: geolocation=()`); **highlights = sidebar "Recent Moments"
section above the activity feed; live ticker = strip directly under the hero.**

## Hard constraint discovered (drives the map design)

`src/lib/security-headers.ts` sets `connect-src 'self'` and `img-src 'self' data: https:`. Leaflet
loads raster tiles as `<img>` → allowed by `img-src https:` → **works with zero security-header
changes.** MapLibre fetches style/glyphs/tiles via `connect-src` → would be blocked. Hence Leaflet.
Do **not** add OSM tile URLs to the Serwist service worker (OSM policy forbids bulk caching); the map
degrades to the "no locations" affordance offline.

---

## Execution approach

Fully agentic, in an isolated git worktree. On approval I will: (1) save this plan to
`docs/plans/landing-visual-features.md` (committed, per repo convention); (2) create a worktree off
`master`; (3) dispatch implementation to subagents (worktree-isolated) per feature, each running its own
red→green TDD loop, then run the full unit + e2e suites and `npm run build`/`lint` before reporting back.

## Setup (do first)

1. **Worktree**: create a git worktree off `master` (e.g. `worktree-landing-visuals`) and do all edits there. Run `npm install` in the worktree.
2. **Add map deps** (worktree only): `leaflet`, `react-leaflet@^5`, `react-leaflet-cluster`; dev `@types/leaflet`.
3. **Extract shared reduced-motion hook** (Features B & C depend on it):
   - NEW `src/hooks/use-reduced-motion.ts` — move `useReducedMotion` (the `useSyncExternalStore` trio) verbatim out of `src/components/kiosk/kiosk-shell.tsx:333`.
   - MODIFY `kiosk-shell.tsx` — import from the new module (behavior-preserving).
   - TEST `src/hooks/__tests__/use-reduced-motion.test.ts` — mock `matchMedia`; assert `true`/`false`, no-`window` safety, unsubscribe on unmount.

---

## Feature A — Highlights reel ("Recent Moments")

Surface persisted highlights in a sidebar section above the activity feed. No migration (model exists).

**New files**
- `src/lib/landing/highlight-format.ts` — pure: `HIGHLIGHT_META: Record<HighlightType,{icon,labelKey}>` (all 8 enum values), and `formatHighlightDescription(type, payload, t)` reading `payload` defensively (it's `Json`), falling back to a generic key when fields are missing.
- `src/components/landing/highlights-section.tsx` — mirrors `ActivitySection`: title, empty state, each item = `<Link>` to `/public/tournaments/${slug}` with icon + one-liner + truncated player name (`title=` attr). `useTranslations("landing")`.
- `src/app/api/public/highlights/route.ts` — `GET()` returns `loadLandingHighlights()` JSON, `Cache-Control: no-store` (optional client refresh).

**Modify**
- `src/lib/landing/types.ts` — add `LandingHighlight { id, type, payload, playerName, tournamentName, publicSlug, at }`.
- `src/lib/landing/loaders.ts` — add `loadLandingHighlights` (`unstable_cache`, tag `landing:highlights`, revalidate 60). Query `db.highlight.findMany({ where:{ dismissedAt:null, revokedAt:null }, orderBy:{createdAt:"desc"}, take:8, select:{ id,type,payload,createdAt, player:{ select:{ name, tournament:{ select:{ name, publicSlug } } } } } })`; flatten to wire type. Add `highlights` to `LANDING_CACHE_TAGS`.
- `src/app/api/public/tournaments/[slugOrId]/results/confirm/route.ts` — after highlight writes, best-effort `revalidateTag(LANDING_CACHE_TAGS.highlights)` (never block confirmation).
- `src/components/landing/landing-sidebar.tsx` — accept `highlights`, render `<HighlightsSection>` first.
- `src/app/page.tsx` — add `loadLandingHighlights` to the `Promise.all`; pass to `<LandingSidebar>`.
- `messages/{de,en,fr,ro}.json` — `highlightsTitle`, `highlightsEmpty`, one `highlightDesc*` per type + `highlightDescGeneric`.

**TDD order**: `highlight-format.test.ts` (8 type→icon/label mappings; rating interpolation; missing-payload fallback; STREAK_5 reads `length`) → extend `loaders.test.ts` (where excludes dismissed/revoked, take 8, desc order, flatten `player.name`/`tournament.name`) → `highlights-route.test.ts` (body + `no-store`).

## Feature B — Live standings ticker

Top-3 standings of up to 3 IN_PROGRESS tournaments, as a strip under the hero, auto-refreshing every 30s.

**New files**
- `src/components/landing/live-ticker.tsx` (`"use client"`) — `LiveTicker({ initial })`; single `setInterval(30s)` polling `/api/public/live-standings` with `clearInterval` cleanup + unmount guard; renders nothing when empty; reuses dark/mono stats-strip tokens + `liveNow` dot.
- `src/app/api/public/live-standings/route.ts` — `GET()` returns `loadLiveStandings()` JSON, `no-store`.

**Modify**
- `src/lib/landing/types.ts` — add `LiveStanding { tournamentName, publicSlug, currentRound, variant:"individual"|"team", top3:{rank,name,score}[] }`.
- `src/lib/landing/loaders.ts` — add `loadLiveStandings` (tag `landing:live`, revalidate 30): pick ≤3 IN_PROGRESS tournaments by player count; per tournament `await getStandingsSnapshot(id)` (reuse `src/lib/kiosk/snapshots.ts`); **skip WAM** (no flat rows); `score = variant==="team" ? matchPoints : score`; `currentRound = snapshot.round ?? 0` (include with empty `top3` if no round played). Add `live` to `LANDING_CACHE_TAGS`.
- `src/app/page.tsx` — add to `Promise.all`; render `<LiveTicker initial={live} />` directly under `<LandingHero>`, above `<LandingStats>`.
- `messages/{de,en,fr,ro}.json` — `liveTickerTitle`, `liveRoundOf` (reuse existing `liveNow`/`roundOf` if present).

**TDD order**: extend `loaders.test.ts` (mock `getStandingsSnapshot`: where `status:IN_PROGRESS`, order by players desc, take 3; individual→3 rows via `score`; team→`matchPoints`; **wam→omitted**; `round:null`→`currentRound:0`,`top3:[]`) → `live-standings-route.test.ts` → `live-ticker.test.tsx` (renders 2 items; `[]`→nothing; fake timers + mocked `fetch` → 30s triggers refetch; unmount clears interval).

## Feature C — Animated stat charts

Count-up the 4 big stat numbers + a 12-month "tournaments per month" sparkline. Reuse `recharts`.

**New files**
- `src/hooks/use-count-up.ts` (`"use client"`) — `useCountUp(target,{durationMs})` via rAF ease-out; returns `target` immediately when `useReducedMotion()` is true; export pure `countUpValue(start,target,t)` for unit testing.
- `src/components/landing/animated-stat-number.tsx` (`"use client"`) — renders `useCountUp(value)` through `format ?? toLocaleString`.
- `src/components/landing/tournaments-sparkline.tsx` (`"use client"`) — `MeasuredChart height={64}` → recharts `AreaChart` (mirror `src/components/dwz/dwz-history-chart.tsx`), one `<Area dataKey="count">`, no axes; `isAnimationActive={!reduced}`. SSR-safe via `MeasuredChart` (renders only once width>0).

**Modify**
- `src/lib/landing/types.ts` — add `TournamentTimeseriesPoint { month, count }`.
- `src/lib/landing/loaders.ts` — add `loadTournamentTimeseries` (tag `landing:timeseries`, revalidate 300): `$queryRaw` bucketing `createdAt` by month with `date_trunc('month', "createdAt" AT TIME ZONE 'UTC')` for last 12 months; JS gap-fill to exactly 12 contiguous points (0 → flat line); `bigint`→`Number`. Add `timeseries` to `LANDING_CACHE_TAGS`.
- `src/components/landing/landing-stats.tsx` — keep server shell (labels via `getTranslations`); swap the 3 numeric tiles for `<AnimatedStatNumber value={...} />` islands (pass raw numbers); accept new `timeseries` prop and render `<TournamentsSparkline>` beside/under the strip.
- `src/app/page.tsx` — add `loadTournamentTimeseries` to `Promise.all`; pass `timeseries` to `<LandingStats>`.
- `messages/{de,en,fr,ro}.json` — `tournamentsPerMonth` (caption/aria-label).

**TDD order**: `use-count-up.test.ts` (pure `countUpValue`: t=0→start, t=1→target, monotonic, ease-out; hook with reduced-motion mocked → returns target) → extend `loaders.test.ts` (mock `$queryRaw`: 12 contiguous points ending current month, populated month coerced from bigint, `[]`→12 zeros; source-guard that SQL contains `date_trunc` + `AT TIME ZONE`) → `animated-stat-number.test.tsx` (reduced-motion → final formatted value immediately).

## Feature D — Tournament map view (Leaflet + OSM)

Add a grid/map toggle to the explorer; map plots all geocoded tournaments with clustered, status-colored markers.

**New files**
- `src/lib/landing/map-data.ts` — pure: `hasCoords` predicate (note `0,0` is valid), `markerColor(status)` (IN_PROGRESS→`--bg-live`, SETUP→`--bg-warn`, COMPLETED→`--bg-muted`, else `--bg-accent`), `MAP_CAP=2000`, `toMapTournament(row)`.
- `src/app/api/public/tournaments/map/route.ts` — Zod-validate query (`q`/`type`/`status`); `where` reuses grid logic + `latitude:{not:null}, longitude:{not:null}`; `select` 6 fields; `take: MAP_CAP` + separate `count()`; returns `{ points, returned, matched, capped }`; `Cache-Control: public, s-maxage=60, stale-while-revalidate=300`.
- `src/components/landing/landing-map.tsx` (`"use client"`) — SSR-safe wrapper: owns fetch/loading/error/cap-banner state; `next/dynamic(() => import("./map-canvas"), { ssr:false, loading: Skeleton })`; renders "no locations" affordance + "showing N of M" banner when `capped` (no silent truncation).
- `src/components/landing/map-canvas.tsx` — inner client: static `react-leaflet` + `import "leaflet/dist/leaflet.css"`; `MapContainer`/`TileLayer` (OSM)/`MarkerClusterGroup`/`Marker` (`L.divIcon` via `markerColor`, sidesteps broken-icon-asset issue; IN_PROGRESS reuses `bgPulse` keyframe respecting reduced-motion)/`Popup` (name + reuse `StatusBar` from `src/components/board-grid/status-bar.tsx` + "View →" link).
- `src/components/landing/landing-view-toggle.tsx` — grid/map segmented control (`aria-pressed`, i18n `viewGrid`/`viewMap` — already exist in all 4 locales).

**Modify**
- `src/lib/landing/explorer-state.ts` — add `VALID_VIEWS=["grid","map"]`, `parseView(params)` (default grid on missing/garbage), include `view` in `serializeQuery` (omit when grid). Keep `view` parallel to `parsePage` so `FilterState`/`isDefaultState` and their tests stay untouched.
- `src/components/landing/landing-explorer.tsx` — parse view; render toggle; conditionally mount `<LandingGrid>` vs `<LandingMap>`. Map gets its own fetch to the map endpoint (respects `type`/`status`/`q`; ignores sort/pagination); grid `data`/`initial`/`useEffect` left exactly as-is (provably unchanged). Map JS/CSS only loads when map is mounted.
- `src/lib/landing/types.ts` — add `MapTournament` / `MapResponse`.
- `src/app/globals.css` — `.bg-map`, `.bg-map-marker` (+`.live`), `.bg-map-cap-note` (reuse `bgPulse`, `--bg-live`/`--bg-warn`/`--bg-muted`/`--bg-accent`).
- `package.json` — the 3 map deps + `@types/leaflet`.
- `messages/{de,en,fr,ro}.json` — `mapCapped`; reuse existing `viewGrid`/`viewMap`/`mapWithoutCoords`.

**Out of scope (confirmed)**: "Near me"/geolocation (blocked by `Permissions-Policy`) — leave `chipNearMe`/`mapEnableLocation` keys dormant. MapLibre (would require widening `connect-src`).

**TDD order**: `map-data.test.ts` (`hasCoords` null/0/valid; `markerColor` all statuses + default; `toMapTournament` projection; `capped` arithmetic) → `map-route.test.ts` (where includes lat/lng-not-null; filters honored; `take:MAP_CAP`; `matched`/`returned`/`capped`; cache header; 500→i18n error) → extend `explorer-state.test.ts` (`parseView` defaults/round-trip; `serializeQuery` omits `view=grid`; regression: `FilterState`/page serialization unchanged) → `map-ssr-guard.test.ts` (source-read: `landing-map.tsx` never statically imports leaflet and uses `dynamic(...,{ssr:false})`; `map-canvas.tsx` imports `leaflet/dist/leaflet.css`).

## Feature E — Seed data (`npm run seed`) so all four features are visibly populated

`prisma/seed.ts` + `prisma/seed/{helpers,journey-bundle}.ts` already create the SETUP/IN_PROGRESS/COMPLETED
tournament matrix and call `seedHighlightsForTopPlayers`. Four targeted gaps prevent the new features
from showing meaningful data; close each:

1. **Map needs coordinates on the core tournaments.** Main `TEST` tournaments set a `location` string
   but no `latitude`/`longitude` — only the showcase block geocodes. Reuse the existing `CITIES` pool +
   `maybeCoords(i)` helper (`prisma/seed.ts:~1420`) to backfill `latitude`/`longitude` on the main `TEST`
   tournaments (map their existing `location` city to coords, keep the ~20% "Online"/null to exercise the
   "Location TBD" fallback). **Ensure ≥1 IN_PROGRESS tournament has coords** so the live-colored (pulsing)
   marker and clustering are both visible.

2. **Timeseries sparkline needs spread `createdAt`.** No seed row backdates `createdAt`, so all land in the
   current month → sparkline is one spike + 11 zero months. Add a `createdAt` override (deterministic, e.g.
   distribute across the last 12 months by index — `new Date(Date.now() - n*30*dayMs)`) when creating the
   showcase/TEST tournaments, so the 12-month chart shows a believable trend. Pass it through the `t(...)`
   creation helper.

3. **Highlights reel needs variety + display-complete payloads.** Expand `seedHighlightsForTopPlayers`
   (`prisma/seed/journey-bundle.ts`) to cover more `HighlightType` values (add `UPSET_GIANT_SLAYER`,
   `STREAK_5`, `PERFECT_HALF`, `BOARD_HERO`) with payloads carrying every field the formatters read
   (`length` for streaks, `round` for `PERFECT_HALF`, rating fields for slayers). Seed ~6–8, all with
   `dismissedAt: null` / `revokedAt: null` (already the default) on players whose tournament has a
   `publicSlug` so the reel links resolve.

4. **Live ticker** — already satisfied: IN_PROGRESS tournaments with completed rounds exist (standings
   compute). Verify ≥1 individual **and** ≥1 team IN_PROGRESS tournament each have ≥1 completed round so
   `top3` is non-empty and both `variant` branches are exercised.

**TDD/verify for seed**: the seed has `prisma/seed/__tests__/` — add/extend an assertion that after seeding,
`db.tournament.count({ where: { latitude: { not: null } } }) > 0`, highlights span ≥5 distinct types
undismissed, and tournament `createdAt` values span ≥6 distinct months. Otherwise verify by running
`npm run seed` then loading `/`.

## Feature F — End-to-end tests (Playwright)

Unit tests (vitest, TDD above) cover loaders/helpers/routes in isolation. E2E tests verify the features
render and behave against a seeded DB. Follow `e2e/CLAUDE.md`: specs go under `e2e/tests/{api,ui}/landing/`,
reuse `e2e/fixtures/base.ts` + `e2e/helpers/` (don't fork the harness), run via `./e2e/run.sh`. These
depend on Feature E seed data being present.

**`api` project** — `e2e/tests/api/landing/landing-feeds.spec.ts` (no browser, endpoint contracts):
- `GET /api/public/highlights` → 200, JSON array; each item has `type`, `playerName`, `tournamentName`, `at`; none dismissed/revoked.
- `GET /api/public/live-standings` → 200, array; each entry has `top3` (≤3), `currentRound`, `variant ∈ {individual, team}`; WAM absent.
- `GET /api/public/tournaments/map` → 200, `{ points, returned, matched, capped }`; every point has numeric `lat`/`lng`; `?status=IN_PROGRESS` filters; `?type=SWISS` filters; `capped === (matched > returned)`.

**`ui` project** — `e2e/tests/ui/landing/landing-visuals.spec.ts` (browser, user-visible behavior):
- Landing loads; stats tiles show non-zero numbers after count-up settles; sparkline `<svg>` present.
- "Recent Moments" section renders ≥1 highlight; clicking one navigates to `/public/tournaments/...`.
- Live ticker visible with ≥1 in-progress tournament + a live dot; assert top-3 rows render.
- Grid↔map toggle: click "Map" → URL gains `?view=map`, Leaflet container (`.leaflet-container`) mounts, marker(s) present; click a marker → popup shows status badge + "View" link; reload with `?view=map` restores map (URL-state). Click "Grid" → markers gone, cards back, `view` param dropped.
- Filter interaction on map: applying a `status`/`type` chip then switching to map shows the filtered subset (marker count changes).
- Reduced-motion: with emulated `prefers-reduced-motion: reduce`, stat numbers show final values immediately (no long count-up) and marker pulse is disabled.
- Empty-state guard: (optional, separate spec or skipped if seed always has live data) when no IN_PROGRESS tournaments, ticker renders nothing rather than an empty strip.
- Commit screenshot snapshots only after visual review (per e2e/CLAUDE.md); rebaseline intentionally.

**Verify**: `npm run test:e2e:api` then `npm run test:e2e:ui` (or `./e2e/run.sh --driver {api,ui}`) green against a freshly seeded DB.

---

## Sequencing

1. Worktree + deps + reduced-motion hook extraction.
2. Feature A → B → C → D, each: wire type → failing pure-helper test → helper → failing loader test → loader → API route → component → page wiring → i18n keys.
3. `page.tsx` `Promise.all` grows 4→7 loaders (all independent, parallel — no ordering constraints).
4. Feature E (seed) last, once the features render — so seeded data can be eyeballed against the live UI.
5. Feature F (Playwright e2e) after seed — depends on seeded data being present.

## Risk / watch-items

- `loadLiveStandings` calls `getStandingsSnapshot` ≤3×/revalidation — the 30s cache shields Postgres; kiosk already calls it per request, so no worse.
- `Highlight.payload` is `Json` → defensively read in `formatHighlightDescription` (tests cover missing-field fallback).
- Best-effort `revalidateTag` in confirm route must never block result confirmation.
- i18n key-parity vitest must pass for all 4 locales (DE/EN/FR/RO) — run last.
- No Prisma migration needed (all models/enums/fields exist).

## Verification

- `npx vitest run src/lib/landing src/hooks src/app/api/public src/components/landing` — all new + extended unit tests green (red-first per TDD).
- `npm run lint` and `npm run build` (build catches the Next 16 `ssr:false`-in-client-component rule and recharts/leaflet SSR boundaries).
- `npm run dev` → visit `/`: numbers count up; sparkline renders; live ticker shows in-progress tournaments and refreshes after 30s; "Recent Moments" lists highlights; grid/map toggle works, markers cluster, popups link out, "showing N of M" appears when capped; reduced-motion (OS setting) disables count-up + marker pulse.
- i18n: switch `NEXT_LOCALE` to confirm all new strings render in DE/EN/FR/RO.
- (Map full-render is covered by the Playwright/axe matrix per `src/components/CLAUDE.md`, not vitest.)
