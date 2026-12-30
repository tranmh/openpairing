# QA — Landing redesign + TRF status fix

Manual checklist for the public homepage at `/`. Tick every cell before merging changes that touch the landing surface or the navigation bridge between public and edit modes. Pair with the automated gates (`npm test`, `npm run lint`, `npm run build`).

## Test matrix

For each (role × page) cell, verify at viewports **375 px**, **768 px**, **1280 px** and locales **DE** + **EN** (cookie `NEXT_LOCALE=de|en`).

| Role × Page                               | `/`                                         | `/archive`                          | `/tournaments`                | `/tournaments/[id]`                              | `/public/tournaments/[slug]`                 |
| ----------------------------------------- | ------------------------------------------- | ----------------------------------- | ----------------------------- | ------------------------------------------------ | -------------------------------------------- |
| Anonymous                                 | [ ] hero, stats, filter, sidebar render     | [ ] empty/year list                 | [ ] redirect → `/login`        | [ ] redirect → `/login`                           | [ ] public, no edit pill                     |
| VIEWER                                    | [ ] mode toggle hidden if no perms          | [ ]                                 | [ ] read-only                 | [ ] read-only                                    | [ ]                                          |
| ARBITER (own tournament)                  | [ ] "Manage" → `/tournaments`               | [ ]                                 | [ ] own tournaments shown     | [ ] "Public view" → `/public/tournaments/{slug}` | [ ] "Edit" pill visible                      |
| ARBITER (not owner)                       | [ ]                                         | [ ]                                 | [ ] list filtered             | [ ] 403 / not visible                            | [ ] no edit pill                             |
| ADMIN                                     | [ ]                                         | [ ]                                 | [ ] all tournaments           | [ ] "Public view" toggle                         | [ ] "Edit" pill visible                      |

## Landing — content checks

- [ ] **Hero**: shows a Live Now event when at least one tournament is `IN_PROGRESS`. Pulsing red dot is visible. "Round X of Y" reflects the actual completed-round count.
- [ ] **Hero (sparse mode)**: with ≤ 5 tournaments, the right column shows the "Organize next event" CTA. Page does not feel empty.
- [ ] **Hero (zero tournaments)**: shows the "Be the first" empty-state card.
- [ ] **Stats tiles**: all four tiles render. Numbers match `select count(*)` from the DB.
- [ ] **Filter bar — search**: typing 300 ms after the last keystroke triggers a refetch. URL is updated with `?q=…`.
- [ ] **Filter bar — type chips**: clicking toggles `aria-pressed` and updates the list. Facet counts shown next to each chip.
- [ ] **Filter bar — status chips**: same.
- [ ] **Filter bar — sort dropdown**: `date_desc`, `date_asc`, `size_desc`, `name_asc` all change order correctly.
- [ ] **Filter bar — reset**: appears only when filters are dirty. Clicking returns to default state and `/` URL.
- [ ] **Grid pagination**: prev/next disabled at boundaries. URL `?page=` updates. Card layout collapses to 1 col on 375 px.
- [ ] **Saved row**: starring a card adds its ID to cookie `op2_saved`; reload preserves the row. Star toggles between filled and outline. Cap of 50 IDs.
- [ ] **Activity feed**: newest first, gathered per tournament, at most 8 entries. Each tournament name links to the tournament. Empty-state message when no activity.
- [ ] **Highlights**: the whole block is missing when there are none.
- [ ] **Subscribe — iCal**: clicking downloads a `.ics` file. File parses cleanly in Google Calendar / Apple Calendar.
- [ ] **Subscribe — RSS**: link returns valid XML (W3C feed validator passes).
- [ ] **Subscribe — copy URL**: clipboard contains the absolute URL.

## Public ↔ Edit bridge

- [ ] As ARBITER on `/`, the navbar shows a Wrench-icon "Manage" button → `/tournaments`.
- [ ] As ARBITER on `/tournaments`, the navbar shows an Eye-icon "Public view" button → `/`.
- [ ] As ARBITER on `/tournaments/{id}/...`, the Eye-icon button → `/public/tournaments/{publicSlug ?? id}`.
- [ ] On `/tournaments/{id}/...`, the page header shows a breadcrumb `Tournaments › {tournament name}` and an inline "View public page" link.
- [ ] As ARBITER (owner) or ADMIN on `/public/tournaments/{slug}`, an "Edit" pill is visible in the public header.
- [ ] Logo always lands on `/`, regardless of auth state and current path.

## Accessibility

- [ ] Keyboard tab order goes through nav links → mode toggle → search → chips → cards → pagination.
- [ ] All cards are reachable via Enter/Space when focused.
- [ ] Star toggle is reachable separately from the card link (use Tab, not Enter on the link).
- [ ] Focus-visible rings are visible on every interactive element.
- [ ] Status badges read ≥ 4.5:1 contrast (axe DevTools shows 0 contrast violations on `/`, `/tournaments`, `/tournaments/{id}`).
- [ ] Tournament-nav and public-nav tabs expose `aria-current="page"` on the active tab.
- [ ] All `<nav>` landmarks have `aria-label`.

## TRF import regression

- [ ] Import a fully-played TRF (e.g. `src/lib/trf/__tests__/fixtures/crafted/fully-played.trf` or any echecs-trf real fixture) → tournament shows on `/` immediately, status is `COMPLETED`, stats counters increment.
- [ ] Import a partial TRF (`crafted/partial-round.trf`) → status `IN_PROGRESS`.
- [ ] Import a TRF with no rounds → status `SETUP`.

## Responsive / device checks

- [ ] **375 px** (iPhone SE-ish): hero stacks, sidebar moves below grid, tabs scroll horizontally without text truncation, no horizontal page scroll.
- [ ] **768 px** (tablet): grid is 2 col, sidebar moves below.
- [ ] **1280 px** (desktop): grid is 3 col, sidebar pinned to the right.

## Exploratory (try-to-break)

- [ ] Rapid filter chip toggling — list converges to the final set without flicker.
- [ ] Browser back/forward across filter changes — URL state restores correctly.
- [ ] Refresh in middle of pagination — the same `?page=` page reloads.
- [ ] Switch locale (DE ↔ EN) mid-filter — filter state survives the locale change.
- [ ] Slow 3G throttle (Chrome DevTools) — skeletons visible while loading; no layout shift.

## Known follow-ups (not in this PR)

- Calendar view toggle (mockup only, currently grid is the default and only view).
- Map view toggle with Leaflet markers + `Near Me` geolocation chip.
- Quick filter chips ("This Weekend", "Live Now", "Near Me") above the filter bar.
- Status badge contrast fix on remaining files: `pairings-view.tsx`, `team-pairings-view.tsx`, `result-submissions-table.tsx`, `registration-table.tsx`, `portal-games.tsx`.
- Playwright matrix under `e2e/tests/ui/landing/*.spec.ts` covering the table above with axe-core.
- i18n parity vitest at `src/lib/i18n/__tests__/parity.test.ts`.
