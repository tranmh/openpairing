# Public arbiter profile pages

## Context

Today, an arbiter who runs many tournaments in OpenPairing2 has no single shareable URL that lists their work. They can hand out individual tournament slugs, but there's no "see everything I've ever organised" page — neither for native tournaments nor for TRF imports they've uploaded. The recent landing-page redesign (`bbcacd1`) showed what's visually possible; this plan extends the same building blocks to per-arbiter profile pages.

Key complications, surfaced during brainstorming:

- The schema has **no dedicated arbiter relation**. Identity comes from three different sources: `Tournament.createdById` (uploader), `Tournament.chiefArbiter` (free text from TRF or form), and `User.role = ARBITER`.
- TRF imports create real `Tournament` rows with `createdById` set to the uploader, but the *real* chief arbiter often has no account in the system. A federation member who imports 50 TRFs for 30 different arbiters needs neither to claim all 30 events as their own work, nor to leave those 30 arbiters profile-less.
- The existing landing page already exposes TRF-imported events and aggregates organisers; arbiter profiles are the missing piece in that "entities" story.

The plan adopts a **hybrid identity model**: a User can opt into a canonical public profile, optionally claim one or more chiefArbiter alias strings, and unclaimed alias strings render lightweight stub pages with a claim CTA.

## Decisions locked in conversation

| # | Decision | Choice |
|---|----------|--------|
| 1 | Identity scope | Hybrid — canonical User profile + claimable chiefArbiter aliases |
| 2 | Canonical URL | Slug-with-id fallback, mirroring `[slugOrId]` tournament pattern |
| 3 | Privacy default | Opt-in via user-settings toggle (GDPR-friendly) |
| 4 | Alias claim flow | Self-service, first-come-wins, no verification |
| 5 | Unclaimed stubs | Yes — slugified-normalized-name URL, claim CTA banner |
| 6 | Customisation | Light theming: avatar URL + banner URL + accent colour |
| 7 | Club/organiser pages | Deferred — show as a small data-only line on the arbiter profile |
| 8 | Avatar/banner storage | URL-paste field (no upload infra exists in repo) |

Sections selected for the page (all from multi-select):

- **Identity** — header (avatar/name/title/federation/arbiter-since), bio + social, stats tiles, claimed-aliases panel
- **Discovery** — filterable tournament grid, calendar/timeline, map, top-players/hosting highlights
- **Sharing** — iCal feed, RSS feed, QR code, OG/Twitter card metadata, activity feed

## Data model

### Extend `User` (`prisma/schema.prisma:184`)

```
publicSlug          String?  @unique          // kebab-case, validated like Tournament.publicSlug
profileEnabled      Boolean  @default(false)  // opt-in master switch
arbiterTitle        String?                   // free text, e.g. "International Arbiter"
arbiterFederation   String?                   // ISO code or free text
bio                 String?                   // ~1000 char cap, sanitised plain text
avatarUrl           String?                   // https URL only
bannerUrl           String?                   // https URL only
accentColor         String?                   // restricted palette of ~6 hex values
socialLinks         Json?                     // { website, linkedin, lichess, chesscom }
arbiterAliases      ArbiterAlias[]
```

### New model `ArbiterAlias`

```
model ArbiterAlias {
  id              String    @id @default(cuid())
  normalizedName  String    @unique           // 'mueller-martin' (slugified, prefix-stripped)
  rawNames        String[]                    // ['Müller, Martin', 'IA Müller, M.']
  userId          String?                     // null = unclaimed stub
  user            User?     @relation(fields: [userId], references: [id], onDelete: SetNull)
  claimedAt       DateTime?
  createdAt       DateTime  @default(now())
  updatedAt       DateTime  @updatedAt
  @@index([userId])
}
```

### Migration

`npx prisma migrate dev --name add_arbiter_profiles_and_aliases` — follows the existing `{timestamp}_{snake_case}` convention seen in the latest three migrations.

## URL routing & resolver

New file `src/lib/public/resolve-arbiter.ts` — mirrors `src/lib/public/resolve-tournament.ts` (lines 1–16). Resolution order for `[slugOrId]`:

1. `User.publicSlug = X` AND `profileEnabled = true` → canonical profile
2. `User.id = X` AND `profileEnabled = true` → canonical profile (legacy/no-slug case)
3. `ArbiterAlias.normalizedName = X` AND `userId IS NULL` → stub profile
4. else → 404 / `notFound()`

Routes:

- `src/app/public/arbiters/[slugOrId]/page.tsx` — server component
- `src/app/public/arbiters/[slugOrId]/layout.tsx` — header strip, footer
- `src/app/public/arbiters/[slugOrId]/loading.tsx`, `not-found.tsx`
- `src/app/public/arbiters/[slugOrId]/opengraph-image.tsx` — auto-generated SVG/OG image
- `src/app/api/public/arbiters/[slugOrId]/tournaments/route.ts`
- `src/app/api/public/arbiters/[slugOrId]/tournaments.ics/route.ts`
- `src/app/api/public/arbiters/[slugOrId]/tournaments.rss/route.ts`
- `src/app/api/public/arbiters/[slugOrId]/stats/route.ts`
- `src/app/api/public/arbiters/[slugOrId]/activity/route.ts`

`generateMetadata` returns `Metadata` with localised title/description and the OG image — matches the "no custom OG yet" state observed in `src/app/layout.tsx:19`.

Stubs render with `<meta name="robots" content="noindex,follow">` to avoid SEO pollution; claimed profiles get the default `index,follow`.

## Tournament-set semantics

For a **canonical** profile, the displayed tournament set is:

```
Tournament.createdById = user.id
  UNION
ArbiterAlias.userId = user.id
  AND normalizeArbiterName(Tournament.chiefArbiter) = ArbiterAlias.normalizedName
```

de-duplicated by `Tournament.id`. This is the union — same tournament counted once even if both conditions hold.

For a **stub** profile, the set is just the alias match (no createdById in scope, since no User is associated).

A new helper `src/lib/arbiter/aggregate.ts` exposes `getArbiterTournamentIds(userId | aliasId)` and is reused by every API route + the page server component.

## Page structure

`src/app/public/arbiters/[slugOrId]/page.tsx` renders sections top-to-bottom:

1. **Header** — banner (if set, fades to accent colour), avatar + name + title + federation chip + "arbiter since {year}", inline icons for QR / iCal / RSS / share
2. **Bio + social row** — bio paragraph, validated-link icons (website/email/LinkedIn/Lichess/Chess.com)
3. **Stats tiles** — tournaments hosted, total players, total games, federations covered, years active. Reuses the `LandingStats` animated-counter style from `src/components/landing/landing-stats.tsx`
4. **Tournament grid** — `LandingFilterBar` (search + type/status chips + sort) + `TournamentCard` grid (`src/components/landing/tournament-card.tsx:23`). Default: most recent first. Group toggle: live / upcoming / recent / archive. **Paginated** (per memory: pagination mandatory when list can exceed page size). URL-synced via `router.replace`.
5. **Calendar/timeline** — vertical year timeline grouping events by year. New component `ArbiterTimeline`. If the landing-page calendar widget ships first, share that component instead.
6. **Map** — Leaflet/MapLibre pins for tournaments with `latitude`/`longitude`. Reuses landing's planned map widget.
7. **Top players / hosting highlights** — biggest tournament hosted, longest event, highest-rated player ever paired by this arbiter. Computed by new `src/lib/arbiter/highlights.ts`.
8. **Activity feed** — last ~20 events (rounds completed, registrations opened) filtered to this arbiter's tournaments. Reuses the `LandingSidebar` activity component (`src/components/landing/landing-sidebar.tsx`).
9. **Claimed-aliases panel** — small line: "Also known as: Müller, M. · IA Müller, Martin"
10. **Clubs/organisations aggregate** — small text "Organised at: ChessClub Berlin (3), SK Hamburg (1)" derived from `Tournament.organizer`. No `/public/clubs/` page yet.
11. **Stub-state banner** (only for unclaimed alias profiles) — "Are you this arbiter? Sign in and claim this profile." with a CTA linking to `/account/profile?claim=<alias>`

Stub pages **omit** sections 2 (no bio/social), 5–7 (less data), 9 (no aliases panel) and present a leaner layout focused on the tournament grid + claim CTA.

## Settings UI (NEW area)

`src/app/(dashboard)/account/page.tsx` — there is **no existing user account/settings page** in the dashboard. This adds the first one.

`src/app/(dashboard)/account/profile/page.tsx` — public-profile editor:

- **Visibility** — toggle: "Show my public arbiter profile"
- **Slug** — input with debounced availability check + auto-suggested slug from name on first enable
- **Identity** — title, federation, bio (textarea, char counter)
- **Branding** — avatar URL, banner URL, accent colour picker (6-tile palette)
- **Social links** — 4 URL fields with `https://` validation
- **Aliases manager** —
  - List of currently claimed aliases (with raw forms underneath)
  - Add-by-typing input (suggests existing unclaimed aliases as you type)
  - Suggestion section: "Aliases you might own" — server returns unclaimed aliases where Levenshtein distance to `user.name` < threshold
  - First-come-wins semantics: claim is rejected if alias already has `userId`; UI shows a clear error
- **Preview** link → `/public/arbiters/[slug]` opens in new tab

Reuses existing form patterns (Zod + React Hook Form + `sonner` toasts per `CLAUDE.md`).

## API surface

All under `/api/public/arbiters/[slugOrId]/` (unauthenticated, mirror of `src/app/api/public/tournaments/route.ts:34–157`):

| Endpoint | Behaviour |
|---|---|
| `GET tournaments` | Same filter/facet shape as existing public tournaments route, plus arbiter scope clause |
| `GET stats` | Reuses `buildStatistics` from `src/lib/reports/statistics.ts:69` over the arbiter's player union |
| `GET activity` | Last 20 round-completed / registration-opened events |
| `GET tournaments.ics` | Reuses `buildCalendar` from `src/lib/landing/ical.ts:55` |
| `GET tournaments.rss` | Reuses `buildRssFeed` from `src/lib/landing/rss.ts:17` |

Authenticated `/api/me/*`:

| Endpoint | Behaviour |
|---|---|
| `PATCH /api/me/profile` | Update profile fields (Zod-validated) |
| `POST /api/me/aliases` | Claim an alias; idempotent; rejects if already claimed by someone else |
| `DELETE /api/me/aliases/[id]` | Unclaim |
| `GET /api/me/aliases/suggest` | Fuzzy candidates from unclaimed aliases |

## Reused helpers (do not reinvent)

| Helper | Path | Reuse for |
|---|---|---|
| `slugify`, `generateSlug` | `src/lib/slug.ts` | publicSlug + alias slugs |
| `resolvePublicTournament` (pattern) | `src/lib/public/resolve-tournament.ts` | mirror as `resolveArbiter` |
| `buildStatistics`, `computeRatingStats` | `src/lib/reports/statistics.ts` | aggregate stats tiles |
| `buildCalendar` | `src/lib/landing/ical.ts` | per-arbiter iCal |
| `buildRssFeed` | `src/lib/landing/rss.ts` | per-arbiter RSS |
| `generateQRCodeSVG`, `generateQRCodeDataURL` | `src/lib/qr.ts` | profile QR widget |
| `TournamentCard` | `src/components/landing/tournament-card.tsx` | grid items |
| `LandingFilterBar` | `src/components/landing/landing-filter-bar.tsx` | filter UI |
| `LandingStats` (style) | `src/components/landing/landing-stats.tsx` | stats tiles |
| `LandingSidebar` (activity) | `src/components/landing/landing-sidebar.tsx` | activity feed |
| Public tournaments query (pattern) | `src/app/api/public/tournaments/route.ts` | mirror filter+facet |

## New helpers (NEW)

- `src/lib/arbiter/normalize.ts` — `normalizeArbiterName(raw)`:
  - Strip title prefixes: `IA `, `FA `, `NA `, `FI `, `FT `, `IM `, `GM `, `WGM `, `WIM `, `Dr. `
  - NFD-normalise to remove diacritics
  - Apply `slugify()` from `src/lib/slug.ts`
  - Return e.g. `"mueller-martin"`
- `src/lib/arbiter/aggregate.ts` — `getArbiterTournamentIds(scope)` returns the deduped tournament-id set
- `src/lib/arbiter/highlights.ts` — biggest/longest/highest-rated computations

## Alias backfill & ongoing maintenance

One-time script: `scripts/backfill-arbiter-aliases.ts`:

- For every `Tournament` with non-empty `chiefArbiter`, compute the normalised name, upsert an `ArbiterAlias` row, append the raw form to `rawNames` (set semantics)
- Idempotent: rerunnable

Pipeline integrations (so future events keep aliases fresh):

- `src/app/api/tournaments/trf-import/route.ts` (currently lines 16–163) — after creating the Tournament, upsert the alias
- `src/app/api/tournaments/route.ts` POST — same hook
- Tournament `PATCH` — if `chiefArbiter` changes, upsert the new alias (don't delete the old; multiple events keep their alias)

## Tournament-type coverage

Per the project's "scope to all 7 types" rule, the profile must work uniformly for `SWISS`, `ROUND_ROBIN`, `SWISS_TEAM`, `RR_TEAM`. Specifics:

- Stats tiles bucket players by individual vs team where it matters (e.g. "players" includes board players for team events)
- Tournament grid filter chips list all four types
- Highlights aggregator handles team formats (biggest event by team count for team types, by player count otherwise)

## i18n

New namespace `arbiterProfile` in `messages/en.json` and `messages/de.json` (DE strings hand-translated, not auto). Key groups:

- `header` — title, federation, since, share, subscribe
- `stats` — tournamentsHosted, totalPlayers, totalGames, federationsCovered, yearsActive
- `discovery` — filter labels, group labels (live/upcoming/recent/archive)
- `sharing` — qrCode, iCal, rss
- `settings` — visibility, slug, slugTaken, avatarUrl, bannerUrl, accentColor, bio, socialLinks, aliasesManager, claimAlias, aliasAlreadyClaimed, suggestions
- `stub` — title, claimCta, claimDescription, noindexNote
- empty states for each section

Verify with `messages/en.json` and `messages/de.json` having identical key trees.

## Phasing

**Phase 1 (foundational MVP, ship-able alone):**

- Schema migration (User fields + `ArbiterAlias`)
- `normalizeArbiterName` + tests
- Backfill script + pipeline hooks (TRF import, tournament create/update)
- Resolver + canonical (claimed) profile page
- Header, bio + social, stats tiles, tournament grid w/ filters, claimed-aliases panel
- `/account` + `/account/profile` settings UI (toggle, slug, profile fields, aliases manager)
- OG metadata + auto-generated OG image
- iCal + RSS feeds
- QR code widget on header
- All `/api/me` + `/api/public/arbiters` routes

**Phase 2 (separate PRs as components mature):**

- Stub pages for unclaimed aliases (route + page + claim CTA + suggestion endpoint)
- Activity feed
- Calendar/timeline (depends on landing's calendar component)
- Map widget (depends on landing's map component)
- Top players / hosting highlights
- Clubs/organisations aggregate line
- `/public/clubs/[normalized-organizer]` (entirely separate plan)

## Testing strategy (TDD)

Per the project's TDD norm and "extensive tests" preference. **Write failing tests first for every step.**

**Unit tests (`vitest`)**

- `src/lib/arbiter/__tests__/normalize.test.ts` — empty, prefix-only, comma-styled names, "IA Smith, John", "Dr. F. Bauer", multi-name strings, Cyrillic/CJK/diacritics, leading/trailing whitespace, multiple internal spaces
- `src/lib/arbiter/__tests__/aggregate.test.ts` — `createdById` only, alias-only, both, dedup, profile disabled
- `src/lib/arbiter/__tests__/highlights.test.ts` — biggest/longest/highest-rated; team and individual coverage
- `src/lib/public/__tests__/resolve-arbiter.test.ts` — resolution priority, profile-disabled fallthrough, unclaimed alias hit, 404
- API route handlers — same pattern as existing route tests

**Integration tests (real Postgres, per repo convention)**

- Backfill script idempotency (run twice → same row count)
- Alias upsert hook on TRF import (using a real fixture per memory: real-world fixtures, no hand-crafted samples)
- `/api/me/aliases` claim conflicts (already-claimed string returns 409)
- Profile-disabled returns 404 from public APIs even if the user/alias exists

**E2E (Playwright, layout `e2e/tests/{api,ui}/`)**

- `e2e/tests/api/arbiter-public.spec.ts` — public APIs accept slug + id, 404 when `profileEnabled = false`, iCal/RSS valid feed
- `e2e/tests/ui/arbiter-profile.spec.ts` — visit profile, assert all Phase-1 sections, filter the grid, change locale, share button opens QR
- `e2e/tests/ui/arbiter-settings.spec.ts` — enable profile, set slug (collision check), claim alias, save, navigate to public view
- `e2e/tests/ui/arbiter-stub.spec.ts` (Phase 2) — visit unclaimed stub, see banner + CTA
- Run via `npm run test:e2e:api` / `npm run test:e2e:ui`

## UX/QA matrix (per memory: must be explicit)

Required artifacts before shipping:

| Axis | Values |
|---|---|
| Roles | anonymous, VIEWER, ARBITER, ADMIN |
| Pages | `/public/arbiters/[claimed-slug]`, `/public/arbiters/[id]`, `/public/arbiters/[unclaimed-stub]`, `/account/profile` |
| Viewports | 360 (mobile), 768 (tablet), 1280 (desktop) |
| Locales | de, en |

QA gates:

- Playwright snapshots for each non-trivial combination
- `axe-core` accessibility scan via Playwright (no critical violations)
- Sceptical heuristic sweep — empty states (zero tournaments, no bio, no banner), broken-image fallback (404 avatar URL), very long names, unicode names, network-failure skeleton vs error
- i18n: every visible string keyed; no missing-translation fallback artifacts visible
- Lighthouse on the profile page: a11y > 95, perf > 90

## Privacy guarantees

- Profile page returns 404 if `profileEnabled = false`
- Stub profiles render only data already public via the existing landing page (no bio/avatar/email exposure)
- `<meta name="robots" content="noindex,follow">` on stubs by default
- Email is never auto-published; if added later it goes through a separate `publicEmail` opt-in
- Only `https://` URLs accepted in social-link fields and avatar/banner URLs

## Open questions / explicit non-goals

- **Email exposure** — `publicEmail` field deliberately not included; revisit if requested
- **Image upload infrastructure** — explicitly URL-paste in v1; no `@vercel/blob`/Cloudinary integration yet (none in `package.json`)
- **Club/organisation pages** — deferred entirely; only a small text aggregate appears on the arbiter page
- **Multi-claim collisions on the same alias** — first-come wins; second claimant sees an error in settings and contacts admin (no in-app appeal flow yet)
- **FIDE arbiter ID matching** — out of scope; identity is name-based only
- **Heavy customisation** (pinned tournament, custom blocks) — explicitly out of v1; revisit only if users ask

## Critical files to be modified or created

**Created:**

- `prisma/migrations/{ts}_add_arbiter_profiles_and_aliases/`
- `src/lib/arbiter/normalize.ts` + `__tests__/`
- `src/lib/arbiter/aggregate.ts` + `__tests__/`
- `src/lib/arbiter/highlights.ts` + `__tests__/`
- `src/lib/public/resolve-arbiter.ts` + `__tests__/`
- `src/app/public/arbiters/[slugOrId]/{page,layout,loading,not-found,opengraph-image}.tsx`
- `src/app/api/public/arbiters/[slugOrId]/{tournaments,stats,activity,tournaments.ics,tournaments.rss}/route.ts`
- `src/app/api/me/profile/route.ts`, `src/app/api/me/aliases/{route,[id]/route,suggest/route}.ts`
- `src/app/(dashboard)/account/page.tsx`, `src/app/(dashboard)/account/profile/page.tsx`
- `src/components/arbiter/{header,stats,grid,timeline,map,highlights,activity,aliases-panel,clubs-line,stub-banner,qr-widget}.tsx`
- `src/components/account/profile-form.tsx`, `aliases-manager.tsx`
- `scripts/backfill-arbiter-aliases.ts`
- `e2e/tests/api/arbiter-public.spec.ts`, `e2e/tests/ui/arbiter-{profile,settings,stub}.spec.ts`

**Modified:**

- `prisma/schema.prisma` — `User` extension + `ArbiterAlias` model
- `src/lib/slug.ts` — possibly add `slugifyArbiterName` wrapper that strips title prefixes
- `src/app/api/tournaments/trf-import/route.ts` (lines 16–163) — alias upsert hook after Tournament create
- `src/app/api/tournaments/route.ts` POST + `[id]/route.ts` PATCH — alias upsert hooks
- `src/lib/validations/` — new schemas for profile + alias requests
- `messages/en.json`, `messages/de.json` — `arbiterProfile` namespace
- `src/components/landing/tournament-card.tsx` — optionally make organiser line link to the arbiter profile when the user is claimed (Phase 2)

## Verification (end-to-end smoke)

1. `docker compose up -d` and `npm run dev`
2. `npx prisma migrate dev` — applies the new migration
3. `npx tsx scripts/backfill-arbiter-aliases.ts` — alias rows populated for every existing tournament with a chiefArbiter
4. Sign in as ARBITER, visit `/account/profile`, enable profile, set slug `jane-doe`, fill bio + avatar URL + accent colour, save
5. Open `/public/arbiters/jane-doe` (anon window) — header / stats / grid render; OG meta visible in `view-source:`
6. `curl http://localhost:3000/api/public/arbiters/jane-doe/tournaments.ics` returns valid VCALENDAR
7. Import a TRF as Jane → confirm tournament shows under her profile (createdBy match)
8. Manually edit a different tournament's `chiefArbiter` to "Müller, Jane" → not on Jane's profile (different alias)
9. In settings, claim "Müller, Jane" alias → reload profile, that tournament now appears
10. (Phase 2) Visit `/public/arbiters/some-unclaimed-name` → see stub + claim CTA banner
11. Run `npm run lint && npm run test && npm run test:e2e:ui && npm run test:e2e:api`
12. Lighthouse: a11y > 95, perf > 90

## On approval

Per repo convention (memory: plans live in `docs/plans/`), copy this file to `docs/plans/public-arbiter-profile.md` and commit it as part of Phase 1's first PR.
