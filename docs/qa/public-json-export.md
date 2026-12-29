# QA — Public JSON Export

Public, no-auth JSON output for all public tournament features: per-feature
`*.json` download routes + a full `tournament.json` bundle, surfaced via an
**Export** dropdown next to the print button on every public tournament page.

## Routes (all under `/api/public/tournaments/[slugOrId]/`)

| File | Applies to | Notes |
|---|---|---|
| `standings.json` | all 7 types | `?round`, `?category` |
| `pairings.json` | all 7 types | `?round` |
| `crosstable.json` | non-KO | 404 on KNOCKOUT / KNOCKOUT_TEAM |
| `bracket.json` | KO only | 404 on every other type |
| `players.json` | all 7 types | |
| `players/[playerId]/player.json` | all 7 types | 404 when player not in tournament |
| `schedule.json` | all 7 types | |
| `info.json` | all 7 types | |
| `tournament.json` | all 7 types | full bundle; bracket XOR crosstable by type |

All responses: `Content-Type: application/json`, `Content-Disposition:
attachment; filename="<slug>-<section>[-r<n>].json"`, `Cache-Control:
no-store`, wrapped in the `openpairing-tournament-json` v1 envelope.

## Test matrix (every cell a checkbox)

Roles: anonymous + ARBITER (owner) — the surface is public, so the menu must be
identical for both; ADMIN/SUPER_ADMIN inherit anonymous behavior here.

Viewports: 375 / 768 / 1280 px.

Locales: spot-check DE + EN (source bundles) + `ar` (RTL) + `zh` (CJK); the
other 27 are covered by the i18n key-parity test.

### Export menu visibility & links (per tab)

- [ ] Standings tab → menu shows **This view (JSON)** → `standings.json` + **Full tournament (JSON)**
- [ ] Pairings tab → This view → `pairings.json`
- [ ] Crosstable tab → This view → `crosstable.json`
- [ ] Players tab → This view → `players.json`
- [ ] Player detail page → This view → `players/<id>/player.json`
- [ ] Bracket tab (KO) → This view → `bracket.json`
- [ ] Games / Activity / Photos / Portal / Register → **This view hidden**, only Full tournament shown
- [ ] Menu present + identical for anonymous and arbiter
- [ ] `print:hidden` — menu absent in print preview

### Download behavior (one tournament per family: Swiss, RR, WAM, a team type, KO)

- [ ] Each menu item downloads a file named `<slug>-<section>[-r<n>].json`
- [ ] File opens as valid JSON with `format`/`version`/`section`/`tournament`/`data`
- [ ] `standings.json?round=2` → file named `…-standings-r2.json`, data scoped to round 2
- [ ] `bracket.json` on a Swiss tournament → HTTP 404
- [ ] `crosstable.json` on a KO tournament → HTTP 404
- [ ] `players/<bogus>/player.json` → HTTP 404
- [ ] `tournament.json` (KO) contains `bracket`, not `crosstable`; (non-KO) contains `crosstable`, not `bracket`
- [ ] Grouped round-robin stage (GROUPS_TO_KO in its group phase): `standings.json` and `crosstable.json` answer `variant: "grouped"` with `groups[]` in group order (`label`, `rows`); an ungrouped tournament's file has exactly the fields it had before

### a11y

- [ ] `@axe-core/playwright`: zero WCAG 2 A/AA violations with the menu open
- [ ] Trigger reachable by keyboard; menu opens on Enter/Space; arrow-key navigation; Esc closes
- [ ] `focus-visible` ring on trigger and items
- [ ] Download icon `aria-hidden`; trigger has an accessible name (the Export label)

### i18n

- [ ] `publicExport` keys render in DE + EN; no hardcoded strings
- [ ] Menu layout intact in RTL (`ar`) and CJK (`zh`)
- [ ] Key-parity vitest green across all 31 locales

## Automated coverage

- `src/lib/export/__tests__/public-json.test.ts` — builders, envelope, bundle type-switch (all 7 types)
- `src/app/api/public/tournaments/[slugOrId]/__tests__/json-routes.test.ts` — headers, envelope, params, 404s
- `src/components/public/__tests__/public-export-menu.test.ts` — section → href mapping
- `src/i18n/__tests__/translations.test.ts` — locale parity
