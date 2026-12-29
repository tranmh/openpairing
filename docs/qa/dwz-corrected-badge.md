# QA — "korrigiert" badge in the rating-history card

Feature: rows in the player-profile rating-history table whose snapshot was
retroactively recomputed by the DSB (`correctedAt` set) show a muted
`bg-tag muted` badge with a date tooltip. Plan:
`docs/plans/dwz-index-correction-upsert.md`.

Surface: `src/components/profile/rating-history-card.tsx`, rendered on the
public player profile (`/public/players/[key]`) — anonymous-visible, so the
role axis collapses to anonymous vs logged-in spot checks.

To get a badge locally: run two DWZ imports where a player keeps the same
`dwzIndex` with a different rating (see
`capture-rating-history.integration.test.ts`, "corrects the snapshot in
place"), or set `correctedAt` on one snapshot row by hand.

## Matrix

Viewports: 375 / 768 / 1280. Locales: DE + EN (hand-authored), AR (RTL), ZH (CJK) —
the other 27 are key-parity translations covered by the parity test.

- [ ] anonymous × public player profile × 375 × DE
- [ ] anonymous × public player profile × 768 × DE
- [ ] anonymous × public player profile × 1280 × DE
- [ ] anonymous × public player profile × 1280 × EN
- [ ] anonymous × public player profile × 1280 × AR (badge margin flips correctly in RTL)
- [ ] anonymous × public player profile × 1280 × ZH
- [ ] logged-in (any role) × public player profile × 1280 × DE (card is role-independent — spot check)

## Checks

- [x] i18n parity — `src/i18n/__tests__/translations.test.ts` green with the two
      new keys in all 31 bundles
- [x] no hardcoded strings — badge label + tooltip via `t()`
- [ ] axe pass on a profile with a badge (zero WCAG 2 A/AA violations)
- [ ] contrast of `bg-tag muted` on the table background ≥ 4.5:1 in light + dark
      (pre-existing token pair, used elsewhere — verify once here)
- [ ] tooltip (title attr) reachable content-wise: badge text alone is meaningful
      without hover ("korrigiert"), date is supplementary
- [ ] mobile: badge wraps within the period cell without forcing horizontal
      scroll on 375px
- [ ] FIDE cards never show the badge (correctedAt always null for FIDE)
- [ ] chart itself unchanged (badge lives in the text-equivalent table only)
