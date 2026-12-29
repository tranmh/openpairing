# QA — Pair the remaining players automatically (Swiss)

Arbiter report: *"In Swiss-Chess kann ich erst einige manuelle Paarungen
erstellen und dann auf automatisch fortsetzen klicken. Das wäre auch schön!"*

Feature: in the manual pairing editor of a PAIRED Swiss round, the button
**"Rest automatisch paaren" / "Pair remaining automatically"** keeps every
board the arbiter already paired by hand and lets the pairing engine
(bbpPairings / JaVaFo) pair everyone else.

Data path: `POST /api/tournaments/[id]/rounds/[n]/regenerate` with body
`{ "keepPaired": true }` (`regenerateRoundSchema`; empty body = the old full
regenerate). Selection is pure (`src/lib/pairing/keep-paired.ts`:
`selectKeepPaired`, `assembleKeepPairedBoards`); the write lives in
`src/lib/pairing/keep-paired-regenerate.ts`; engine input is
shared with normal generation (`round-generation/swiss-engine-run.ts`).

Rules:

- **Kept**: every board with both seats filled; single-seat rows of players
  with a round exclusion (requested bye — AUTO / APPROVED / PENDING; PENDING
  is approved by the call, like the full regenerate).
- **Paired by the engine**: every other active player (on a bye row or not in
  the round at all). Kept players reach the engine as inactive (TRF "Z"), so
  their history still shapes score groups. Forbidden pairs, club protection
  (+ score-threshold releases), acceleration, initial colour and the subgroup
  preference apply to the remainder. Odd remainder → one pairing-allocated bye.
- **Boards**: kept + new games renumbered together with the standard display
  order (leading score, starting rank), then the engine bye, then requested
  byes. Kept rows stay `isManual: true`; engine rows `isManual: false`.
- **Refused (400, i18n)**: tournament type other than `SWISS`
  (`keepPairedSwissOnly`), round not PAIRED (`regenerateOnlyWhenPaired`), a
  game result on any full board (`keepPairedResultsEntered`), fewer than 2
  players to pair (`keepPairedTooFew`), bad body (`validationFailed`). Engine
  failure → 400 with the engine message; nothing written.
- Auto-backup (`PAIRING_REGENERATED`), audit `ROUND_REGENERATED` with
  `meta.mode = "swiss-keep-paired"`, `kept`, `paired`; pairings-published
  notification.
- FIDE mode: no extra gate — the hand boards were saved through the
  FIDE-locked PATCH (break-glass); the remainder is a plain C.04 engine run
  (subgroup pass skipped while FIDE mode is ACTIVE).

UI: unsaved edits are saved first through the normal save path (rematch
confirm, FIDE break-glass); cancelling or a failed save aborts. The editor
stays open and reloads the round (incl. points before the round). Disabled
with a tooltip when fewer than 2 players sit alone on a row.

> Legend: `[x]` automated test in this PR (method noted); `[r]` verified by
> code review; `[ ]` **deferred** to a pre-merge manual / Playwright pass.

## Test matrix

Viewports ≥375 / 768 / 1280; spot-check DE + EN, `ar` (RTL), `zh` (CJK).

### Roles

- [r] ARBITER owner / FULL + OPERATIONS collaborators, ADMIN, SUPER_ADMIN — `requireTournamentAccess` (same as full regenerate)
- [r] Foreign ARBITER (read-only) — no edit mode, so no button; API 403
- [r] Anonymous / PLAYER — no dashboard access

### Tournament types (all seven)

- [x] `SWISS` — supported — *route test + e2e api spec*
- [x] `ROUND_ROBIN`, `RR_TEAM` — 400 (fixed Berger tables); button hidden — *route test + `canPairRemainingType` unit test + e2e (RR)*
- [x] `KNOCKOUT`, `KNOCKOUT_TEAM` — 400 (bracket slots) — *route test*
- [x] `WAM` — 400 (round-robin groups generated at once, no Swiss path) — *route test*
- [x] `SWISS_TEAM` — 400 (product decision: individual only) — *route test*

### Behaviour

- [x] Hand boards unchanged (same row id, seats, `isManual`), everyone exactly once, even remainder → no bye — *route test + e2e (8 players)*
- [x] Odd remainder → exactly one engine bye on the last board — *e2e (7 players)*
- [x] Requested byes kept, excluded players never paired; excluded player without a row gets a requested bye — *unit + route test*
- [x] Withdrawn player's bye row dropped; active players missing from the round are paired — *unit test*
- [x] Placeholder bye result on a hand board reset to `NOT_PLAYED` — *route test (keepPaired) + PATCH test (editor save)*
- [x] Game result on a full board / < 2 unpaired / bad body → 400, nothing written — *route test + e2e*
- [x] Engine failure → 400, no backup, no transaction — *route test*
- [x] Board order: kept + engine games by leading score then starting rank, then bye, then requested byes — *unit test*
- [x] Empty body keeps the full regenerate; full regenerate now uses atStart ratings + unrated policy (RISK-028) — *route tests*
- [x] MCP `regenerate_round` forwards `keepPaired` — *MCP tool test*

### UI

- [x] Button only for `SWISS`, in edit mode of a PAIRED round; disabled with tooltip when < 2 unpaired — *source-scan + unit test*
- [x] POSTs `{ keepPaired: true }`; reuses the one save path (no second PATCH) — *source-scan test*
- [r] Unsaved edits: save first; rematch dialog / FIDE break-glass confirm continue, cancel or save error aborts
- [r] Success → toast, editor stays open with the reloaded round + points before the round
- [r] Failure → error toast with "boards left unchanged" hint; editor unchanged
- [ ] Toolbar wraps at 375 px without overflow — *deferred: visual*
- [ ] RTL (`ar`) toolbar order — *deferred: visual*
- [ ] axe (WCAG 2 A/AA) clean in edit mode — *deferred: Playwright follow-up*

### i18n / help

- [x] `pairing.pairRemaining*`, `arbiterHelp.pairings.pairRemaining`, `tournamentApi.keepPaired*` in all 31 bundles — *`src/i18n/__tests__/translations.test.ts`*
- [x] Help page item "Rest automatisch paaren" in all 31 help contents — *`src/app/help/__tests__/content-parity.test.ts`*

## Verification log

| Area | File |
| --- | --- |
| Selection + board assembly | `src/lib/pairing/__tests__/keep-paired.test.ts` |
| Body schema | `src/lib/validations/__tests__/regenerate-round.test.ts` |
| Route | `src/app/api/tournaments/[id]/rounds/[roundNumber]/regenerate/__tests__/keep-paired.test.ts` |
| Editor save (bye → game) | `src/app/api/tournaments/[id]/rounds/[roundNumber]/pairings/__tests__/manual-edit-edges.test.ts` |
| UI helpers + wiring | `src/components/pairing/__tests__/pair-remaining.test.ts` |
| MCP | `src/lib/mcp/__tests__/tools/rounds.test.ts` |
| End-to-end (not run in this PR) | `e2e/tests/api/arbiter-round/pair-remaining-automatically.spec.ts` |
