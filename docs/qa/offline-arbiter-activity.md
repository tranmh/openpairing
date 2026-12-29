# QA checklist — offline activity log: Admin → System "Arbiters", `/admin/offline/arbiters`, `/admin/offline/arbiters/[userId]`

Plan: `docs/plans/offline-arbiter-activity.md` (Phase 3).

Change under test:

- Card "Offline version" on `/admin/system`: section "Arbiters" (10 most recently active accounts, last activity, operations and refusals of 90 days, link to each account and to "All arbiters"; own empty state).
- `/admin/offline/arbiters`: every account with offline activity, newest first, search on name / email (`?q=`), pagination (`?page=`), back link to Admin → System.
- `/admin/offline/arbiters/[userId]`: account, summary tiles, installations, status polls per day, timeline with kind / outcome filter (`?kind=&outcome=&page=`), outcome as a pill with mark and word (never colour alone), target linked only while it exists, CSV link.
- `GET /api/offline/stats/activity.csv`: SUPER_ADMIN, window ≤ 366 days (400 beyond), formula-safe cells.
- Privacy page section 17 (31 locales).

Verified 2026-12-19 on production builds (hosted: api + ui specs; offline profile: api specs). Screenshots under `test-results/qa-offline-stats/` (`arbiter-detail-{en,ar}-{375,768,1280}.png`, `arbiters-list-en-*.png`).

Automated coverage: `src/lib/offline/__tests__/activity-read.test.ts` (+ `.integration.test.ts`), `src/app/(dashboard)/admin/offline/arbiters/__tests__/pages.test.tsx` (gate, 404 offline, render, empty states), `src/components/offline/__tests__/offline-arbiters-section.test.tsx`, `src/app/api/offline/stats/activity.csv/__tests__/route.test.ts`, `e2e/tests/api/offline-stats/stats.spec.ts` (CSV roles, offline-profile 404s), `e2e/tests/ui/offline-stats/arbiters.spec.ts` (card → detail → filter → search; axe; 375 / 768 / 1280; en + ar), i18n parity vitest.

## Matrix (role × page × viewport × locale)

### Anonymous, PLAYER, ARBITER, ADMIN

- [x] `/admin/offline/arbiters`, `/admin/offline/arbiters/[userId]`: anonymous → `/login`, PLAYER / ARBITER → `/tournaments` (admin layout), ADMIN → `/admin/jobs` (page gate before any read) — unit (`pages.test.tsx`, `admin-layout-role-gate.test.tsx`)
- [x] `activity.csv`: anonymous 401, ARBITER / ADMIN 403 — api e2e

### SUPER_ADMIN

- [x] `/admin/system` card "Arbiters": table or empty state; links; axe — en, ar (ui e2e)
- [x] `/admin/offline/arbiters/[userId]`: refused row with code and status, tournament link, CSV link; axe; 375 / 768 / 1280 — en, ar (ui e2e)
- [x] Timeline filter by outcome via the form (URL `?outcome=refused`) — en (ui e2e)
- [x] `/admin/offline/arbiters`: search by email, one row, axe, 375 / 768 / 1280 — en (ui e2e)
- [x] Unknown account id / account without activity: explained empty state (unit)
- [ ] de, zh / ja visual spot-check (keys guaranteed by the parity vitest)
- [ ] Dark mode: outcome pills readable (refused amber, error red, ok green; each with its mark and word)
- [ ] Keyboard: tables in focusable named regions, search and filter forms reachable and submittable with Enter

### Offline profile

- [x] `/admin/offline/arbiters`, `/admin/offline/arbiters/x`, `activity.csv`: 404, also for a SUPER_ADMIN (api e2e `--profile offline`)
