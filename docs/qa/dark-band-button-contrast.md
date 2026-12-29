# QA matrix — Dark-band button contrast

Tracks manual verification for the fix in `docs/plans/dark-band-button-contrast.md`. Every cell below must pass before merge.

## Surfaces

- **S1** Public tournament page hero — `Bearbeiten` pill (`/public/tournaments/<slug>`, owner-authenticated)
- **S2** Public navbar — `Verwalten` toggle (any `/public/...` page, authenticated as ARBITER / ADMIN / SUPER_ADMIN)
- **S3** Dashboard navbar — `Public View` toggle (any `/tournaments/...` page, authenticated)
- **S4** Tournament dashboard hero — `Öffentliche Ansicht` ghost link (`/tournaments/<id>`)
- **S5** Landing hero — `View Pairings` ghost CTA (`/`, when a featured tournament is in progress)
- **S6** UserMenu trigger — `<ChevronDown>` opacity on dark `.bg-top`

## Roles

- **anon** — anonymous viewer
- **PLAYER** — logged-in player
- **PLAYER-claimed** — logged-in player with claimed profile
- **ARBITER-own** — tournament owner
- **ARBITER-other** — non-owner arbiter
- **ADMIN** / **SUPER_ADMIN**

## Viewports

- 375 px (mobile)
- 768 px (tablet)
- 1280 px (desktop)

## Locales

- `de` (default)
- `en`

## Matrix

For each `(surface × role × viewport × locale)` cell, confirm:

1. The button text reads in cream (`#eae6dd`) on the dark band — not invisible.
2. The hover state changes border and/or background without reducing contrast.
3. Focus ring is visible (keyboard `Tab`).
4. No axe-core WCAG 2 A/AA violations on the dark band region.

### S1 — Public hero "Bearbeiten" pill

Only renders for ARBITER-own / ADMIN / SUPER_ADMIN.

| Role           | 375 / de | 375 / en | 768 / de | 768 / en | 1280 / de | 1280 / en |
| -------------- | -------- | -------- | -------- | -------- | --------- | --------- |
| anon           | n/a      | n/a      | n/a      | n/a      | n/a       | n/a       |
| PLAYER         | n/a      | n/a      | n/a      | n/a      | n/a       | n/a       |
| ARBITER-other  | n/a      | n/a      | n/a      | n/a      | n/a       | n/a       |
| ARBITER-own    | ☐        | ☐        | ☐        | ☐        | ☐         | ☐         |
| ADMIN          | ☐        | ☐        | ☐        | ☐        | ☐         | ☐         |
| SUPER_ADMIN    | ☐        | ☐        | ☐        | ☐        | ☐         | ☐         |

### S2 — Public navbar "Verwalten" toggle

Renders for any authenticated user on `/public/...`.

| Role           | 375 / de | 375 / en | 768 / de | 768 / en | 1280 / de | 1280 / en |
| -------------- | -------- | -------- | -------- | -------- | --------- | --------- |
| anon           | n/a      | n/a      | n/a      | n/a      | n/a       | n/a       |
| PLAYER         | ☐        | ☐        | ☐        | ☐        | ☐         | ☐         |
| ARBITER-own    | ☐        | ☐        | ☐        | ☐        | ☐         | ☐         |
| ARBITER-other  | ☐        | ☐        | ☐        | ☐        | ☐         | ☐         |
| ADMIN          | ☐        | ☐        | ☐        | ☐        | ☐         | ☐         |

### S3 — Dashboard navbar "Public View" toggle

Mirror of S2 on the dashboard side. Renders for any authenticated user.

| Role           | 375 / de | 1280 / de | 1280 / en |
| -------------- | -------- | --------- | --------- |
| ARBITER-own    | ☐        | ☐         | ☐         |
| ADMIN          | ☐        | ☐         | ☐         |

### S4 — Tournament dashboard hero "Öffentliche Ansicht"

Owner-only view, dashboard hero.

| Role        | 375 / de | 1280 / de | 1280 / en |
| ----------- | -------- | --------- | --------- |
| ARBITER-own | ☐        | ☐         | ☐         |
| ADMIN       | ☐        | ☐         | ☐         |

### S5 — Landing hero "View Pairings"

Renders only when a featured tournament is in progress. Skipped when seed has no live tournament.

| Role  | 375 / de | 1280 / de | 1280 / en |
| ----- | -------- | --------- | --------- |
| anon  | ☐        | ☐         | ☐         |

### S6 — UserMenu ChevronDown

Renders for every authenticated user in the navbar.

| Role       | 1280 / de | 1280 / en |
| ---------- | --------- | --------- |
| ARBITER    | ☐         | ☐         |
| ADMIN      | ☐         | ☐         |

## Automation

- Vitest: `src/app/__tests__/globals-css.test.ts` (asserts `.bg-btn.ghost.on-dark` rule exists).
- Playwright: `e2e/tests/ui/dark-band-buttons.spec.ts` (computed-style + axe + screenshot at 375 / 1280 for S1, S2, S5).

Manual cells listed above cover the role/locale/viewport combinations that the automation does not (S3/S4/S6 are reachable only with role-bound seeds and are cheaper to spot-check than to e2e for every cell).
