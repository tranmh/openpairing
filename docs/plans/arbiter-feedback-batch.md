# Arbiter feedback: 1 bug fix + DWZ fix + 4 features

## Context

A tournament arbiter stress-tested OpenPairing2 and filed six items. Each was validated against the
code. This plan fixes the two real bugs (#1 tiebreak-save, #4 DWZ) and implements the four selected
features (#0 normal acceleration, #2 pairing display order, #3 result correction, #5 two new
tiebreaks).

**Method: strict TDD for every workstream — write the failing test (RED), confirm it fails for the
right reason, then implement the minimum to pass (GREEN), then refactor.**

## Validation results

| # | Report | Verdict | Root cause |
|---|--------|---------|-----------|
| 1 | "Feinwertung speichern" → 400 even with no changes | **Real bug** | DB returns `parameters: null` for paramless tiebreaks; schema `z.record(...).optional()` accepts `undefined` but **rejects `null`** → default config fails on save. `src/lib/validations/tiebreak.ts:6` |
| 4 | DWZ shows `1530 → 2031 (+501)` | **Real bug** | `ratingNationalAtStart` is `Int?`, no default; `start ?? live` only falls back on null/undefined, **not `0`**. A player whose start froze at `0` but later got a real DWZ takes the **unrated path** → bogus ~2031 first-DWZ performance. |
| 0 | Need "normal" acceleration, not Baku | **Real gap** | Only `"BAKU"` wired. `accelerationType` is a free string column → no migration. |
| 2 | Pairing display order missing | **Real gap** | Board numbers assigned in raw engine order (`rounds/route.ts` ~L2788); no rule puts leaders on board 1. |
| 3 | Can't correct an earlier round's result | **Real gap** | `COMPLETED` hard-locks results (API 400 at `[roundNumber]/route.ts:157`; UI `disabled` at `pairings-view.tsx:225`). |
| 5 | Missing "Buchholzsumme" + "avg rating-performance of opponents" | **Real gap** | Neither sum-of-opponents'-Buchholz nor avg-of-opponents'-performance exists. |

**No Prisma migration needed.** #0 uses the existing string column; #5 reuses already-present unused
enum values `SUM_BUCHHOLZ_VARIABLE` and `AVG_RECURSIVE_PERFORMANCE`.

---

## WS1 — Fix tiebreak save (#1)  *[tiny]*
- **RED:** `src/lib/validations/__tests__/tiebreak.test.ts` — assert `tiebreakConfigPutSchema.parse({ tiebreaks: [{ type:"POINTS", priority:1, parameters:null }] })` succeeds. Fails today (throws ZodError).
- **GREEN:** `src/lib/validations/tiebreak.ts:6` → `parameters: z.record(z.string(), z.unknown()).nullish()`. Route already does `item.parameters ?? undefined`, so DB write unaffected.

## WS2 — Fix DWZ start-rating fallback (#4)  *[small]*
- **RED:**
  - `src/lib/pairing/__tests__/rating-snapshot.test.ts` — new helper `resolveStartRating`: `(0,1530)→1530`, `(null,1530)→1530`, `(1400,1530)→1400`, `(0,0)→0`. Fails (helper doesn't exist).
  - `src/lib/dwz/__tests__/` — `computeDwzSnapshot` fed via resolved rating for start=0/live=1530 + 2 wins must yield `isFirstDwz===false` and a sane `delta` (≪ +200), not a ~+501/2031 performance.
- **GREEN:**
  - Add `resolveStartRating(start: number|null, live: number)` = `start && start > 0 ? start : live` to `src/lib/pairing/rating-snapshot.ts`.
  - Apply for player + opponents in `src/lib/dwz/loader.ts:77,109,138` and `src/lib/tiebreak/calculator.ts:220,212`.

## WS3 — Two new tiebreaks (#5)  *[medium]*  (reuse existing calc fns)
- **RED:** `src/lib/tiebreak/__tests__/` on a fixed small bracket:
  - Buchholz-sum = Σ opponents' raw Buchholz (hand-computed); no opponents → 0; forfeits excluded.
  - Avg-opponent-performance = mean of opponents' performance ratings (hand-computed); no opponents → 0.
  - Both currently unregistered → `tiebreakRegistry[type]` undefined ⇒ tests fail.
- **GREEN:**
  - `calculateBuchholzSum` in `buchholz.ts` reusing `calculateBuchholz(ctx, oppId, {})`; register as `SUM_BUCHHOLZ_VARIABLE`.
  - `calculateAvgOpponentPerformance` (single-level) reusing `calculatePerformance(ctx, oppId)`; register as `AVG_RECURSIVE_PERFORMANCE`.
  - Wire into `registry.ts`, `TIER1_TIEBREAK_TYPES`, `TIEBREAK_LABELS`, `TIEBREAK_ABBREVIATIONS`; add the perf one to `RATING_BASED_TIEBREAKS`.
  - i18n descriptions in `messages/{de,en}.json` (DE "Buchholz-Summe", "Ø Leistung der Gegner").
  - Verify existing `RATING_AVG_OPPONENTS` shows in config UI (it's already in TIER1).

## WS4 — Normal (classical) acceleration (#0)  *[medium]*
Algorithm: **top half gets +1 virtual game point in rounds 1–2** (classical/Haley).
- **RED:** `src/lib/pairing/__tests__/trf-writer.*test.ts` — `STANDARD` ⇒ `acceleratedRounds = [{firstPlayerId:1, lastPlayerId:floor(n/2), firstRound:1, lastRound:2, gamePoints:1, matchPoints:0}]`; `BAKU` unchanged; `NONE` ⇒ none. Fails (type rejects `"STANDARD"` / no branch).
- **GREEN:** `pairing/types.ts:19` (`"BAKU"|"STANDARD"`), `pairing-controls.ts:43` (handle STANDARD), `trf-writer.ts` `applyControls` (emit the entry), `tournament-form.tsx` ~L878 (3rd Select option), i18n `tournament.standardAcceleration` (DE "Normale Beschleunigung").

## WS5 — Pairing display order (#2)  *[medium]*
Board 1 = pairing with the highest-standing player. Sort key per pairing = (max of two players' pre-round points **desc**, then better starting rank **asc**); byes last; R1 ⇒ starting rank.
- **RED:** `src/lib/pairing/__tests__/board-order.test.ts` — new pure helper `orderPairingsForDisplay(pairings, scoreOf, rankOf)`: leading score group → board 1; ties by seed; byes last; team-match ordering analogue. Fails (helper missing).
- **GREEN:** add `src/lib/pairing/board-order.ts`; apply at board assignment in `rounds/route.ts` (~L2788 individual, ~L908 team match) reusing the cumulative-score map already built for the engine; fall back to starting rank.

## WS6 — Correct a completed round (#3, "Reopen + warn")  *[largest]*
- **RED:** `src/app/api/tournaments/[id]/rounds/[roundNumber]/__tests__/` — PATCH `{action:"reopen"}` on a COMPLETED round flips it to `IN_PROGRESS`; a subsequent result edit succeeds and re-completes; non-config role → 403; audit `ROUND_REOPENED` written. Fails (no reopen branch; COMPLETED guard rejects).
- **GREEN:**
  - PATCH in `[roundNumber]/route.ts` accepts `{action:"reopen"}` → `COMPLETED→IN_PROGRESS` (guard `requireConfigPermission`, audit `ROUND_REOPENED`), allowed even when later rounds exist. Existing auto-complete (~L388) re-locks once results are present again.
  - UI `pairings-view.tsx`: "Reopen round" button (config permission) when `COMPLETED`; after reopen, result controls (L225) editable; warning banner when this round < latest round ("Later rounds were paired from these results; re-check pairings"). No auto-repair of later pairings.
  - i18n `reopenRound`, `reopenRoundConfirm`, `laterRoundsAffectedWarning`.
  - Note: while reopened, standings/DWZ loaders (filter `status:"COMPLETED"`) transiently drop this round until it re-completes — acceptable during active editing.

---

## Migration impact
None. `accelerationType` is existing `String @default("NONE")`; the two tiebreaks reuse existing enum
values. No schema change, no lock, no backfill.

## Parallel execution on worktrees
Three independent tracks, each run by an agent on its **own isolated git worktree**, TDD throughout:
- **Track A (tiebreak/DWZ):** WS1 + WS2 + WS3.
- **Track B (pairing):** WS4 + WS5.
- **Track C (result correction):** WS6.

Route-file split is clean (`rounds/route.ts` ≠ `rounds/[roundNumber]/route.ts`). Only overlap is
`messages/{de,en}.json` (each track adds distinct keys) → trivial conflict resolved at integration.
After all three return, merge each branch into `worktree-freilos-scale-aware`, resolve the JSON keys,
then run the **full** suite + lint + build before reporting done.

## Verification
1. `npm test` (all new RED→GREEN pass), `npm run lint`, `npm run build`.
2. Manual (`npm run dev`): #1 save unchanged Feinwertung → ok; #4 1530-DWZ player shows realistic delta; #0 pick "Normale Beschleunigung" → top half accelerated; #2 board 1 = leaders; #3 reopen R1 after R2, fix result (warning), re-locks; #5 add both new tiebreaks, columns compute.
