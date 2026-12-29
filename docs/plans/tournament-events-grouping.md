# Tournament Events (Veranstaltungen) — Group public tournaments under one umbrella

> **On approval, copy this plan to `docs/plans/tournament-events-grouping.md`** (per memory: finalized plans live in repo `docs/plans/`).

## Context

A real-world chess weekend usually runs several tournaments at the same venue: an A-section for top players, a B-section for the middle, a C-section for beginners. Organizers want one shared landing page where visitors can switch between sections via tabs, exactly like chess-results.com. Today OpenPairing2 only knows individual tournaments — each has its own URL with no relation to its siblings.

This change introduces an **Event** (German: *Veranstaltung*) as a first-class, **opt-in** concept that groups N tournaments. The relationship is **0..1 : N** — a tournament may stand alone (no event) or belong to a single event; an event can hold any number of tournaments. **Existing standalone tournaments continue to work unchanged**; nothing in this plan forces an event on tournaments that don't need one. v1 is **navigation + hub overview only**: a public hub page with sub-tournament tabs, a sibling switcher on grouped tournament pages, and the ability to assign a tournament to an event from the admin form. Combined registration, combined standings, and event-level iCal/RSS are explicitly deferred.

User decisions captured up front:
- Concept name: **Event / Veranstaltung** (model `Event`, label "Event" in EN, "Veranstaltung" in DE).
- URL shape: **Event hub + unchanged tournament URLs.** New `/public/events/[eventSlug]`. Tournament URLs stay `/public/tournaments/[slugOrId]`. Lowest blast radius.
- Cardinality: **0..1 : N** — every tournament has *zero or one* event; an event has zero or more tournaments. **Standalone tournaments (with no event) remain the default and behave exactly as today** — no event chrome, no breadcrumb, no required workflow change. Grouping is opt-in.
- Scope: navigation + hub only. No combined registration, standings, or reports in v1.

## Scope

**In scope (v1):**
- New `Event` model + nullable `eventId` FK on `Tournament`.
- Admin: dedicated Events section (`/events`, `/events/new`, `/events/[id]/edit`) plus an "Event" picker in the tournament form.
- Public hub at `/public/events/[eventSlug]` — overview, section cards, links to each tournament.
- Sibling switcher strip injected above `PublicNav` on tournament pages whose tournament has an `eventId`.
- Event badge on tournament cards on the landing page (one-line "Part of: *Event Name*" link).
- API: `GET /api/events`, `POST /api/events`, `GET/PUT/DELETE /api/events/[id]`, `GET /api/public/events/[slug]`.
- i18n (de/en), unit + API + E2E tests, a11y review, seed data.

**Out of scope (defer):**
- Combined registration form across siblings.
- Combined leaderboard / cross-tournament standings.
- Event-level iCal/RSS feeds (revisit when landing-redesign Phase 2 ships its site/tournament feeds).
- Dedicated "Events" grid/filter on the landing page (the v1 surface is the per-card badge; a top-level Events tab can be added in a follow-up alongside Phase 2 calendar/map work).
- Many-to-many event membership.
- Auto-detection of events from "same location + overlapping dates".

## Data model

`prisma/schema.prisma` — new model + one FK column on `Tournament`:

```prisma
model Event {
  id            String   @id @default(cuid())
  name          String
  publicSlug    String   @unique
  description   String?  // Markdown allowed; rendered safely on hub
  location      String?
  latitude      Float?
  longitude     Float?
  dateFrom      DateTime?
  dateTo        DateTime?
  organizer     String?
  website       String?
  email         String?
  heroImageUrl  String?
  createdAt     DateTime @default(now())
  updatedAt     DateTime @updatedAt

  createdById   String
  createdBy     User         @relation(fields: [createdById], references: [id])
  tournaments   Tournament[]

  @@index([createdById])
  @@index([dateFrom])
}

model Tournament {
  // ... existing fields ...
  eventId       String?
  event         Event?   @relation(fields: [eventId], references: [id], onDelete: SetNull)
  // ...
  @@index([eventId])
}
```

Notes:
- `eventId` is **nullable** — this enforces the 0..1:N cardinality at the schema level. A tournament with `eventId = null` is a standalone tournament and is the default for every existing row.
- `publicSlug` lives in the `Event` table; it is unique *within* events. Cross-table collision with `Tournament.publicSlug` is harmless because the URL path discriminates (`/public/events/x` vs `/public/tournaments/x`).
- `onDelete: SetNull` on `Tournament.eventId` — deleting an Event detaches its tournaments without destroying them; they revert to standalone. Document this clearly in the delete-confirmation dialog.
- Migration is purely additive: no backfill needed. Existing tournaments simply have `eventId = null` and continue rendering with no event chrome.

## URL structure & routing

| Path | Purpose | Auth |
|---|---|---|
| `/events` (admin) | List events the user owns (ADMIN sees all) | dashboard auth |
| `/events/new` | Create event | dashboard auth |
| `/events/[id]/edit` | Edit event metadata + manage members | owner/ADMIN |
| `/public/events/[eventSlug]` | Public hub page — overview + section cards | none |
| `/public/tournaments/[slugOrId]/*` | Existing tournament pages, now with sibling switcher when `eventId` present | unchanged |

Public hub resolves via slug *or* id (mirror `resolvePublicTournament`).

## Permissions

Reuse the patterns in `src/lib/auth-helpers.ts`:

- **Create event:** any authenticated arbiter or ADMIN.
- **Edit/delete event:** ADMIN or `event.createdById === session.user.id`. New helper `requireEventAccess(eventId)` mirrors `requireTournamentAccess` and returns `{ error?, session, event, permission }`.
- **Attach a tournament to an event:** the *tournament owner* (or ADMIN) picks from a list of events they own (or all events if ADMIN). This is enforced server-side in the tournament `PUT /api/tournaments/[id]` handler — reject if the chosen `eventId` is owned by someone else and the user isn't ADMIN. Avoids cross-ownership "stealing".
- **Detach:** clearing `eventId` always allowed for the tournament owner.

## API surface

All routes follow the existing convention (Zod parse → ownership check → DB op → JSON response; ZodError → 400, others → 500).

```
GET    /api/events                 → owner's events (ADMIN: all). Pagination ?page=&pageSize= when count > 100.
POST   /api/events                 → create. Auto-generate publicSlug via generateSlug(name).
GET    /api/events/[id]            → event + included tournaments (id, name, type, status, publicSlug).
PUT    /api/events/[id]            → update (requireEventAccess).
DELETE /api/events/[id]            → delete; tournaments detached automatically (SetNull).
GET    /api/public/events/[slug]   → public hub data: event + tournaments minimal projection.
```

Tournament endpoints (`POST /api/tournaments`, `PUT /api/tournaments/[id]`) accept new optional `eventId` field. Server validates ownership of the chosen event before persisting.

## UI changes

### 1. Public event hub — `src/app/public/events/[eventSlug]/page.tsx` + `layout.tsx`

Layout fetches event via new `src/lib/public/resolve-event.ts` (mirror `resolve-tournament.ts`); 404s if missing. Page renders:
- Header: name, date range, location (with map link if `latitude/longitude`), organizer, optional `heroImageUrl`.
- Description (rendered safe — sanitize Markdown via existing util if available, otherwise plaintext).
- **Sections grid** — one card per tournament showing name, type, status, player count (server-fetched count via `_count`), small "Open →" CTA linking to `/public/tournaments/[slug]`. Same card visual language as the landing-page cards (reuse `tournament-card.tsx` styling tokens; do not over-couple to the landing data shape).
- Footer "powered by" matching the public tournament layout.

A11y: hub page has a single `<h1>` (event name), section cards use `<h2>` for tournament name, all CTAs are real `<Link>`s with descriptive text ("Open Group A standings"), color contrast verified.

### 2. Sibling switcher on grouped tournament pages — extend `src/components/public/public-nav.tsx`

Two new optional props:
```ts
eventName?: string;
eventSlug?: string;
siblings?: Array<{ id: string; name: string; publicSlug: string | null; isActive: boolean }>;
```

When `eventName` is set, render an extra strip *above* the existing title row:
```
┌──────────────────────────────────────────────────────┐
│ ← Zürich Open 2026 (event link)                      │
│ [ A •active ] [ B ] [ C ]   ← sibling pills          │
└──────────────────────────────────────────────────────┘
[existing title + status + tabs row stays unchanged]
```

The breadcrumb is a `<Link href="/public/events/${eventSlug}">`. Sibling pills are `<Link>` elements styled like the existing tab pills (reuse the active/inactive classes from lines 100-104). On overflow they horizontally scroll exactly like the existing tab nav.

`src/app/public/tournaments/[slugOrId]/layout.tsx` now also fetches siblings **only when `tournament.eventId` is set**. Standalone tournaments skip the extra query entirely and render with no event strip — zero behavior change vs. today:
```ts
const event = tournament.eventId
  ? await db.event.findUnique({
      where: { id: tournament.eventId },
      include: { tournaments: { select: { id: true, name: true, publicSlug: true }, orderBy: { name: "asc" } } },
    })
  : null;
```
Pass derived props to `PublicNav`. No-event case is unchanged — strip is omitted.

### 2b. Dashboard switcher + sub-page keeping (follow-up)

Full plan: `docs/plans/dashboard-event-switcher.md`. Supersedes the
`PublicNav` wiring above (that component was never imported and is removed).

- One client strip, `src/components/event/event-sibling-strip.tsx`, used by
  `PublicTournamentChrome` and — via `src/components/event/dashboard-event-strip.tsx`
  mounted in `TournamentHero` — by every dashboard tournament page.
- Pills keep the current tab-level sub-page (`/pairings` → sibling
  `/pairings`); deeper ids and the query string are dropped; a sub-page the
  sibling does not show falls back to its overview. Pure resolver:
  `resolveSiblingHref` in `src/lib/event/sibling-href.ts`.
- Valid sub-pages are computed per sibling on the server: dashboard from
  `getTournamentTabs` with the viewer's access on that sibling, public from
  `getPublicTabs` (`src/lib/public/public-tabs.ts`, also the chrome's own tab
  builder) — a pill can never target a 404 such as `/bracket` on a Swiss
  sibling.
- Data: `loadEventSiblings(eventId, scope)` in `src/lib/event/siblings.ts`;
  the public scope lists only PUBLISHED tournaments.
- Event link: public pages → `/public/events/<slug>`; dashboard → event editor
  for the event owner/admins, public hub for everyone else.

### 3. Tournament card on landing — `src/components/landing/tournament-card.tsx`

If the card data includes `eventName + eventSlug`, render a small "**Veranstaltung:** *Zürich Open 2026*" line under the title, linking to the event hub. Public tournaments API (`GET /api/public/tournaments`) updated to include event projection in the items.

### 4. Admin Event UI

- `src/app/(dashboard)/events/page.tsx` — list page. Reuses the same table/list visual language as the existing tournaments list (do not introduce a fresh table primitive).
- `src/app/(dashboard)/events/new/page.tsx` + `src/app/(dashboard)/events/[id]/edit/page.tsx` — `<EventForm mode="create|edit" />`.
- `src/components/event/event-form.tsx` — Zod + RHF + sonner toasts. Fields: name, slug (preview, auto-generated, editable), description, location, lat/lng, dateFrom/dateTo, organizer, website, email, heroImageUrl. Edit mode also shows a **"Members" section** listing tournaments where `eventId === id` with a "Detach" button per row, plus an "Attach existing tournament" combobox restricted to tournaments owned by the current user (or any tournament if ADMIN).
- The dashboard nav (wherever the existing "Tournaments" entry lives) gets a sibling "Events" entry. Locate via the existing nav config — do not invent new layout primitives.

### 5. Tournament form — `src/components/tournament/tournament-form.tsx`

Add an "Event" combobox in the **General** tab, immediately after the type selector. The default is **"— none (standalone tournament) —"**, matching today's behavior; users only opt in by picking an event explicitly. Loads owner's events via `GET /api/events`. Persisted as `eventId` (nullable). Add to `tournamentFormSchema` in `src/lib/validations/tournament.ts` (`z.string().optional().nullable()`) and to `toTournamentDbData` in `src/lib/validations/tournament-data.ts` (empty/`undefined` → `null`).

## i18n

New keys in `messages/de.json` and `messages/en.json` (parity test will catch drift):
- `event.title`, `event.list`, `event.create`, `event.edit`, `event.delete`, `event.deleteConfirm`
- `event.fields.*` (name, slug, description, location, dateFrom, dateTo, organizer, website, email, heroImageUrl)
- `event.public.partOf` ("Part of"/"Veranstaltung:")
- `event.public.sections` ("Sections"/"Gruppen")
- `event.public.openSection` ("Open section"/"Gruppe öffnen")
- `event.members.attach`, `event.members.detach`, `event.members.empty`
- `nav.events` (dashboard nav label)
- `publicNav.eventBreadcrumb`, `publicNav.siblingSwitcher` (a11y label)

## Validation

`src/lib/validations/event.ts`:
- `eventFormSchema` — name (1-200), description (≤5000), location (≤200), lat/lng (numeric range), date pair with `dateTo >= dateFrom`, slug optional (regex matches slugify output, 3-80 chars).
- `eventDefaults` — sensible empty defaults.
- `EventFormValues` type.

`src/lib/validations/event-data.ts`:
- `toEventDbData(validated)` — same shape transformation as `toTournamentDbData` (empty strings → null, dates → Date, auto-generate `publicSlug` via `generateSlug(name)` when missing).

## Slug strategy

Reuse `slugify` and `generateSlug` from `src/lib/slug.ts` as-is. The auto-generated event slug looks identical to the tournament one (`zuerich-open-2026-l8x9k2`). On create, after `generateSlug`, do a uniqueness probe: `db.event.findUnique({ where: { publicSlug } })`; on collision, regenerate. (Same defensive check is appropriate for tournaments and is essentially free.)

## Seed data

`prisma/seed.ts` — add **one demo event** (ID-stable: `name: "TEST Zürich Open 2026"`) with three tournaments at the same `location = "Zürich"`, same `dateFrom/dateTo`, types/sections:
- Group A (SWISS, top boards)
- Group B (SWISS, middle)
- Group C (SWISS, juniors)

Each gets a small player roster + a few rounds so the public hub has live data to show. The seed cleanup pass (currently strips tournaments named `TEST *`) extends to events named `TEST *` for idempotency.

## Tests

Unit (`src/**/__tests__/`):
- `src/lib/validations/__tests__/event.test.ts` — valid + invalid date pairs, slug format, required fields.
- `src/lib/validations/__tests__/event-data.test.ts` — transformer empty-string → null, slug autogen, date conversion.
- `src/lib/public/__tests__/resolve-event.test.ts` — slug resolves, id resolves, missing → 404.
- `src/lib/auth-helpers.__tests__/event-access.test.ts` (or co-located) — owner allowed, other-arbiter blocked, ADMIN allowed.

API (Vitest with test DB or e2e/api):
- `e2e/tests/api/events.spec.ts` — full CRUD; cross-owner attach rejection (the explicit security case).
- Extend `e2e/tests/api/tournaments.spec.ts` (or sibling) — `eventId` in POST/PUT body, including invalid/foreign event id.

E2E UI (`e2e/tests/ui/`):
- `event-hub.spec.ts` — public hub renders sections, links navigate to tournament pages.
- `event-sibling-switcher.spec.ts` — visit a grouped tournament, confirm switcher visible, clicking a sibling navigates.
- `event-admin.spec.ts` — create event, attach two tournaments, detach one, verify hub. Also: deleting the event leaves both tournaments alive with `eventId = null`.
- `event-card-badge.spec.ts` — landing-page tournament card shows "Part of: …" link.
- **`standalone-tournament-unchanged.spec.ts`** — explicit regression test: a tournament with `eventId = null` renders identically to before (no event breadcrumb, no sibling pills, no card badge). Guards the 0..1 case.
- Snapshot/a11y: axe sweep on hub, switcher, admin form (per memory: a11y is mandatory for UI work, not just smoke).

i18n parity:
- Existing `src/lib/i18n/__tests__/parity.test.ts` (referenced in landing-redesign plan) catches missing keys; if not yet present, this plan does **not** introduce it — the keys are added to both locale files in lock-step.

## Migration & rollout

1. `npx prisma migrate dev --name add_event_model` — add Event table + Tournament.eventId.
2. Ship server + UI together. No feature flag needed: empty events table is a valid steady state; existing tournaments keep working with `eventId = null`.
3. Update `messages/de.json` + `messages/en.json` together.
4. Add seed entry; run `npm run db:seed` in dev.
5. Add E2E coverage to default `npm run test:e2e:ui` + `:api` lanes.

## Coordination with parallel work

- **Landing redesign Phase 2 (pending)** — that plan introduces a calendar, map, sidebar, and site-level iCal/RSS. The event card-badge introduced here is intentionally narrow so Phase 2 can later add an Events row/grid without conflicting with the changes here. Event-level iCal/RSS deliberately deferred to land alongside Phase 2's feed plumbing.
- **Player journey + portal** — registration is per-tournament and stays so. The tournament-level sibling switcher links siblings; it does **not** carry registration state across siblings. Registration buttons remain inside each tournament's `/register` page.
- **Multi-arbiter permissions** plan — if collaborators-on-tournament lands first, the rule "tournament owner can attach to events they own" naturally extends to "any collaborator with OWNER permission". The new `requireEventAccess` will get the same `permission` enum once that work merges.

## Critical files (existing — to modify) and new files

**Modify:**
- `prisma/schema.prisma` — Event model, `Tournament.eventId` + index.
- `src/lib/validations/tournament.ts` + `tournament-data.ts` — accept `eventId`.
- `src/components/tournament/tournament-form.tsx` — Event picker in General tab.
- `src/components/public/public-nav.tsx` — optional event/siblings props + breadcrumb strip.
- `src/app/public/tournaments/[slugOrId]/layout.tsx` — fetch event/siblings; pass to nav.
- `src/components/landing/tournament-card.tsx` — show event badge.
- `src/app/api/public/tournaments/route.ts` (and `[slug]` handler if relevant) — include event projection.
- `messages/de.json`, `messages/en.json` — new keys.
- `prisma/seed.ts` — demo event + cleanup glob extension.

**Add:**
- `src/lib/validations/event.ts`, `src/lib/validations/event-data.ts`
- `src/lib/public/resolve-event.ts`
- `src/lib/auth-helpers.ts` — `requireEventAccess`.
- `src/app/api/events/route.ts`, `src/app/api/events/[id]/route.ts`
- `src/app/api/public/events/[slug]/route.ts`
- `src/app/(dashboard)/events/page.tsx`, `events/new/page.tsx`, `events/[id]/edit/page.tsx`
- `src/components/event/event-form.tsx`, `event-list-table.tsx`, `event-members-section.tsx`
- `src/app/public/events/[eventSlug]/layout.tsx` + `page.tsx`
- `src/components/public/event-hub.tsx` (header + sections grid)
- All listed test files.

## Verification

1. `npx prisma migrate dev --name add_event_model && npm run dev` — app boots; existing `/public/tournaments/*` URLs unchanged.
2. **Admin path:** sign in as arbiter → `/events/new` → create "Demo Event" → attach two existing tournaments via the members section. Refresh `/events` to confirm listing.
3. **Public hub:** open `/public/events/demo-event-...` → verify name, dates, location, two section cards → click a section → land on `/public/tournaments/.../` (existing layout).
4. **Sibling switcher:** confirm the grouped tournament page now shows a top strip with the event breadcrumb and pill switcher. Click another section's pill → navigate. **Open a tournament *not* attached to any event → strip absent, page identical to pre-change behavior** (this is the standalone-tournament regression check).
5. **Card badge:** on `/`, find a grouped tournament card → "Part of: Demo Event" line is visible and clickable.
6. **Cross-ownership rejection:** as Arbiter A, try `PUT /api/tournaments/[id]` with `eventId` of an event owned by Arbiter B → 403.
7. **Detach on delete:** delete the event from `/events/[id]/edit` → confirm tournaments still exist with `eventId = null`.
8. `npm run lint && npm test && npm run test:e2e:api && npm run test:e2e:ui` — all green.
9. Run axe on hub + grouped tournament page (DE + EN, mobile + desktop) — no violations.
10. i18n: switch UI to German → all event-related strings localized.
