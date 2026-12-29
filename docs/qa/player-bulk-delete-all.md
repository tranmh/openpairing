# QA checklist — "Alle löschen" bulk action (delete all players)

Change under test:

- New destructive item **"Alle löschen" / "Delete all"** in the player-table
  Massenaktionen (bulk-actions) dropdown, separated from activate/deactivate by
  a divider and rendered in the error colour with a trash icon.
- Item is shown **only pre-rounds** (`!hasRounds`), mirroring the single-player
  delete which is hidden once rounds exist.
- Selecting it opens the shared bulk-confirm `AlertDialog` with a destructive
  (red) confirm button, title "Alle Spieler löschen?" and a description naming
  the player count. Cancel/confirm are disabled while the request is in flight.
- Deletes **every** player in the tournament (ignores the active group/category
  filter — consistent with activate/deactivate-all). Success toast reports the
  deleted count; refreshes the table.
- API: `DELETE /api/tournaments/[id]/players` — `requireTournamentAccess`,
  atomic pairings guard (409 `cannotDeleteAllPlayersWithPairings` if any pairing
  references the tournament), `PLAYER_BULK_REMOVED` audit row with `{ count }`,
  `{ count }` response.
- Schema: additive `AuditEventType.PLAYER_BULK_REMOVED` enum value
  (migration `20260618175326_add_player_bulk_removed_audit_event`).

Automated coverage:

- Route unit tests `src/app/api/tournaments/[id]/players/__tests__/bulk-delete.test.ts`
  (happy path, tournament-id scoping, empty tournament, audit row written/not
  written, pairings-guard 409, pairing-count scoped via round relation,
  401/403/404 auth gates, 500 on transaction failure).
- Audit registry completeness test (`registry.test.ts`) covers the new enum value.
- i18n key-parity vitest (`translations.test.ts`) covers the 6 new keys across all
  31 locales (placeholders, no-empty, string-only, not-copied-from-en).

## Matrix (role × viewport × locale) — player tab, tournament setup phase

Functional behaviour is covered by the route + parity vitests above. The cells
below are the manual UI spot-checks still to run against a seeded tournament.

### ARBITER / ADMIN (owner) — `!hasRounds`

- [ ] Dropdown shows "Alle löschen" below a separator, red text + trash icon — DE
- [ ] Confirm dialog: title, count-aware description, red confirm button — DE + EN
- [ ] Confirm deletes all players; success toast with count; table empties — DE
- [ ] Cancel leaves players intact; dialog dismissible via Esc / overlay
- [ ] Buttons disabled while request in flight (no double-submit)
- [ ] 375 / 768 / 1280 px: dropdown + dialog layout (no overflow) — screenshots ×3
- [ ] FR / RO visual spot-check (keys guaranteed by parity vitest)

### After R1 generated (`hasRounds`)

- [ ] "Alle löschen" item is **absent**; activate/deactivate-all still present
- [ ] Direct `DELETE` API call returns 409 (pairings guard) — covered by route test

### Foreign ARBITER (read-only) / anonymous

- [ ] Bulk-actions dropdown not rendered (`readOnly` hides the whole toolbar group)
- [ ] `DELETE` API rejected 403 / 401 — covered by route test

## a11y

- [ ] axe: zero WCAG 2 A/AA violations on the player tab with the dialog open
- [ ] Red confirm button + red menu item meet ≥ 4.5:1 contrast (destructive token)
- [ ] `focus-visible` on the menu item and dialog buttons; keyboard-operable

## Migration impact

`ALTER TYPE "AuditEventType" ADD VALUE 'PLAYER_BULK_REMOVED'`. Additive only — no
rows touched, no columns changed, all existing audit data preserved. Lock: brief
`ACCESS EXCLUSIVE` on the enum type, sub-millisecond. Rollback: forward-fix only
(Postgres cannot drop an enum value); harmless if unused.
