# Plan: Round-1 draw without ratings (unrated lottery)

## Context

User feedback (DE): *"Im Schweizer System gibt es in Runde 1 normalerweise einen
Zwang zur Eintragung einer Wertungszahl sowie die Sortierung der Spieler. Es
sollte möglich sein, mit dicker Warnung den Zwang aufzuheben und einfach zu
losen. Kein Random alle Spieler gegen spielfrei."*

Under the default `unratedHandling = ESTIMATE_REQUIRED` policy,
`validatePairingInput` (`src/lib/pairing/preflight-validation.ts`) blocks
**every** round with HTTP 400 while any participant has rating 0. The client
showed only a toast — a dead end for club / school events that have no ratings
at all. Lifting the block required three unrelated steps the arbiter had to
know about (switch the policy in the tournament form, "Zufällig mischen" in the
player table, "Trotzdem fortfahren" in the sort-warning dialog).

> **Update:** the HTTP 400 above is now the explained 409 block `NO_RATING_FOR_DISPLAY` (`BLANKET_DEFAULT_NOT_CONFIGURED`; `src/lib/blocks/definitions.ts`), the lottery its `drawUnratedLottery` way out in round 1 — "pair the rest" and the regenerate of round 1 answer it too (Altbach F-A4).

Two other policies already exist (`SORT_TO_END`, `BLANKET_DEFAULT`, see
`docs/plans/unrated-player-handling.md`) — the gap was discoverability and the
missing one-click path from the round-1 button.

## Outcome

Clicking **Generate round 1** on a SWISS or SWISS_TEAM tournament whose
preflight fails with `NO_RATING_FOR_DISPLAY` opens `UnratedLotteryDialog`
(amber, strong warning, Cancel / "Trotzdem auslosen"). Confirming makes ONE
server call, `POST /api/tournaments/[id]/rounds?unratedLottery=1`, which:

1. reassigns `startingRank` at random — `Player.startingRank` for SWISS,
   `Team.startingRank` for SWISS_TEAM (`src/lib/shuffle.ts`, every row, inactive
   included, same as `players/resort`);
2. switches the tournament's `unratedHandling` to `SORT_TO_END`, so the
   preflight accepts rating 0 in this and every later round;
3. writes one `STARTING_RANK_REGENERATED` audit row with
   `meta.reason = "unrated-lottery"` (`kind`, `unratedCount`, `ranks`,
   `unratedHandling.before/after`);
4. generates round 1 **normally** through the engine. Random pairing numbers →
   bbpPairings / JaVaFo pair top half vs bottom half as usual: a regular Swiss
   round 1, at most one bye for an odd field. Not random boards, never
   "everyone vs bye".

Steps 1–3 run in one transaction (`applyUnratedLottery`,
`src/lib/pairing/round-generation/unrated-lottery.ts`), AFTER the
`PAIRING_GENERATION` auto-backup and BEFORE the generator loads its roster, so
restoring that backup reverts the draw and the policy switch together.

## API contract

`POST /api/tournaments/[id]/rounds?unratedLottery=1`

- Implies `force=1` (the shuffled list would otherwise trip the pre-R1
  `PARTICIPANTS_NOT_SORTED` 409).
- Guards, checked in the prelude before the backup:
  - stage system not SWISS / SWISS_TEAM, or `nextRoundNumber !== 1`, or
    `unratedHandling !== "ESTIMATE_REQUIRED"` → **400**
    `{ code: "UNRATED_LOTTERY_NOT_APPLICABLE", error }`
    (`tournamentApi.unratedLotteryNotApplicable`);
  - `fideMode === "ACTIVE"` → **409** `{ code: "FIDE_MODE_LOCKED", error }`.
    FIDE C.04.2 §2.1 requires an estimated rating per player; a random seed is
    the opposite. No break-glass on this path — the arbiter revokes FIDE mode
    explicitly first. Checked inline, not via `assertFideModeAllows`, because
    the rounds route maps thrown `ApiError`s to 500.
  - no unrated participant (helper returns `applied: false`) → **400**
    `UNRATED_LOTTERY_NOT_APPLICABLE`, nothing written.
- Success: the usual **201** round payload.

The preflight 400 now carries `code`, `count` and `affectedNames` next to the
localized `error` / `details` (`formatPreflightError`), so the client keys the
dialog off `code === "NO_RATING_FOR_DISPLAY"` and never off text.
`BLANKET_DEFAULT_NOT_CONFIGURED` keeps the plain toast (it is a settings
mistake, not a missing-ratings situation).

"Unrated" means the same thing the preflight checks: for players
`effectiveRating(...) <= 0` for the tournament's `sortingDisplay` (frozen
`*AtStart` preferred); for teams an average of 0 over boards 1..`boardCount`
(`teamsToPairingInput`). A rated team with unrated members is not unrated.

## Client

- `src/components/pairing/unrated-lottery-dialog.tsx` — AlertDialog modelled
  on `sort-warning-dialog.tsx`; players / teams plural copy, the server's
  `details` lines (affected names), four consequence bullets in an amber
  `role="alert"` box, amber confirm button.
- `pairings-view.tsx` (`handleGenerateRound`) and `team-pairings-view.tsx`
  (`handleGenerate`) take `{ unratedLottery?: boolean }`, build the query with
  `URLSearchParams`, and on `400 + NO_RATING_FOR_DISPLAY` before round 1 open
  the dialog instead of the toast. The 409 sort-warning block stays first
  (`sort-warning-no-toast.test.ts` slices from it to the next `return;`).
  Success with the flag → `toast.success(pairing.unratedLotteryApplied)`.
- The client's "before round 1" gate is UX only; the server guard is
  authoritative (a mid-tournament `NO_RATING` 400 keeps the plain toast).

## Seven-types sweep

Only SWISS and SWISS_TEAM. The other five are refused by the prelude guard:

| Type | Why excluded |
|---|---|
| ROUND_ROBIN, RR_TEAM | Berger schedule derives from the seed; `rrSortOrder: "random"` already exists and there is no rating preflight. |
| WAM | Group assignment already has a random option. |
| KNOCKOUT, KNOCKOUT_TEAM | `koSeedingMethod: RANDOM` already exists; brackets are not rating-preflighted. |

Multi-stage pipelines: dispatch is on `stageSystem`, and the flag only applies
at tournament-wide round 1, so a later Swiss stage is not affected.

## i18n

`pairing.unratedLottery*` (title, players/teams count, four consequences,
confirm, applied) and `tournamentApi.unratedLotteryNotApplicable`, authored in
`de` + `en` and hand-translated into the other 29 bundles (argostranslate was
not available in the implementation environment; the parity + placeholder test
passes).

## Tests

- `src/lib/pairing/round-generation/__tests__/unrated-lottery.test.ts` — pure
  helpers (`isTeamUnrated`, `assignShuffledRanks`) and `applyUnratedLottery`
  for both kinds against a mocked Prisma client.
- `src/app/api/tournaments/[id]/rounds/__tests__/unrated-lottery.test.ts` —
  guards, no-op without the flag, SWISS happy path (backup before the first
  rank write, permutation, policy switch, audit, generator sees SORT_TO_END).
- `src/lib/pairing/__tests__/preflight-validation.test.ts` — structured fields.
- `src/components/pairing/__tests__/unrated-lottery-dialog.test.tsx`,
  `unrated-lottery-no-toast.test.ts`.
- `e2e/tests/api/arbiter-round/unrated-lottery.spec.ts` — SWISS mixed field,
  all-unrated field (bbpPairings with rating 0 across the board), SWISS_TEAM,
  non-Swiss refusal, round 2 without the flag.

## Open points (not in this change)

- `players/resort` `mode: "RANDOM"` does not check FIDE mode today; the lottery
  does. Inconsistent, to be aligned separately.
- The tournament form shows `SORT_TO_END` only after a reload; the pairings
  page holds no `unratedHandling` prop, so there is no stale-state bug — the
  success toast is the immediate signal.
- The `SORT_TO_END` label promises that rating-based tiebreaks are dropped;
  the standings calculator does not currently read the policy. Tracked in
  `docs/plans/unrated-player-handling.md`; the dialog copy deliberately does
  not repeat that promise.
