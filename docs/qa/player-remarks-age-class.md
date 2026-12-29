# QA — player remarks and age classes

Feature: two remarks per player (`Player.publicRemark`, `Player.staffRemark`)
and the age-class column computed from `Tournament.ageGroups` +
`Tournament.cutoffDate`. Plan:
`docs/plans/jonas-swt-overwrite-remarks-age-class.md`, Phase B.

Surfaces:

- dashboard players page: `PlayerTable` (columns "Age class", "Public
  remark", "Internal remark"; the column choice persisted per tournament in
  localStorage) and the player form (two textareas, max 500)
- tournament settings, general tab: the age-class chip picker
  (`form/age-classes-field.tsx`) and the cutoff date
- public players page (remark column only when a player has one), public
  player page (`PlayerDetailView`), `players.json`
- start lists (starting rank, alphabetical): optional "Age class" and
  "Remark" columns, print and Excel

Who sees the staff remark: owner, collaborators (FULL / OPERATIONS),
admins. Never READ_ONLY foreign arbiters, players, the public, the public
audit log.

## Matrix

Viewports: 375 / 768 / 1280. Locales: DE + EN (hand-authored), AR (RTL),
ZH (CJK); the other 27 are key-parity translations covered by the parity test.

- [ ] ARBITER (own) × players page × 375 / 768 / 1280 × DE
- [ ] ARBITER (own) × players page × 1280 × EN / AR / ZH
- [ ] ARBITER (not owner, READ_ONLY) × players page × 1280 × DE: no
      "Internal remark" in the column picker, public remark visible
- [ ] collaborator FULL / OPERATIONS × players page × 1280 × DE: both remarks
- [ ] ADMIN / SUPER_ADMIN × players page × 1280 × DE: both remarks
- [ ] ARBITER (own) × player form × 375 / 1280 × DE / AR
- [ ] ARBITER (own) × settings general tab × 375 / 768 / 1280 × DE / AR
- [ ] anonymous × public players page × 375 / 1280 × DE / ZH
- [ ] anonymous × public player page × 1280 × DE
- [ ] PLAYER (claimed profile) × public pages × 1280 × DE: no staff remark
- [ ] ARBITER (own) × start lists print + Excel × DE: optional columns

## Checks

- [x] i18n parity: `src/i18n/__tests__/translations.test.ts` green, new keys
      in all 31 bundles
- [x] no hardcoded strings: labels, hints, aria-labels via `t()`
- [x] read-only table builds no staff-remark column
      (`player-table-remarks-age-class.test.tsx`)
- [ ] axe pass on players page, settings general tab, public players page
- [ ] chip picker: keyboard (Tab to a chip, Space toggles, `aria-pressed`),
      Enter in the free entry adds instead of submitting the form
- [ ] long remark (500 chars): table cell is cut with an ellipsis and the
      full text on hover; public table wraps without horizontal scroll at 375
- [ ] column choice survives a reload and is per tournament; private mode /
      blocked storage still renders the defaults
