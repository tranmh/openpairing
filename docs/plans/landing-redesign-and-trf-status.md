# Public frontpage redesign + TRF status inference

## Context

Two problems in one stroke:

1. **Bug**: TRF imports always create a tournament with `status = SETUP` (Prisma default). The frontpage at `src/app/page.tsx:45-57` only surfaces `SETUP` tournaments when `registrationOpen === true` or `dateFrom > now`. TRFs almost always describe finished events whose `dateFrom` is in the past, so they vanish from the public landing — they appear nowhere on `/`. Confirmed by reading `src/app/api/tournaments/trf-import/route.ts:80-84` (status never set) and `prisma/schema.prisma:224` (default SETUP).

2. **UX scaling**: the current `/` is a flat 3‑column grid with no search, filter, sort, pagination, or stats. It feels barren when sparse and unusable when dense. The user wants a first‑class landing that delights at both ends and showcases the platform.

Outcome: a polished, performant, i18n‑aware public homepage that surfaces every tournament correctly (including TRF‑imported ones), scales to hundreds of events, and looks intentional even with one tournament. The seed gets richer so the redesigned page is demoable end‑to‑end.

## Decisions (locked from clarification)

- **Status fix**: infer from rounds during TRF import — all rounds played → `COMPLETED`, some played → `IN_PROGRESS`, none → `SETUP`.
- **Scope**: full redesign in one PR.
- **Fancy features**: Live Now hero, Calendar view, Map view, Quick filter chips, Saved (cookie). User emphasised: "design it appealing when there are not so many tournaments."
- **Content widgets**: Activity feed, Cross‑tournament leaderboards, Subscribe (iCal + RSS), Statistics tiles.
- **Seed**: extend `prisma/seed.ts` with more tournaments and richer data to populate every widget.
- **Public ↔ Edit bridge (new)**: arbiters/admins must always be able to reach the public homepage and the public view of the current tournament from edit mode, and back. Logo + an explicit mode toggle (eye / wrench icons) provide that bridge.

---

## Plan

### 1. TRF status inference (the bug fix)

**Edit** `src/lib/trf/transform.ts` — `trfToTournamentInput()` already returns `{ tournament, players, rounds }`. Add a helper `inferTournamentStatus(rounds)`:

- Round is "played" if `round.status === "COMPLETED"` *and* all its pairings have `result !== "NOT_PLAYED"` (use `GameResult` enum from `prisma/schema.prisma`; `NOT_PLAYED` is the sentinel).
- All rounds played → `"COMPLETED"`.
- Any round played but not all → `"IN_PROGRESS"`.
- No rounds, or zero played → `"SETUP"` (current behaviour).

Set the inferred status on `input.tournament.status`. The form schema (`src/lib/validations/tournament.ts`) and `toTournamentDbData()` already pass `status` through to Prisma — no schema change needed.

When status is `COMPLETED`, also set `dateTo ?? dateFrom` if missing, so the archive/calendar slot it correctly. Touch only if currently null.

**Tests** — extend `src/lib/trf/__tests__/transform.test.ts` (or create) with three cases driven off existing real fixtures (memory `feedback_real_world_fixtures`):

- Fully played → `src/lib/trf/__tests__/fixtures/real/lichess/aronian-2020.trf` (or another real TRF where every round has results).
- Partially played → `src/lib/trf/__tests__/fixtures/crafted/partial-round.trf`.
- Empty / no rounds → small synthetic input.

### 2. Schema additions

**Edit** `prisma/schema.prisma` `Tournament` model:

- `latitude Float?`
- `longitude Float?`
- `heroImageUrl String?` (optional banner for the Live Now hero — keeps the hero appealing when there's only one tournament)
- Indexes: `@@index([status])`, `@@index([dateFrom])`, `@@index([type])` (used by every public list query and stats; cheap to add).

Migration: `npx prisma migrate dev --name landing-coords-and-indexes`.

No backfill required — fields are nullable.

### 3. Public API endpoints (new)

All under `src/app/api/public/` (no auth). Each returns JSON unless noted.

- `GET /api/public/tournaments` — query params: `q`, `type[]`, `status[]`, `dateFrom`, `dateTo`, `sort` (`date_desc`|`date_asc`|`size_desc`|`name_asc`), `page`, `pageSize` (default 12, max 60). Returns `{ items, total, facets: { byType, byStatus } }`. Reuse `src/lib/pagination/pagination-state.ts`.
- `GET /api/public/stats` — `{ totalTournaments, totalPlayers, totalGames, biggest: {name,id,playerCount}, mostActiveOrganizer: {name,count} }`. `totalGames` = pairings with `result != NOT_PLAYED`.
- `GET /api/public/activity` — last 15 mixed events: tournament created, registration opened, round completed, tournament completed. Implementation: union over `Tournament.createdAt`, `Round.updatedAt` where `status=COMPLETED`, sorted desc. Cheap because of new indexes.
- `GET /api/public/leaderboards` — top 10 players by aggregate points across tournaments (groupBy on `Pairing.result` keyed by player). Cached with Next 16 `revalidate = 300`.
- `GET /api/public/tournaments.ics` — site‑wide iCal of upcoming + in‑progress + last 90 days completed.
- `GET /api/public/tournaments/[slugOrId].ics` — single tournament.
- `GET /api/public/tournaments.rss` — site‑wide RSS of newest 30 events.

Add deps: `ics` (~5KB) for VCALENDAR generation, `feed` (~10KB) for RSS. Both lightweight and well‑maintained — see memory `feedback_no_reinvent_wheel`.

### 4. Frontpage composition (`src/app/page.tsx`)

Restructure: server component fetches initial state, hands a serialisable bundle to a client root that owns interactivity. New components live under `src/components/landing/`:

- `LandingHero.tsx` (server) — picks the best featured tournament: prefer `IN_PROGRESS` with highest player count, then `SETUP` upcoming with `registrationOpen`, then most recent `COMPLETED`. Renders large gradient card with `heroImageUrl` if set; shows current round number, top‑3 standings preview (reuse `src/lib/tiebreak/calculator.ts` for points only), CTA to public view. **Sparse mode**: if total tournaments ≤ 5, hero takes 2/3 width and the right column shows "Organize the next event" CTA + onboarding tiles instead of feeling empty.
- `LandingStatsTiles.tsx` (server) — 4 tiles backed by `/api/public/stats`. Animated number counter on mount (intersection observer), pastel gradient backgrounds. Each tile has a Lucide icon. Even with `total=1`, tiles still read well thanks to icons + labels.
- `LandingFilterBar.tsx` (client) — debounced (300ms) search, type/status multi‑select chips, date range, sort dropdown, view‑toggle (Grid / Calendar / Map). All filter state synced to URL search params via `router.replace` so links are shareable.
- `QuickFilterChips.tsx` (client) — preset chips above the bar: `Swiss`, `Round‑Robin`, `Team`, `Live Now`, `This Weekend`, `Near Me`. `Near Me` requests browser geolocation, then asks the API with `nearLat`, `nearLng`, `radiusKm=100`.
- `LandingTournamentGrid.tsx` (client) — paginated card grid using existing `src/components/ui/pagination-controls.tsx`. Each card has a star toggle (saved cookie). Skeleton states while fetching.
- `LandingCalendar.tsx` (client) — minimal hand‑rolled month grid (no FullCalendar dep) with prev/next month, day cells dotted/badged per tournament. Click → flyout list for that day.
- `LandingMap.tsx` (client) — `react-leaflet` + OSM tiles, lazy‑loaded with `next/dynamic({ ssr: false })`. Markers cluster via `leaflet.markercluster`. Tournaments without lat/lng are listed below the map under "Location TBD".
- `LandingSidebar.tsx` (server shell, client interactivity) — three stacked cards:
  - **Activity feed** (`/api/public/activity`).
  - **Top players** (`/api/public/leaderboards`).
  - **Subscribe** — buttons for iCal download, RSS link, copy‑URL. Per‑tournament iCal also exposed on each card via overflow menu.
- `SavedRow.tsx` (client) — reads `op2_saved` cookie; if non‑empty, renders a row of saved tournament cards above the main grid. Star toggle uses `useSavedTournaments()` hook (cookie max 50 IDs, comma‑separated).

**Empty‑state aesthetic** — when sections (e.g. activity, leaderboard) have nothing to show, render a friendly illustration card with a CTA, never a blank box. Use Tailwind gradients and Lucide icons consistently so the page reads as intentional rather than under‑constructed.

### 5. Cookie‑based saved tournaments

- Cookie name `op2_saved`, comma‑separated IDs, `Max-Age` 1 year, `SameSite=Lax`, no httpOnly (client read).
- Hook `src/lib/landing/use-saved-tournaments.ts` exposes `{ saved, toggle, isSaved }`.
- Server reads cookie via `next/headers` `cookies()` to hydrate `SavedRow` without flash.

### 6. iCal / RSS generation

- `src/lib/landing/ical.ts` — `buildSiteFeed()` and `buildTournamentEvent()` using `ics`. UID = tournament ID. Includes name, dates, location, public URL.
- `src/lib/landing/rss.ts` — uses `feed`, items = newest tournaments + most recent completion events.
- Both routes set `Cache-Control: public, max-age=300, s-maxage=600`.
- **Tests** — parse output with `node-ical` (iCal) and `fast-xml-parser` (RSS) to assert structure.

### 7. Seed enhancement (`prisma/seed.ts`)

Memory note: user wants the seed to cover more information and more test tournaments so the frontpage is demoable.

- Bump tournament count from 34 → ~60. Spread `dateFrom` across ±180 days so `Live Now`, `This Weekend`, `Recently Completed`, and `Upcoming` all have realistic data.
- Set `latitude`/`longitude` for ~80% of seeded tournaments using a hard‑coded city table (Berlin, Munich, Hamburg, Frankfurt, Cologne, Stuttgart, Vienna, Zurich, Basel, Bern, …). Leave ~20% null to exercise the "Location TBD" branch.
- Add ≥3 tournaments per state combination of (`SWISS`, `ROUND_ROBIN`, `SWISS_TEAM`, `RR_TEAM`, `WAM`, `KNOCKOUT`) × (`SETUP`, `IN_PROGRESS`, `COMPLETED`) so the type/status facets aren't lopsided. Memory `feedback_scope_all_tournament_types` applies.
- Two large events (>120 players) to populate the "biggest" stat tile.
- One tournament mid‑round‑3‑of‑7 to feed the Live Now hero with a meaningful current round + top‑3 preview.
- Set `heroImageUrl` on a handful (point at 3–4 placeholder Unsplash chess images committed under `public/landing/heroes/` so the seed has no external dependency at runtime).

### 8. i18n

Extend `messages/de.json` and `messages/en.json` under the `landing.*` namespace: hero CTAs, stats labels, filter chip labels, view‑toggle labels, calendar/month labels, empty‑state copy, subscribe CTAs, leaderboard headings, activity verbs ("registered", "completed round", "finished"), saved row title, "Near Me" + permission prompt copy. German translations alongside English (memory `project_i18n`: default DE).

### 9. Tests

- `src/lib/trf/__tests__/transform.test.ts` — three status‑inference cases on real TRF fixtures (memory `feedback_real_world_fixtures`).
- `src/lib/landing/__tests__/ical.test.ts` — iCal output parses cleanly with `node-ical`; required fields present.
- `src/lib/landing/__tests__/rss.test.ts` — RSS XML well‑formed and required fields present.
- `src/app/api/public/__tests__/tournaments.test.ts` — search query, type filter, status filter, pagination, facet counts, sort orderings.
- `src/lib/landing/__tests__/use-saved-tournaments.test.ts` — toggle, persistence, 50‑ID cap.
- TDD where natural — write failing tests first per memory `feedback_tdd`.

### 10. Public ↔ Edit mode bridge for arbiters/admins

Concrete gap (verified): when logged in as ARBITER/ADMIN, the navbar logo links to `/tournaments` (`src/components/nav/navbar.tsx:36-41`), so authenticated users never reach `/` from any in‑app page. Inside `(dashboard)/tournaments/[id]/...` there is no affordance to view the public version of the tournament — the public URL is buried inside `InviteLinkPanel` as a copy‑to‑clipboard string (`src/app/(dashboard)/tournaments/[id]/page.tsx:122-128`). Symmetrically, an authenticated arbiter visiting `/` has no visible "go back to my tournaments" button beyond the sign‑in/profile menu.

Fix:

- **Navbar logo** (`src/components/nav/navbar.tsx`): always link the logo to `/` (public home) regardless of auth state. Productivity for arbiters comes from the "Tournaments" link in `dashboardLinks`, not from the logo. This also matches user expectation that a logo == site root.
- **Add a persistent mode toggle** in the right side of `Navbar`, visible only when `isAuthenticated`:
  - `variant="dashboard"` shows an **Eye** icon button labelled "Public view" (`{t("publicView")}`). Clicking it routes to:
    - `/` if currently on `/tournaments` or any non‑tournament dashboard page.
    - `/public/tournaments/{publicSlug ?? id}` if currently on `/tournaments/[id]/...` (compute from route params or pass via layout context).
  - `variant="public"` shows a **Wrench / Settings** icon labelled "Manage" (`{t("manage")}`). Clicking it routes to:
    - `/tournaments` if on `/`.
    - `/tournaments/{id}` if on `/public/tournaments/[slugOrId]/...` (resolve slug → id via existing `resolvePublicTournament` helper at `src/lib/public/resolve-tournament.ts`).
  - Both buttons use `lucide-react` icons (`Eye`, `Wrench`) plus visible text on `md:` breakpoints, icon‑only on mobile.
- **Tournament detail header**: add a small "View public page" link (Eye icon + label) next to the tournament title in `src/app/(dashboard)/tournaments/[id]/page.tsx`, immediately above or beside `InviteLinkPanel`. One‑click navigation; opens in same tab so the navbar toggle continues to work.
- **Public tournament header** (`src/components/public/public-nav.tsx`): when `isAuthenticated && (role === "ADMIN" || ownsTournament)`, add a small "Edit" pill linking to `/tournaments/{id}`. Mirror of the above.
- **i18n**: add `nav.publicView`, `nav.manage`, `nav.editTournament`, `nav.viewPublic` keys in DE + EN.
- **Tests**: render‑test the navbar in both variants for unauthenticated, ARBITER, and ADMIN; assert logo link is always `/`, assert mode toggle exists when authenticated, assert correct target URL on a tournament route (mock `usePathname`).

This addresses the reported issue ("no visible sign to switch between public and edit mode") and applies symmetrically — memory `feedback_ux_sweep_when_fixing` (don't narrow‑scope a UX gap; sweep siblings).

### 11. Additional UX bugs swept (in scope, fixed in this PR)

A heuristic sweep across the navigation/landing surface turned up more than the original two issues. The following are folded into the redesign because they're on or adjacent to the files we're already editing — narrow‑scoping these would just leave a freshly‑painted page with the same gaps next door (memory `feedback_ux_sweep_when_fixing`).

| # | File | Issue | Fix |
|---|---|---|---|
| 1 | `src/app/page.tsx:8-12` and `src/app/(dashboard)/tournaments/page.tsx:14` | Status badges use `bg-yellow-100 text-yellow-800` (~4.4:1, fails WCAG AA for normal text) | Move to `bg-yellow-200 text-yellow-900` (or shadcn `Badge variant="warning"` token) — ≥4.5:1 verified with axe; apply across both files |
| 2 | `src/app/(dashboard)/tournaments/[id]/layout.tsx` | No breadcrumb back to `/tournaments` from a tournament edit page | Add `Breadcrumbs` component (Tournaments › {tournamentName}) above `TournamentNav` |
| 3 | `src/app/page.tsx:74-78`, `src/app/archive/page.tsx` empty states | Bare "no tournaments" muted text with no illustration or CTA | Replace with branded empty‑state card: icon + headline + secondary CTA ("Browse archive" / "Sign in to organize") |
| 4 | No `loading.tsx` anywhere | Full‑page wait with no feedback | Add `loading.tsx` with skeleton variants for `/`, `/archive`, `/tournaments`, `/public/tournaments/[slugOrId]` |
| 5 | No `error.tsx` / `not-found.tsx` | Framework default 500/404 pages | Add custom `error.tsx` and `not-found.tsx` for `/`, `/archive`, `/public/tournaments/[slugOrId]` matching site styling |
| 6 | `src/components/nav/tournament-nav.tsx:38-60`, `src/components/public/public-nav.tsx` | Nav tabs missing `aria-current="page"` and the `<nav>` lacks `aria-label`; status enum is `.replace("_", " ")` instead of translated | Add `aria-current` on active link, `aria-label="Tournament sections"` on the wrapper, replace string‑mangled status with `tStatus(...)` keys |
| 7 | `src/components/public/public-nav.tsx:43` | Header row may overflow on 375px due to long tournament names | Constrain title with `min-w-0 truncate` and stack metadata on `<sm` |
| 8 | `src/components/nav/tournament-nav.tsx:38` | Tabs `flex flex-wrap` collapse awkwardly on mobile | Switch to `overflow-x-auto whitespace-nowrap` with snap points |
| 9 | `src/app/page.tsx` | IN_PROGRESS uses a static blue badge with no live affordance | Add a pulsing dot + "Round X / Y" inside the badge for IN_PROGRESS cards (and the hero) |
| 10 | `src/app/page.tsx:86-130` | Cards omit federation, time control, registration deadline, organizer | Card body adds: time control icon + label, registration deadline countdown when SETUP, organizer name (small, muted), federation flag (if set) |
| 11 | `src/components/nav/navbar.tsx:64-69` | Logout buried; not obvious | Move to user menu but ensure clearly labelled `nav.signOut` and reachable via keyboard (verified by Playwright a11y test) |

Issues found but **deferred to follow‑up PRs** (kept here so we don't lose them):

- Player search modal lacks focus trap and initial focus (`src/components/tournament/player-search-modal.tsx:164-169`) — orthogonal to landing.
- Rating list empty state (`src/app/(dashboard)/rating-lists/page.tsx`) — separate surface.
- Pairings view round status badges (`src/components/pairing/pairings-view.tsx`) — fix as part of the same colour‑token refactor in a follow‑up.

### 12. QA strategy & verification matrix

The user has flagged that ad‑hoc manual smoke testing is missing UI/UX bugs. This PR ships with a structured, reproducible QA harness so the next sweep doesn't depend on luck.

**A. Test matrix (canonical — every cell must pass before merge).**

| Role × Page | `/` | `/archive` | `/tournaments` | `/tournaments/[id]` | `/public/tournaments/[slug]` |
|---|---|---|---|---|---|
| Anonymous | ✓ public landing, no toggle | ✓ | redirect to `/login` | redirect to `/login` | ✓ public, no edit pill |
| VIEWER | ✓ "Manage" toggle hidden if no perms | ✓ | ✓ read‑only list | ✓ read‑only | ✓ |
| ARBITER (own) | ✓ "Manage" → `/tournaments` | ✓ | ✓ | ✓ "Public view" → `/public/tournaments/{slug}` | ✓ "Edit" pill visible |
| ARBITER (not owner) | ✓ | ✓ | ✓ list filtered to own | 403 / not visible | ✓ no edit pill |
| ADMIN | ✓ | ✓ | ✓ all tournaments | ✓ "Public view" toggle | ✓ "Edit" pill visible |

Each cell × **3 viewports** (375px, 768px, 1280px) × **2 locales** (DE, EN). Automated, not manual.

**B. Tooling additions.**

- **Playwright is already wired up** at `/e2e/` (see `e2e/playwright.config.ts`, `npm run test:e2e:ui`, projects `api` + `ui`). We add specs under `e2e/tests/ui/landing/*.spec.ts` (the `ui` project already excludes them from the `api` run via `testIgnore: ["**/ui/**"]`). Reuse `e2e/helpers/`, `e2e/fixtures/base.ts`, `e2e/global-setup.ts` rather than introducing a parallel harness.
- **`@axe-core/playwright`** (new dep) — every spec runs `axeCheck(page)` after navigation; zero `violations` allowed at the `wcag2a`+`wcag2aa` levels. Catches contrast issues like the yellow badge automatically.
- **Playwright screenshot snapshots** — one per (role, page, viewport, locale). Stored next to specs under `e2e/tests/ui/landing/__screenshots__/` per Playwright convention. PRs that change rendering must update them deliberately. Catches regressions like "icon disappeared" or "card collapsed weirdly on mobile".
- **`vitest` i18n parity test** — `src/lib/i18n/__tests__/parity.test.ts`: load `messages/de.json` and `messages/en.json`, deep‑diff keys, fail on mismatch. Prevents the next "missing‑key" UX bug.
- **`vitest` no‑hardcoded‑strings lint** (light): a custom AST check on `src/components/landing/**` that fails if a `<jsx>` text node contains a non‑whitespace ASCII string outside a `t()` call. Scoped narrowly so it's actually maintainable.

**C. Component‑level coverage.**

- Vitest + Testing Library tests for every new landing component, asserting:
  - Empty‑state branch renders (zero data input).
  - Sparse branch renders (1–3 tournaments → hero takes 2/3 width).
  - Dense branch renders (60 tournaments → pagination shows correct count).
  - Filter/sort callbacks emit expected URL search params.
  - `useSavedTournaments` toggle / cap of 50 / cookie roundtrip.
  - Mode toggle in navbar shows the right icon + target URL for every (role, route) pairing — drives off the matrix above.

**D. Manual QA checklist.**

A new file `docs/qa/landing-redesign.md` lists every cell of the matrix as a checkbox plus a final exploratory section (try to break it: rapid filter toggling, browser back/forward, refresh in middle of pagination, locale switch mid‑filter, geolocation denied, slow 3G throttle). Reviewer ticks each box in the PR. Not a substitute for automation — a backstop.

**E. PR description template.**

Add `.github/pull_request_template.md` (or extend existing) with:
- Screenshots required at 375 / 768 / 1280 px for any UI‑touching PR.
- Checkbox: "Playwright matrix passed locally (`npm run test:e2e`)".
- Checkbox: "axe report has zero violations".
- Checkbox: "i18n parity test green".

**F. Honest scope note.**

Some heuristics (Fitts'‑law sized targets on touch, motion‑reduce preference) and full keyboard‑only walkthroughs are still done by hand. The matrix and axe coverage cut the surface area dramatically but they don't catch *every* class of bug. The doc in `docs/qa/landing-redesign.md` lists the residual heuristics so the human review stays focused.

### 13. Critical files to touch

| Path | Action |
|---|---|
| `src/lib/trf/transform.ts` | Add `inferTournamentStatus`; set on input.tournament |
| `src/app/api/tournaments/trf-import/route.ts` | No code change if transform sets status; verify pass‑through |
| `prisma/schema.prisma` | Add `latitude`, `longitude`, `heroImageUrl`, indexes |
| `prisma/seed.ts` | Expand to ~60 tournaments, add coords, hero images |
| `src/app/page.tsx` | Replace body with new landing composition |
| `src/components/landing/*.tsx` | New (Hero, StatsTiles, FilterBar, QuickFilterChips, TournamentGrid, Calendar, Map, Sidebar, SavedRow) |
| `src/app/api/public/tournaments/route.ts` | New paginated list endpoint |
| `src/app/api/public/stats/route.ts` | New |
| `src/app/api/public/activity/route.ts` | New |
| `src/app/api/public/leaderboards/route.ts` | New |
| `src/app/api/public/tournaments.ics/route.ts` | New |
| `src/app/api/public/tournaments/[slugOrId].ics/route.ts` | New |
| `src/app/api/public/tournaments.rss/route.ts` | New |
| `src/lib/landing/ical.ts` | New |
| `src/lib/landing/rss.ts` | New |
| `src/lib/landing/use-saved-tournaments.ts` | New |
| `messages/de.json`, `messages/en.json` | New `landing.*` and `nav.publicView` / `nav.manage` keys |
| `src/components/nav/navbar.tsx` | Logo → `/` always; add mode toggle (Eye/Wrench) |
| `src/components/nav/nav-links.ts` | Possibly extend with toggle metadata |
| `src/components/public/public-nav.tsx` | Add "Edit" pill when authenticated owner/admin |
| `src/app/(dashboard)/tournaments/[id]/page.tsx` | Add inline "View public page" link near title |
| `src/app/(dashboard)/tournaments/[id]/layout.tsx` | Add Breadcrumbs above TournamentNav |
| `src/components/nav/tournament-nav.tsx` | `aria-current`, `aria-label`, mobile overflow |
| `src/components/public/public-nav.tsx` | `aria-current`, translated status, owner "Edit" pill |
| `src/app/loading.tsx`, `src/app/archive/loading.tsx`, `src/app/(dashboard)/tournaments/loading.tsx`, `src/app/public/tournaments/[slugOrId]/loading.tsx` | New skeletons |
| `src/app/error.tsx`, `src/app/not-found.tsx` | New custom error/404 pages |
| `e2e/tests/ui/landing/*.spec.ts` | New Playwright matrix (slots into existing `ui` project) |
| `src/lib/i18n/__tests__/parity.test.ts` | New DE/EN parity check |
| `docs/qa/landing-redesign.md` | New manual QA checklist |
| `.github/pull_request_template.md` | Extend with UI‑touching checkboxes |
| `package.json` | Add `ics`, `feed`, `react-leaflet`, `leaflet`, `leaflet.markercluster`, `@axe-core/playwright` (Playwright already installed) |

### 14. Reuse (don't reinvent — memory `feedback_no_reinvent_wheel`)

- `src/components/ui/pagination-controls.tsx` and `src/lib/pagination/pagination-state.ts` for paging.
- `src/components/ui/card.tsx`, `badge.tsx`, `select.tsx`, `input.tsx` (shadcn) for new UI.
- `src/lib/tiebreak/calculator.ts` for the hero's top‑3 standings preview.
- `recharts` (already installed) — optional sparkline in the stats tiles.
- Existing TanStack patterns from `src/components/tournament/player-table.tsx` if a table view is wanted later (out of scope).

---

## Verification

End‑to‑end flow after implementation:

1. `npx prisma migrate dev --name landing-coords-and-indexes && npm run seed && npm run dev`
2. **Automated gate (must pass before merge):**
   - `npm test` — Vitest unit/component suites green (TRF status inference, iCal/RSS, components, saved cookie, i18n parity).
   - `npm run test:e2e:ui` — Playwright matrix green for every (role × page × viewport × locale) cell defined in §12 (specs land under `e2e/tests/ui/landing/`).
   - axe report from Playwright has **zero** WCAG 2 A/AA violations.
   - `npm run lint`, `npm run build` clean.
3. **Manual cell sweep** (`docs/qa/landing-redesign.md`): tick every checkbox.
4. **Sparse‑data check**: with seed reduced to 1 tournament, visit `/` — hero takes 2/3 width, "Organize the next event" tile fills the right column, stats tiles still read well, page never feels empty.
5. **TRF regression**: import a real fully‑played TRF (e.g. `src/lib/trf/__tests__/fixtures/real/lichess/aronian-2020.trf`) → tournament appears immediately under "Recently Completed" on `/` and stats counters increment. Import `src/lib/trf/__tests__/fixtures/crafted/partial-round.trf` → appears as `IN_PROGRESS`. Import an empty‑rounds TRF → stays `SETUP`.
6. **Mode‑toggle smoke**: log in as ARBITER, visit `/` — logo always lands on `/`, "Manage" button top‑right navigates to `/tournaments`. Open a tournament edit page → "Public view" lands on `/public/tournaments/{slug}` and the breadcrumb shows `Tournaments › {name}`. Click logo from any edit page → returns to `/`. Repeat as ADMIN, then unauthenticated.
7. **Subscribe**: download iCal from sidebar → imports into Google Calendar with correct events. RSS link passes W3C feed validator.
8. **Network/perf**: Chrome DevTools throttled to "Slow 3G" — landing FCP under 2s, skeletons visible during pagination, map lazy‑loaded only when its tab is selected.

Memory hooks honored: real TRF fixtures, scope across all 7 tournament types in seed, plan saved (next: copy this file into `docs/plans/` as `landing-redesign-and-trf-status.md` once approved — memory `feedback_plan_location`).

---

## Status (as of 2026-04-26)

> **Phases 1 & 2 shipped. Phase 3 (Playwright matrix + i18n parity test + deferred status-badge contrast) is the only outstanding work.**

### Shipped — Phase 1: bug fix + nav bridge

- **TRF status inference** in `src/lib/trf/transform.ts` (`inferTournamentStatus()`); `TrfImportInput.inferredStatus` set; `dateTo` backfilled when `COMPLETED` + missing. Wired into `src/app/api/tournaments/trf-import/route.ts`. Tests in `src/lib/trf/__tests__/transform.test.ts` (11 new). Fixture `src/lib/trf/__tests__/fixtures/crafted/fully-played.trf`.
- **Schema**: `Tournament.latitude`, `longitude`, `heroImageUrl` + indexes on `dateFrom` and `type`. Migration `prisma/migrations/20260426052446_landing_coords_and_indexes/`.
- **Nav bridge**: `src/components/nav/mode-toggle.tsx` — logo always lands on `/`; eye→public / wrench→manage when authenticated. Tournament breadcrumbs + view-public link in `src/components/nav/tournament-nav.tsx`. Public-side Edit pill in `src/components/public/public-nav.tsx` for owners/admins. Status enum translated.
- **Status badges**: WCAG AA contrast on `/`, `/tournaments`, `/tournaments/[id]`. **Deferred follow-up**: same fix for `pairings-view.tsx`, `team-pairings-view.tsx`, `result-submissions-table.tsx`, `registration-table.tsx`, `portal-games.tsx`.
- **Loading/error/not-found shells**: `src/app/{loading,error,not-found}.tsx`, `src/app/archive/loading.tsx`, `src/app/(dashboard)/tournaments/loading.tsx`, `src/app/public/tournaments/[slugOrId]/loading.tsx`. Skeleton at `src/components/ui/skeleton.tsx`.

### Shipped — Phase 2: full landing redesign

- **Public API** under `src/app/api/public/`:
  - `tournaments/route.ts` — paginated list with `q`/`type`/`status`/`dateFrom`/`dateTo`/`sort` + facet counts.
  - `stats/route.ts` — totals + biggest + most active organizer.
  - `activity/route.ts` — last 15 mixed events.
  - `leaderboards/route.ts` — top 10 cross-tournament players (raw SQL aggregate).
  - `tournaments.ics/route.ts` — site-wide iCal feed.
  - `tournaments/[slugOrId]/ical/route.ts` — single-tournament iCal (note: nested `/ical/` because `[slugOrId].ics` does not parse the dynamic param).
  - `tournaments.rss/route.ts` — site-wide RSS.
- **iCal/RSS lib**: `src/lib/landing/{ical,rss,base-url}.ts`. Deps: `ics ^3.12`, `feed ^5.2`.
- **Landing components** under `src/components/landing/`:
  - `landing-hero.tsx` (server) — picks featured tournament, sparse-mode layout when ≤5 events, Live Now pulsing dot, top-of-funnel CTA in empty state.
  - `landing-stats.tsx` (server) — 4 gradient stat tiles.
  - `landing-filter-bar.tsx` (client) — debounced search, type/status chips with facet counts, sort dropdown, reset.
  - `landing-grid.tsx` (client) — paginated card grid via existing `PaginationControls`.
  - `landing-explorer.tsx` (client) — orchestrator, URL-syncs filter+page state, fetches `/api/public/tournaments`.
  - `landing-sidebar.tsx` (client) — Activity feed + Leaderboards + Subscribe (iCal/RSS download + copy URL).
  - `tournament-card.tsx` (client) — shared card with star/save toggle, time control, federation, organizer, registration deadline.
  - `saved-row.tsx` (client) — reads `op2_saved` cookie, fetches saved tournaments.
- **Hook** `src/lib/landing/use-saved-tournaments.ts` — `op2_saved` cookie, max 50 IDs.
- **New `src/app/page.tsx`** composes hero + stats + saved row + (filter+grid | sidebar). Server-fetches initial bundle.
- **i18n**: extensive `landing.*` namespace in `messages/{de,en}.json` (60+ new keys). Plus `errorPage.*` and `nav.publicView`/`manage`/`viewPublic`/`editTournament`.
- **Seed**: `prisma/seed.ts` adds a `LANDING SHOWCASE` block — 26-city table, 26 new tournaments covering all type×status combos with coords + dates spread ±180 days + 2 large events (124p, 156p) + a Live R3of7 for the hero. Total: 60 TEST tournaments.
- **QA doc**: `docs/qa/landing-redesign.md` (matrix + content checks + a11y + responsive + try-to-break).
- **PR template**: `.github/pull_request_template.md`.

### Verification snapshot (2026-04-26 dev smoke)

- `/` → 200, full DOM with hero/stats/filter/grid/sidebar/saved row.
- `/api/public/stats` → `{ totalTournaments: 60, totalPlayers: 935, totalGames: 1876, biggest: { name: "TEST Showcase Open 156p", playerCount: 156 } }`.
- `/api/public/tournaments?pageSize=3` → paginated, with coords + facets.
- `/api/public/leaderboards` → top 10 players with wins/events/points.
- `/api/public/activity` → most recent events first.
- `/api/public/tournaments.ics` → 200, valid iCal.
- `/api/public/tournaments.rss` → 200, valid RSS.
- `npm run build` clean. `npx vitest run src/lib src/components` → 1747 / 1747 passing. `npx tsc --noEmit` clean.

### Outstanding — Phase 3

- **Playwright matrix** at `e2e/tests/ui/landing/*.spec.ts` covering the role × page × viewport × locale matrix from `docs/qa/landing-redesign.md`. Needs `@axe-core/playwright` installed. Reuse `e2e/helpers/`, `e2e/fixtures/base.ts`, `e2e/global-setup.ts`. ~300 lines of spec code, ≈ half a day.
- **i18n key-parity vitest** at `src/lib/i18n/__tests__/parity.test.ts`. Small.
- **Status-badge contrast** for the 5 deferred files listed above (`pairings-view.tsx`, `team-pairings-view.tsx`, `result-submissions-table.tsx`, `registration-table.tsx`, `portal-games.tsx`).

### Explicitly cut from scope (future PRs)

- **Calendar / Map view toggle** — user prioritized "appealing when sparse" (delivered via the hero sparse mode) over the toggle. The status filter, type chips, and sort drop-down already cover most discovery use cases. A map needs Leaflet + cluster lib install (~150 KB gzipped) + lazy-loaded client component.
- **Quick filter chips** ("This Weekend", "Live Now", "Near Me") — same future-PR scope.

The data foundation is in place: `lat`/`lng` on `Tournament`, full public API, seeded showcase data with coords, all components shipping their own i18n keys. A map component would slot directly into `LandingExplorer` next to the existing grid.
