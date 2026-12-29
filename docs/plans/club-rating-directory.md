# Plan: schach.in-style Club & Rating Directory (ELO + DWZ)

## Context

[schach.in](https://schach.in/?q=göppingen) is a public, searchable **directory of German chess clubs/venues** — find clubs by postcode/city, see them on a map, browse schools, awards, and aggregate statistics ("Zahlen"). It does **not** itself surface player ratings.

The user wants that directory concept built into this Swiss-Manager app, **reframed around the ELO (FIDE) and DWZ rating data the app already imports**. The app already has the raw material:

- `RatingList` / `RatingListEntry` rows carry `name`, `rating`, `club`, `federation`, `fideId`, `nationalId`, `pkz`, `dwzIndex`, `membershipActive` (DWZ, FIDE Standard/Rapid/Blitz, National lists). `prisma/schema.prisma:1123`
- `mergeRawEntries()` + `sortMergedEntries()` already collapse a player's DWZ + FIDE rows into **one row exposing both DWZ and Elo** — pure, DB-free, directly reusable. `src/lib/rating-lists/search-merge.ts`
- A fuzzy, umlaut-aware player search exists but is **auth-gated**. `src/app/api/rating-lists/search/route.ts`
- Cross-tournament player profiles with **career DWZ charts** already exist. `src/app/public/players/[slugOrId]/page.tsx`
- `leaflet` / `react-leaflet` and `recharts` are already dependencies.

**Decisions locked with the user:**
- Build all four: **Club directory + profiles**, **Public player rating lookup**, **Geographic search + map**, **Statistics dashboard**.
- Club data is **derived from imported rating lists** (no new roster import).
- Map coordinates are **imported** from a dedicated club-coordinates dataset (we have none today).

**Outcome:** a public, unauthenticated section — `/public/clubs`, `/public/clubs/[slug]`, a map, `/public/players` (rating lookup), `/public/stats` — surfacing clubs, their rosters with DWZ+Elo, and rating statistics, mirroring schach.in's UX on top of existing data.

---

## Key design choices

- **Materialized `Club` table**, refreshed after each rating-list import. On-the-fly `GROUP BY club` over tens of thousands of entries per page-load is too heavy; a materialized table with precomputed aggregates matches the existing `JobRun`/sync pattern and keeps the directory fast.
- **Club join key = DSB club code (`vkz`)** where available. DSB `nationalId` is `${vkz}-${mglNr}`; the `vkz` prefix is a stable per-club code shared by the coordinates dataset (DSB lists are ZPS/vkz-keyed). Fall back to a normalized club-name key for FIDE-only / non-DSB clubs. This makes both aggregation and coordinate-matching reliable rather than fragile string matches.
- **Reuse `mergeRawEntries`** for the club roster and the public player lookup so DWZ + Elo appear on one row per human — no new merge logic.
- **Coordinates are optional**: a club with no coordinates still appears in the list/profile; it just isn't placed on the map.
- **Public + read-only**: all new player/club pages live under `src/app/public/` and `src/app/api/public/`, following the existing public-route pattern (no `requireAuth`).

---

## Schema (additive migration — hand-authored per worktree convention)

Add to `prisma/schema.prisma`:

```prisma
model Club {
  id          String   @id @default(cuid())
  slug        String   @unique          // url slug from name (+ disambiguator)
  name        String                    // canonical display name
  clubKey     String   @unique          // "vkz:<code>" or "name:<normalized>"
  federation  String?
  // Imported geo (nullable until coordinates dataset is loaded)
  zps         String?                    // DSB club code (vkz)
  postalCode  String?
  city        String?
  state       String?
  latitude    Float?
  longitude   Float?
  // Aggregates recomputed from RatingListEntry (geo preserved across refresh)
  memberCount Int      @default(0)
  avgDwz      Int?
  topDwz      Int?
  avgElo      Int?
  topElo      Int?
  computedAt  DateTime @default(now())

  @@index([clubKey])
  @@index([city])
  @@index([postalCode])
  @@index([memberCount])
}
```

Migration: create table + indexes only (additive, no backfill in SQL — backfill runs via the refresh job). Place under `prisma/migrations/<timestamp>_add_club_directory/migration.sql`. Run `prisma generate` after (per worktree-bootstrap memory).

---

## Implementation

### 1. Club aggregation + refresh service — `src/lib/clubs/`
- `club-key.ts` — `clubKeyFor(entry)`: extract `vkz` from `nationalId` (`split("-")[0]`, ignore `-0` placeholder) → `vkz:<code>`; else normalized club name → `name:<...>` (reuse `normalizeGermanName` from `src/lib/rating-lists/name-normalize.ts`). `slugify(name)`.
- `refresh-clubs.ts` — `refreshClubs()`: stream `RatingListEntry` rows that have a club, group by `clubKey`, compute `memberCount` (distinct humans via `identityKeyFor` from `search-merge.ts`, so one person isn't counted per list), `avgDwz`/`topDwz` (DWZ-type ratings), `avgElo`/`topElo` (FIDE_STANDARD ratings), pick display `name`/`federation`/`zps`/`city`. Upsert by `clubKey`, **preserving existing geo fields**. Returns counts for a `JobRun` record.
- `load-club-roster.ts` — for a club profile: fetch that club's `RatingListEntry` rows, run `mergeRawEntries` + `sortMergedEntries`, return one row per member with DWZ + Elo + title.
- `import-coordinates.ts` — parse a coordinates CSV (columns: zps/club, postalCode, city, state, lat, long; auto-detect delimiter like `national-parser.ts`), match to `Club` by `zps` then by `name`-key, fill geo fields. Report matched/unmatched counts.
- `rating-stats.ts` — counts (clubs, rated players, players w/ DWZ, players w/ Elo) and DWZ/Elo distribution buckets for the stats dashboard.

Wire `refreshClubs()` into the end of the rating-list import/sync pipeline (`src/lib/rating-lists/import-list.ts` / `dwz-sync.ts` / `fide-sync.ts`) so the directory stays current; guard with the existing sync lock.

### 2. Public API routes — `src/app/api/public/`
Follow the existing public-route shape (no auth, Zod-validated query, i18n errors):
- `clubs/route.ts` — `GET` directory: query `q` (name), `postalCode`, `city`, sort (`memberCount`|`avgDwz`|`avgElo`|`name`), pagination. Returns club summaries.
- `clubs/[slugOrId]/route.ts` — `GET` club profile: club row + roster (via `load-club-roster`).
- `clubs/map/route.ts` — `GET` lightweight markers (`id, slug, name, city, lat, long, memberCount`) for clubs with coordinates; optional bbox/postcode filter.
- `players/search/route.ts` — `GET` **public** player rating lookup. Extract the shared query+merge logic from the existing `rating-lists/search/route.ts` into `src/lib/rating-lists/search-query.ts` and call it from both (the existing route stays auth-gated; the public one returns the same merged DWZ+Elo rows).
- `clubs/stats/route.ts` — `GET` aggregates from `rating-stats.ts`.

### 3. Admin — `src/app/api/admin/clubs/` + `(dashboard)/admin`
- `refresh/route.ts` (`POST`, ADMIN+) — trigger `refreshClubs()`, log a `JobRun`.
- `coordinates/route.ts` (`POST`, ADMIN+) — upload coordinates CSV → `importCoordinates()`.
- Admin UI card: "Clubs" — show club count / last refresh, "Refresh now" button, coordinates-CSV upload. Mirror the existing rating-lists admin page structure.

### 4. Public UI — `src/app/public/`
- `clubs/page.tsx` — **Club directory**: search bar (name / postcode / city), sortable results list (member count, avg DWZ, avg Elo, city), List ↔ Map toggle. Reuse `@tanstack/react-table`.
- `clubs/[slugOrId]/page.tsx` — **Club profile**: header (name, location, member count, avg/top DWZ & Elo), roster table (sortable, DWZ + Elo + title columns), each member links to the existing player profile.
- `clubs/map/page.tsx` (or in-page toggle) — **Leaflet map** with markers from `clubs/map`; popup → club profile. Reuse the existing Leaflet usage pattern (dynamic import, ssr:false).
- `players/page.tsx` — **Public rating lookup**: search → merged results table (name, title, club, DWZ, FIDE Standard/Rapid/Blitz), rows link to the existing `public/players/[slugOrId]` profile.
- `stats/page.tsx` — **Statistics dashboard**: count cards + DWZ/Elo distribution histograms (Recharts), top clubs by avg rating, federation breakdown.
- Add nav links (Clubs / Players / Stats) to the public layout `src/app/public/layout.tsx`.

### 5. i18n — all 31 locales
Add namespaces `clubs`, `clubDirectory`, `ratingLookup`, `stats` (+ any new `apiError` keys). Author `de.json` (default) and `en.json`; replicate keys into the other 29 (per the 31-locale parity test `src/i18n/__tests__/translations.test.ts`).

---

## Dependency / open item
The **coordinates dataset itself** is external — schach.in's data isn't directly downloadable. The importer accepts a CSV keyed by DSB club code (zps) or club name; the user/admin supplies the file (e.g. a DSB club-address export or a geocoded list). Until loaded, the directory, profiles, lookup, and stats all work; only the **map** is empty. This is built so coordinates can be dropped in at any time.

---

## Testing (TDD — write failing tests first, per project conventions)
- **Unit (vitest, `__tests__/` beside source):**
  - `club-key` — vkz extraction, `-0` placeholder rejection, name fallback, slugify.
  - `refresh-clubs` — distinct-human member counts (no double-count across lists), avg/top DWZ vs Elo separation, geo preservation across refresh.
  - `import-coordinates` — zps match, name fallback, unmatched reporting; real + crafted CSV fixtures.
  - `rating-stats` — bucket boundaries, empty-data case.
  - shared `search-query` extraction — parity with existing search route behavior.
- **API route tests** — clubs list/profile/map/stats, public players search (pagination, filters, empty/short-query guards).
- **E2E (Playwright, `e2e/`)** — directory search → profile → member → player profile; rating lookup; map renders markers; stats page renders charts. Include axe accessibility checks.
- **i18n** — translation parity test stays green across 31 locales.

## Verification (end-to-end)
1. `npx prisma migrate` (hand-authored) + `prisma generate`.
2. Import a DWZ + a FIDE list (existing rating-list import), then trigger club refresh → confirm `Club` rows with member counts and avg DWZ/Elo.
3. Upload a small coordinates CSV → confirm clubs gain lat/long and appear on the map.
4. `npm run test` (vitest) and `npm run test:e2e` (Playwright) green.
5. Run the app, visit `/public/clubs`, search "Göppingen", open a club, follow a member to their profile, use `/public/players` lookup, open `/public/stats`.
