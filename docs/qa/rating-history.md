# QA — Karriere-DWZ-Verlauf (import-based rating history)

Feature: a rating-over-time chart + table on `/public/players/[slugOrId]`, built
from the periodic DWZ/FIDE list imports (RatingHistorySnapshot change-log). Shows
for **any** profile — including rating-list players who never played here — once a
series has ≥2 points. Covers DWZ (with the `1900 - 65` index) + FIDE Std/Rapid/Blitz.

## Data / backend

- [ ] Migration `20260701000000_add_rating_history_snapshot` applies cleanly (new empty table only).
- [ ] `npx prisma generate` regenerates the client with `RatingHistorySnapshot`.
- [ ] Unit: `parseValidityPeriodToDate` (DWZ `YYYYWW`, FIDE `YYYY-MM`, malformed → now).
- [ ] Unit: `buildRatingHistorySeries` (sort, delta/cumulative, null dwzIndex).
- [ ] Unit: `loadRatingHistory` (keys DWZ by pkz, FIDE by fideId, skips null keys).
- [ ] Integration (`npm run test:integration`, needs Postgres): capture dedup —
      first import inserts; unchanged re-import → 0; rating change → 1; index-only
      change → 1; FIDE `dwzIndex NULL`; multi-club DWZ → single active-row snapshot;
      NATIONAL no-op. **Note:** skipped in the plain suite when `DATABASE_URL` unset.
- [ ] Import perf: capture is one server-side `INSERT…SELECT`, no Node-heap growth,
      no new index on `RatingListEntry`. Verify DWZ (~100k) + FIDE (~500k) sync wall-clock
      does not regress meaningfully; capture logs its own duration + inserted count.
- [ ] History survives the delete-old-lists swap (snapshots independent of `RatingList`).

## UI matrix (role × viewport × locale)

Page is public read-only; roles differ only in claim banner, not in the chart.

- [ ] Roles: anonymous, PLAYER (claimed/unclaimed), ARBITER, ADMIN, SUPER_ADMIN — chart identical.
- [ ] Viewports: 375 / 768 / 1280 px — no horizontal body scroll; chart + table reflow.
- [ ] Locales: DE (default) + EN spot-check; RTL (`ar`); CJK (`zh`/`ja`). Titles + caption render.

## States / heuristics

- [ ] Rating-list player with ≥2 DWZ snapshots → DWZ card renders; tooltip shows `1900 - 65`.
- [ ] FIDE player with ≥2 Standard snapshots → FIDE (Standard) card renders (plain rating, no index).
- [ ] Player with both → one card per non-empty series, side by side.
- [ ] Fewer than 2 points → card hidden (no empty chart); page still renders.
- [ ] Brand-new deploy (no snapshots yet) → no cards, no error (history accrues forward-only).
- [ ] Trend badge color: green (up) / red (down) / muted (flat); WCAG AA contrast.
- [ ] Table is the chart's text-equivalent (screen readers); `aria-label` on chart region + table.
- [ ] `motion-reduce`, `focus-visible`, keyboard nav unaffected.

## a11y automation

- [ ] `@axe-core/playwright` — zero WCAG 2 A/AA violations on the player page with cards present.
- [ ] Playwright screenshot snapshots at 375 / 768 / 1280.

## i18n

- [ ] `playerProfile.ratingHistory.*` present in all 31 locale bundles (parity test green).
- [ ] No hardcoded strings outside `t()` in `rating-history-card.tsx`.
