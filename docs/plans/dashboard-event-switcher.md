# Plan: Event sibling switcher in the dashboard (and sub-page keeping on both sides)

Part 2 of the plan "Pre-R1 sort transparency + event sibling switcher in the
dashboard" (Part 1 lives in `docs/plans/pre-r1-sort-transparency.md`).

## Context

User report: "Public pages have tabs for the tournaments of an event; the edit
mode has none."

Finding: `PublicTournamentChrome` renders the strip; the dashboard
(`TournamentHero`, `TournamentNav`) had no event reference at all.
`docs/plans/tournament-events-grouping.md` only ever specified the public
switcher. **Verdict: feature request (scope gap), not a bug.** User decision:
add the strip to the dashboard, keep the current sub-page when switching,
include the event link, and make the public strip keep the sub-page too.

No Prisma migration.

## Changes

**A. Shared data helper** — `src/lib/event/siblings.ts`:
`loadEventSiblings(eventId, scope)` (React `cache`, primitive args), extracted
from `src/lib/public/chrome-data.ts`; returns event
`{id, name, publicSlug, createdById}` and tournaments `{id, name, publicSlug,
type, registrationOpen, checkInEnabled}` ordered by name. `scope: "public"`
keeps only `PUBLISHED` tournaments (a DRAFT sibling 404s on every public URL);
`scope: "dashboard"` keeps all. `chrome-data.ts` switches to it.

**B. Pure href resolver** — `src/lib/event/sibling-href.ts` (client-safe, no
DB import): `resolveSiblingHref({ pathname, currentBase, siblingBase,
siblingPaths })` takes the first path segment after the current tournament
base (tab level; drops deeper ids like `/players/<playerId>` and the query
string), keeps it if it is in `siblingPaths`, else links to the sibling's
overview. `currentBase` may be a list (public pages answer to slug AND id).
`siblingPaths` is computed server-side per sibling:
- dashboard: `getTournamentTabs` (`src/lib/nav/tournament-tabs.ts`)
  with the viewer's access on *that* sibling — a viewer may own one section
  and be read-only on another. Access for all siblings comes from
  `getTournamentAccessBatch(ids)` (`src/lib/tournament-access.ts`): ids only,
  one DB-role lookup, one owner `findMany` and at most one collaborator
  `findMany` regardless of the sibling count; it shares the pure rules of
  `checkTournamentPermission` / `checkTournamentReadAccess`
  (`needsCollaboratorLookup`, `permissionFromParts`,
  `readAccessFromPermission` in `src/lib/auth-helpers.ts`), so each entry
  equals `getTournamentAccess(id)`, and a missing id maps to `null`;
- public: `getPublicTabs` (`src/lib/public/public-tabs.ts`), the builder that
  `PublicTournamentChrome` itself renders its tab row from, with per-sibling
  Games/Photos flags from two grouped queries (`loadPublicSiblingFlags`).
  Only `/bracket` actually 404s for the wrong type, but every optional tab
  (games, photos, register) is validated the same way, so a pill never
  targets a tab the sibling hides.

**C. One strip component** — client component
`src/components/event/event-sibling-strip.tsx` (`usePathname`, like
`TournamentNav`): event link + pills, `nav` with `aria-label`,
`aria-current="page"` on the current pill, `bg-chip`/`on` classes,
`data-testid="event-breadcrumb"`, horizontal scroll, RTL-flipped chevron.
Props: `eventName`, `eventHref`, `eventLinkTitle`, `siblings[{id, name, base,
paths}]`, `currentId`, `currentBase`, `contained`. Pills only when the event
has more than one (visible) tournament (as before).

**D. Dashboard mount** — `src/components/tournament/tournament-hero.tsx` adds
`eventId` to the existing `variantRow` PK lookup; if set, it renders the async
server component `src/components/event/dashboard-event-strip.tsx` above
`.bg-hero`. Covers all hero call sites; no page changes. Event link: owner /
admin → `/events/<id>/edit`, everyone else → `/public/events/<slug>`
(`checkOwnership` with the session role — the exact gate of
`/events/[id]/edit`, same semantics as `requireEventAccess`).

**E. Public alignment** — `src/components/public/public-tournament-chrome.tsx`
renders its tabs from `getPublicTabs` and the strip through the shared
component (public bases + paths), so pills keep the sub-page. The dead
`src/components/public/public-nav.tsx` (no importers) is removed.

**F. i18n** — no new keys: `publicNav.siblingSwitcher` (nav label),
`publicNav.eventBreadcrumb` (event-link tooltip for non-owners) and
`event.edit` (event-link tooltip for owners/admins) are reused.

**G. Docs** — "Dashboard switcher + sub-page keeping" section in
`docs/plans/tournament-events-grouping.md`; QA matrix in
`docs/qa/dashboard-event-switcher.md`.

All seven tournament types: the strip is type-agnostic; type differences are
handled by the per-sibling `paths` (`/teams` only for team types, `/bracket`
only for KO, `/crosstable` only for non-KO).

Out of scope: pages without the hero (e.g. `players/[playerId]`), a manual
ordering field for event tournaments.

**Follow-up — Broadcast tab for read-only viewers (review F4).** The tab list
offered Broadcast to read-only viewers while the page redirects them; a pill
could now land there. Resolved on the page's side: broadcast APIs use the
strict mutation guard (`docs/plans/live-game-broadcast.md`, Phase A1), which
matches the read-only plan's pattern for operational surfaces (hidden tab +
redirect), so `getTournamentTabs` now hides Broadcast for read-only viewers.

**Follow-up — DRAFT tournaments on the public event surfaces.** The public
hub (`resolvePublicEvent`) and `GET /api/public/events/[slug]` (also behind
the MCP tool `get_public_event`) listed DRAFT tournaments, which 404 on every
public URL. Both now filter their nested `tournaments` with
`PUBLISHED_TOURNAMENT_WHERE` (`src/lib/public/published-filter.ts`) — the
predicate `resolvePublicTournament` uses for its notFound decision and
`loadEventSiblings(…, "public")` uses for the strip, so hub, API and strip
share one rule. `TournamentVisibility` has only DRAFT/PUBLISHED; tournament
`status` never gates public access. Hub counts (sections, players) are
derived from the filtered list. An all-DRAFT event still resolves (the event
itself has no visibility flag) and shows the existing empty state with no
section names. Dashboard surfaces (`/events/<id>/edit`, dashboard strip)
are unchanged and still list DRAFT tournaments.

## Tests

- Unit: `src/lib/event/__tests__/sibling-href.test.ts` (keep tab, drop deep
  ids and query, fallback when the tab is missing, team → individual,
  read-only, public id alias, KO bracket ↔ crosstable);
  `src/lib/event/__tests__/siblings.test.ts` (loader scopes, per-access
  dashboard paths, all seven types for `/teams`, grouped public flags);
  `src/lib/public/__tests__/public-tabs.test.ts` (all seven types, order,
  gates); `src/components/event/__tests__/event-sibling-strip.test.tsx`
  (render, `aria-current`, single-tournament event, owner/admin/foreign event
  link, per-sibling access). `chrome-data.test.ts` stays green unchanged.
- `e2e/tests/ui/event-hub.spec.ts`: dashboard strip visible on a grouped
  tournament, click from `/pairings` lands on sibling `/pairings`, team
  `/teams` → individual sibling overview; standalone tournament shows no
  strip; public click from `/pairings` (via the id alias) keeps `/pairings`;
  a foreign (read-only) arbiter sees the public event link and opens the
  sibling.
