# QA — Arbiter read-only access to all tournaments

Feature: every ARBITER can view every tournament read-only — full dashboard
detail with all edit controls hidden, all mutations 403. Tournament list
gains a "My tournaments" / "All tournaments" tab pair.

## Surfaces under test

1. Tournament list (`/tournaments`): My/All segmented control, counts, read-only badge, scope-preserving pagination.
2. Detail hero + tab strip: read-only pill, hidden operational tabs.
3. Overview: no action toolbar / status control / invite panel / setup CTA; data exports kept.
4. Players / Teams tables: no add/edit/delete/import/bulk/sort controls.
5. Pairings (all seven types): no result entry, generate, overrides, exclusions, chess960 overrides.
6. Settings (view-only): fields disabled, no submit/danger zone/collaborators/invite panel.
7. Operational pages by direct URL (activity, backups, registrations, check-in, disputes): redirect to overview.

## Test matrix

Roles × surface × viewport (≥375 / 768 / 1280) × locale (DE/EN/FR/RO).
"Foreign arbiter" = ARBITER who neither owns nor collaborates. VIEWER and
PLAYER never reach these surfaces (public-view redirect).

### Tournament list

- [ ] Foreign arbiter — My/All tabs visible, My is default, counts correct · 375/768/1280 · DE/EN/FR/RO
- [ ] Foreign arbiter — All scope: foreign cards carry "Nur Lesen"/"Read-only" outline badge; own/collaborator cards do not
- [ ] ADMIN / SUPER_ADMIN — tabs visible, All is default (existing behavior preserved)
- [ ] PLAYER — `?scope=all` typed into the URL stays on the own/empty list (no escalation)
- [ ] Pagination in All scope keeps `scope=all` on prev/next; switching tabs resets to page 1
- [ ] 375px: segmented control wraps without overflow

### Detail hero + tabs (foreign arbiter)

- [ ] Read-only pill (Eye icon) next to the status bar · all four locales
- [ ] Tabs absent: Anmeldungen/Registrations, Check-in, Aktivität/Activity, Backups
- [ ] Tabs present: Übersicht, Spieler, (Teams for team types), Paarungen, Tabelle, Berichte, Einstellungen
- [ ] Own/collaborator tournaments: pill absent, tabs unchanged (regression)

### Overview (foreign arbiter)

- [ ] No Convert/Duplicate/Split/WAM-group/Restore/Edit-Setup buttons; no status control; no invite panel; no setup CTA
- [ ] TRF (Swiss) and DWZ export buttons present and download; backup export absent
- [ ] Registrations/check-in nav tiles absent even when enabled on the tournament

### Players / Teams (foreign arbiter)

- [ ] No add/import/edit/delete/bulk/resort controls; no row action column
- [ ] Search, filters, column visibility, sorting still work

### Pairings — seven types (foreign arbiter)

- [ ] SWISS / ROUND_ROBIN / WAM: results shown as text (no selects), no generate/next-round/edit-pairings/delete-round, no chess960 overrides
- [ ] KNOCKOUT (single + double elim, both grand-final variants): bracket + list render, no generate, no result selects, no seeding editor mutations
- [ ] SWISS_TEAM / RR_TEAM: match cards render, board results as text, no roster swaps
- [ ] KNOCKOUT_TEAM: bracket + embedded team boards read-only

### Settings view-only (foreign arbiter)

- [ ] All tabs browsable; every field disabled; values readable
- [ ] No save button, danger zone, collaborators panel, invite panel
- [ ] No 403 toasts/errors fired by background fetches on any tab

### Direct-URL guards (foreign arbiter)

- [ ] /activity, /backups, /registrations, /check-in, /disputes each redirect to the overview

### API spot checks (devtools)

- [ ] All page-load GETs return 200; no 403 noise in console
- [ ] Manually fired PUT/POST/DELETE → 403
- [ ] GET /api/tournaments/[id] response contains neither `registrationToken` nor `createdBy.email`

### Accessibility

- [ ] axe: list (All scope) and read-only overview — no critical violations (covered by e2e)
- [ ] Read-only pill announced by screen reader (text content, not icon-only)
