# QA — Event sibling switcher (dashboard + public, sub-page keeping)

Plan: `docs/plans/dashboard-event-switcher.md`.

## Surfaces under test

1. Dashboard: every `/tournaments/[id]/…` page with the hero (overview,
   players, teams, pairings, standings, reports, broadcast, registrations,
   check-in, activity, media, backups, settings, results, disputes).
2. Public: every `/public/tournaments/[slugOrId]/…` page with the chrome
   (standings/description, pairings, games, bracket, crosstable, players,
   photos, activity, register, portal).

## Automated

- [ ] Unit: `npx vitest run src/lib/event src/lib/public src/components/event src/components/public`
- [ ] i18n parity: `npx vitest run src/i18n` (no new keys)
- [ ] e2e: `e2e/tests/ui/event-hub.spec.ts` (ui project)

## Matrix — roles

- [ ] Event owner (ARBITER) — dashboard strip, event link → `/events/<id>/edit`, pills keep tab
- [ ] FULL / OPERATIONS collaborator on one section only — other sections open read-only; pill from an operational tab (activity, check-in) falls back to the overview there
- [ ] Foreign ARBITER (read-only) — strip visible, event link → `/public/events/<slug>`, `/pairings` kept, `/activity` never offered
- [ ] ADMIN / SUPER_ADMIN — event link → editor
- [ ] Anonymous / PLAYER — public strip only; DRAFT sections are not listed

## Matrix — sub-page keeping (all seven types)

- [ ] SWISS ↔ ROUND_ROBIN ↔ WAM: pairings, standings, players, reports, settings kept
- [ ] SWISS_TEAM / RR_TEAM / KNOCKOUT_TEAM ↔ individual: `/teams` → overview on the individual sibling; kept between team siblings
- [ ] Public KNOCKOUT ↔ SWISS: `/bracket` → Swiss overview, `/crosstable` → KO overview
- [ ] Public games / photos / register only kept where the sibling shows that tab
- [ ] Deep pages (`/players/<id>`, `/portal/access`) → sibling tab root; query string (`?round=3`, `?view=description`) dropped
- [ ] Standalone tournament — no strip on either side
- [ ] One-tournament event — event link only, no pills

## Matrix — viewport × locale

- [ ] 375 px: pills scroll horizontally, no page overflow, focus ring not clipped · DE / EN / AR (RTL, chevron flipped) / ZH
- [ ] 768 px · DE / EN / AR / ZH
- [ ] 1280 px · DE / EN / AR / ZH

## Heuristics

- [ ] `nav` has `aria-label` (Gruppe wechseln / Switch event section); exactly one `aria-current="page"` pill
- [ ] Keyboard: Tab reaches event link then each pill; `focus-visible` outline visible
- [ ] axe: zero WCAG 2 A/AA violations on dashboard pairings and public pairings with the strip
- [ ] Event-link tooltip: "Veranstaltung bearbeiten"/"Edit event" for owners, "Zur Veranstaltung"/"Back to event" otherwise
