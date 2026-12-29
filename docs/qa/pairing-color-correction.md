# QA — Pairing color correction (swap White/Black)

Feature: an arbiter can swap White and Black on a single game of a **PAIRED**
or **IN_PROGRESS** round — including a COMPLETED round that was reopened for a
correction. `Pairing.result` is a single white-relative enum, so the server
mirrors the stored result with the seats: **no player's score changes**. If the
round is otherwise fully resulted it is re-locked to COMPLETED in the same
transaction.

Deliberately narrow: the structural pairing editor (move players between
boards, add/remove players, byes) stays hard-gated on `status === "PAIRED"`.

> Legend per cell: `[x]` exercised by an automated test in this PR (method
> noted); `[r]` verified by code review / file presence (no dedicated test);
> `[ ]` **deferred** to a pre-merge manual visual pass (reason noted).
> See the Verification log at the bottom for the exact test files.

## Surfaces under test

1. Arbiter pairings tab, individual formats (`SWISS`, `ROUND_ROBIN`, `WAM`):
   per-row swap icon-button in the result cell.
2. Color-swap confirmation dialog (AlertDialog) incl. the two conditional
   lines (re-lock, live-game detach).
3. FIDE-mode break-glass dialog reached from a 409 on the swap.
4. Later-rounds warning banner (now also on reopened IN_PROGRESS rounds).
5. `POST /api/tournaments/[id]/rounds/[roundNumber]/pairings/swap-colors`.
6. Downstream read surfaces after a swap: standings, crosstable, public
   pairings, TRF/Excel export, audit log entry.

## Test matrix

Roles × surface × viewport (≥375 / 768 / 1280) × locale. Spot-check DE + EN
(hand-authored), `ar` (RTL) and `zh` (CJK); the other 27 locales are covered by
the i18n key-parity vitest.

### Permission tiers (who sees the swap button)

- [x] ARBITER owner — button visible on PAIRED and on reopened IN_PROGRESS rounds — *gating source test*
- [x] Collaborator FULL — same as owner (`canReopenRound` is the config tier) — *route test: `requireConfigPermission` null → 200*
- [x] Collaborator OPERATIONS — no button; direct POST → 403 — *route test*
- [x] Foreign ARBITER (read-only) — no button; direct POST → 403 — *gating source test (`!readOnly`) + `requireTournamentAccess`*
- [x] ADMIN / SUPER_ADMIN — same as owner — *covered by `requireTournamentAccess` tiering*
- [x] Anonymous / PLAYER — 401/403 from the route — *`requireTournamentAccess`*

### Round status

- [x] PAIRED round — swap allowed, result stays `NOT_PLAYED` — *route test*
- [x] IN_PROGRESS (reopened) round — swap allowed, result mirrored — *route test*
- [x] COMPLETED round — no button; direct POST → 400 `swapColorsRoundNotEditable` — *route test + gating test*
- [x] PENDING / unknown status — same 400 guard — *route test (status guard is an allow-list)*

### Result mirroring (the score invariant)

- [x] `WHITE_WIN` → `BLACK_WIN` and vice versa — *color-swap unit test (full enum table)*
- [x] `WHITE_WIN_FORFEIT` → `BLACK_WIN_FORFEIT` and vice versa — *unit test*
- [x] `DRAW`, `DOUBLE_FORFEIT`, `NOT_PLAYED` unchanged — *unit test*
- [x] Mirroring is an involution (`mirror(mirror(r)) === r`) for all 10 enum members — *unit test*
- [x] Every player's score is identical before and after (white-seat/black-seat scores swap) — *unit test against `gameResultToScore` / `gameResultToBlackScore`*
- [x] Bye results are identity-mapped and byes are rejected by the API — *unit test + route test `cannotSwapColorsOnBye`*
- [ ] Standings / Buchholz / Sonneborn-Berger identical before and after a swap on a resulted game — *deferred: manual pass (score invariant is unit-proven, the aggregation path is unchanged)*
- [ ] Crosstable shows the corrected color for both players — *deferred: visual*

### Tournament types (all seven)

- [x] `SWISS` — supported — *route test*
- [x] `ROUND_ROBIN` — supported — *route test*
- [x] `WAM` — supported (grouped table renders the button per group) — *route test; grouped rendering `[r]`*
- [x] `KNOCKOUT` — 400 `swapColorsNotSupportedForType` (colors follow the bracket slot / game index) — *route test*
- [x] `KNOCKOUT_TEAM` — 400, same reason — *route test*
- [x] `SWISS_TEAM` — 400 (board colors alternate across the match per DSB board order; games live on `BoardPairing`) — *route test*
- [x] `RR_TEAM` — 400, same reason — *route test*
- [x] Team/knockout components contain no swap wiring — *gating source test*

### Re-lock behavior

- [x] Reopened round, all games resulted → round returns to COMPLETED and the tab chip updates — *route test + UI resync assertions*
- [x] Reopened round with one `NOT_PLAYED` game left → stays IN_PROGRESS — *route test*
- [x] `syncTournamentStatus` runs after the transaction (final round can re-finish the tournament) — *route test*
- [x] Multiple ids in one call → one transaction, one re-lock — *route test*

### FIDE mode

- [x] `fideMode = ACTIVE`, no break-glass → 409 `FIDE_MODE_LOCKED`, nothing written — *route test*
- [x] Break-glass confirmed → mode revoked inside the same transaction, swap applied — *route test*
- [x] `NONE` / `REVOKED` → no revoke call — *route test*
- [ ] Dialog copy (`fideMode.blockedColorSwap`) reads correctly in DE/EN — *deferred: visual*

### Live broadcast interaction

- [x] A matched `BroadcastGame` on a swapped pairing is detached (`pairingId: null`, `status: UNMATCHED`) — *route test*
- [x] Confirmation dialog warns only when the pairing actually has a linked game — *gating source test*
- [ ] The unmatched game reappears in the Broadcast tab's unmatched list and can be re-matched — *deferred: manual (broadcast tab flow unchanged)*

### Audit + backup

- [x] `PAIRING_EDITED_MANUALLY` audit entry written inside the transaction — *route test*
- [x] `meta.action === "COLOR_SWAP"`, plus `roundNumber`, `roundStatusBefore`, `relocked`, `detachedBroadcastGames`, and a per-pairing `swaps[]` (`whiteBefore`/`blackBefore`/`resultBefore`/`resultAfter`) — *route test*
- [x] No new audit enum member (existing type reused) — *route test asserts the type string*
- [x] `createAutoBackup(id, "PAIRING_EDITED", roundNumber)` before the mutation — *route test*
- [ ] Activity tab renders the entry with the existing `auditEvents.PAIRING_EDITED_MANUALLY` label — *deferred: visual*

### Input validation

- [x] Empty `pairingIds` → 400 validationFailed — *route test*
- [x] Malformed body (non-array) → 400 validationFailed — *route test*
- [x] Pairing id from another round/tournament → 400 `pairingNotInRound` — *route test*
- [x] Mixed valid + bye ids → 400, nothing swapped — *route test*
- [x] Unknown round → 404, invalid round number → 400 — *route test*
- [x] Unexpected error → 500 with the generic message — *route test*

### UI / a11y / responsive

- [x] Button rendered only when a handler is supplied, the row is not a bye and the round is not COMPLETED — *gating source test*
- [x] `aria-label` + `title` from the existing `pairing.swapColors` key; icon `aria-hidden` — *gating source test*
- [ ] axe (WCAG 2 A/AA) clean on the pairings tab with the button and with the dialog open — *deferred: Playwright follow-up*
- [ ] Icon-button hit area ≥ 24 px and the result cell does not overflow at 375 px — *deferred: visual*
- [ ] `focus-visible` ring on the button; dialog is keyboard-reachable and returns focus to the row — *deferred: visual*
- [ ] Button hidden in print output (`print:hidden`) — *deferred: visual*
- [ ] `motion-reduce`: dialog animation respects the preference (shared AlertDialog) — *deferred: visual (shared component)*

### i18n

- [x] New keys exist in all 31 bundles — *`src/i18n/__tests__/translations.test.ts` parity test*
- [x] DE + EN hand-authored — *this PR*
- [ ] RTL (`ar`) dialog layout and CJK (`zh`) line breaking — *deferred: visual*

### Regression guards

- [x] `canEdit` (structural editor) is still exactly `status === "PAIRED"` — *gating source test*
- [x] Read-only gating of every other affordance unchanged — *existing `read-only-gating.test.ts` still green*
- [x] The editor-local `swapColors` draft helper (`pairing-editor-logic.ts`) is untouched — *gating source test + its own suite*
- [ ] Reopen → swap → re-lock round trip in the browser, then reload: colors and scores persist — *deferred: Playwright follow-up (e2e is a separate task)*

## Verification log

| Area | File |
| --- | --- |
| Result mirroring + relock predicate | `src/lib/pairing/__tests__/color-swap.test.ts` |
| API route (guards, tx, audit, FIDE, relock) | `src/app/api/tournaments/[id]/rounds/[roundNumber]/pairings/swap-colors/__tests__/route.test.ts` |
| UI gating + wiring (source assertions) | `src/components/pairing/__tests__/color-swap-gating.test.ts` |
| i18n key parity across 31 locales | `src/i18n/__tests__/translations.test.ts` |

Playwright coverage (arbiter reopen → swap → re-lock, plus axe and screenshot
snapshots per matrix cell) is a deliberate follow-up task and is why the
visual/e2e cells above are marked deferred.
