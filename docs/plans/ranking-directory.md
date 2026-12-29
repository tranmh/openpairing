# Browsable Rating Ranking Directory (`/public/players/rankings`)

> **Status: IMPLEMENTED** (2026-07-06). As-built deviations from the plan below:
> - Admin heal endpoint is a **sibling** `/api/admin/rankings/refresh` instead of piggybacking on `/api/admin/clubs/refresh` — each rebuild takes ~1 min on a full DB, and chaining both would blow the club e2e spec's budget. The post-sync hooks still run clubs → rankings in order.
> - The rebuild transaction sets `SET LOCAL synchronous_commit = off` (derived table, rebuildable) — measured 4 min → ~70 s on production-scale data (826k persons from 1.4M source rows).
> - Rankings refresh runs after **every** non-skipped FIDE import (Rapid/Blitz carry their own columns), unlike the clubs refresh (Standard only).
> - Junk preset URLs render the 404 UI but respond HTTP 200 — pre-existing app-wide streaming behavior (clubs pages do the same), not specific to this feature.

## Context

The DWZ-centric public pages (`/public/clubs`, `/public/players`) are the app's strongest player magnets, but `/public/players` is lookup-only — there is no browsable ranking ("Top 100 of my club / city / Bundesland / age group"). Rankings are the most-shared page type on rating portals and each list is an SEO landing page built from data already imported. This plan adds a chess-results/schachbund-style ranking directory.

**User decisions:**
- Pool: DWZ **+ full FIDE world list** (~1.3M humans) — but architected to stay fast on the small production server.
- Dimensions: rating type (DWZ / FIDE Std / Rapid / Blitz), club + region (city/Bundesland), age brackets, gender.
- Default: **active members only** (toggle to include passive/inactive).
- Shape: dynamic filtered page **plus** stable pre-rendered SEO landing URLs.

## Architecture (the "smart performance" part)

Mirror the proven `Club` materialization pattern (`src/lib/clubs/refresh-clubs.ts`), with two upgrades:

1. **New materialized table `RankingEntry`** — one row per *human* (not per rating-list row), deduped by person key (`pkz` for DWZ, `fideId` for FIDE-only). Carries all four ratings as columns plus filter attributes. **All indexes live on this new table** — the "no new indexes on `RatingListEntry`" constraint stays intact.
2. **Rebuild entirely in Postgres** (set-based `INSERT … SELECT` via `$executeRaw`), not by streaming 1.3M rows through Node — zero Node memory per row, aligned with the server-side-SQL preference for the small server. `DELETE` + `INSERT` inside one transaction (readers keep seeing old data until commit; no `TRUNCATE` ACCESS EXCLUSIVE lock), then `ANALYZE`.

No stored rank numbers — rank = row position under the active sort (stable), "rank within club/state" = indexed `COUNT(*) WHERE … AND rating > x`. This avoids full-table renumbering per filter combination.

### Schema (hand-authored additive migration)

```prisma
model RankingEntry {
  id          String   @id @default(cuid())
  personKey   String   @unique      // pkz | "fide:"+fideId
  name        String
  title       String?
  fideId      String?
  pkz         String?
  dwz         Int?
  dwzIndex    Int?
  fideStd     Int?
  fideRapid   Int?
  fideBlitz   Int?
  birthYear   Int?
  sex         String?
  federation  String?               // FIDE country / GER for DSB
  club        String?
  clubSlug    String?               // → /public/clubs/[slug]
  city        String?
  state       String?               // Bundesland, from Club geo
  active      Boolean  @default(true)
  computedAt  DateTime @default(now())

  @@index([active, dwz(sort: Desc)])
  @@index([active, fideStd(sort: Desc)])
  @@index([active, fideRapid(sort: Desc)])
  @@index([active, fideBlitz(sort: Desc)])
  @@index([clubSlug])
  @@index([federation])
  @@index([state])
}
```

Composite `(active, rating DESC)` indexes serve the default active-only sort directly; low-cardinality facets (state/federation/sex/age) filter within them. Add further composites only if `EXPLAIN ANALYZE` on production-sized data demands it (verification step).

**Migration impact:** additive table only; no existing table touched; backfill happens via the refresh job, not the migration; no locks beyond table creation; rollback = drop table. Migration hand-authored per worktree bootstrap convention.

### Dedup / merge rules (in SQL, mirroring `search-merge.ts` semantics)

- DWZ: `DISTINCT ON (pkz)` preferring `membershipActive = true` row (a person's authoritative club); persons with only passive rows → `active = false`.
- FIDE Std/Rapid/Blitz: one value per `fideId` per list type.
- Join DWZ persons ↔ FIDE values via `fideId`; FIDE-only persons get their own row (`personKey = 'fide:'||fideId`).
- Region: join `club` string → `Club` (name match; Club rows were built from these same strings) to attach `clubSlug/city/state`. Log the match-rate; mismatches keep null region.
- Skip in-progress lists (`ratingList.playerCount > 0` guard, same as refreshClubs).

## Implementation steps (TDD, in a worktree)

### 1. Capture the FIDE inactivity flag (prerequisite)
Today `fide-sync.ts:166` hardcodes `membershipActive: null`, so a worldwide pool would drown in inactive players. FIDE XML carries `<flag>i|wi|w</flag>`.
- `src/lib/rating-lists/fide-parser.ts` — add `flag` to the extracted tag set in `buildEntry()` + streaming whitelist; expose `inactive: boolean`.
- `src/lib/rating-lists/fide-sync.ts` — map to `membershipActive: !inactive`.
- Tests first: extend parser tests using the existing real FIDE fixture (`__tests__/fixtures/real/`); assert flag extraction. Streaming stays memory-bounded (no new buffering).

### 2. Prisma model + migration
`prisma/schema.prisma` + hand-authored SQL migration (additive, see impact above). `npx prisma generate`.

### 3. Refresh job — `src/lib/rankings/refresh-rankings.ts`
Set-based SQL rebuild as specified. Returns counts for a `JobRun` record (pattern: `RefreshClubsResult`). Runs under the rating-list sync lock. Hook into the same four trigger points as `refreshClubs`: `dwz-sync.ts`, `fide-sync.ts`, `src/app/api/admin/clubs/refresh/route.ts` (or a sibling admin route), and startup refresh (`club-refresh-startup.ts` pattern). Tests: integration suite (`npm run test:integration`) with crafted multi-club/multi-list fixtures asserting dedup (active-row preference, FIDE-only persons, region attach).

### 4. Query layer — `src/lib/rankings/ranking-query.ts` + `src/lib/rankings/facets.ts`
- Zod schema in `src/lib/validations/` for params: `type` (DWZ|STD|RAPID|BLITZ), `federation`, `state`, `city`, `club`, `ageBracket` (U8…U25, S50, S65 — computed from `birthYear` vs current year; pure util with unit tests), `sex`, `includeInactive`, `page`.
- Paginated via existing `src/lib/pagination/`; page size 50, offset capped (e.g. ≤ page 200) — deep pages get a "refine your filter" notice, not silent truncation.
- `personRank(personKey, scope)` helper for profile chips (`COUNT(*)` with rating >).

### 5. Pages — `src/app/public/players/rankings/[[...preset]]/page.tsx`
- One optional-catch-all route: no segment → dynamic filtered page (searchParams); preset segment → canonical SEO landing (e.g. `deutschland`, `bayern`…16 Länder, `frauen`, `u8`…`u25`, `senioren`, `blitz`, `rapid`, `fed/[code]`). Preset registry in `src/lib/rankings/presets.ts` maps slug → filter set + localized title; `generateMetadata` with canonical URL.
- UI in `src/components/rankings/`: filter bar (pattern: `landing-filter-bar.tsx` / `ClubDirectory` filters), paginated table (rank #, name → player profile link, title badge, club → club page link, region, birth year, ratings, active badge when inactive included), print button + JSON export menu (patterns: `public-export-menu.tsx`, `public-print-button.tsx`).
- Cache: landing presets are heavy-read/slow-change — use route-level revalidation (e.g. `revalidate` ≥ 1h; data only changes on weekly/monthly imports).
- Entry points: card/link on `/public/players` lookup page and on `/public/clubs` directory; "view full ranking" links from club pages.

### 6. Player-profile rank chips
In `src/lib/profile/load-profile-data.ts` + profile page: "#12 in \<club\> · #418 in \<Bundesland\>" chips linking into the corresponding preset/filtered ranking. Only for persons present in `RankingEntry`.

### 7. Public JSON export
`src/app/api/public/players/rankings.json/route.ts` — same params as the page, follows existing public-JSON conventions (see `src/app/api/CLAUDE.md`; skill `add-api-route`).

### 8. Sitemap (new — none exists today)
`src/app/sitemap.ts` listing ranking preset URLs + key public surfaces (clubs, stats, events). Small, static-ish; makes the SEO goal real.

### 9. i18n
New keys authored in `de.json` + `en.json`, propagated to all 31 locales (parity test `src/i18n/__tests__/translations.test.ts` enforces).

## Out of scope (explicit)
- No changes to `RatingListEntry` indexes or import throughput paths (only the additive flag field mapping in step 1).
- World top-lists get no dedicated preset pages beyond `fed/[code]` in v1.
- Historic "rank over time" (would need per-import rank snapshots) — later; `RatingHistorySnapshot` already covers rating-over-time on profiles.
- Tournament-type sweep: N/A (feature is rating-list-scoped, no tournament setup/pairing/round surface).

## Verification
1. Unit: `npx vitest run src/lib/rankings src/lib/rating-lists` (parser flag, brackets, presets, query builder).
2. Integration: `npm run test:integration` — refresh dedup correctness on crafted fixtures.
3. Perf on production-sized data: load a real full FIDE XML + DWZ ZIP locally (fixtures/downloads), run refresh, then `EXPLAIN ANALYZE` the top-list, state-filtered, and club-count queries — each must use the composite indexes (< ~50 ms); record refresh duration + table size in the PR. Watch Node RSS during refresh (must stay flat — SQL does the work).
4. e2e: api project (rankings.json params/pagination), ui project (filter interactions, preset page renders, profile chips).
5. Manual: `npm run dev` → browse `/public/players/rankings`, `/rankings/bayern`, `/rankings/u14`, toggle inactive, click through to player/club pages; verify German + English copy.
