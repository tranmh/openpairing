# Fix: Display all tiebreak values with two decimal places

## Context

**Bug report (DE):** "Die Sonneborn-Berger-Wertung sollte mit zwei Stellen nach dem Komma angezeigt werden."
**Translation:** Sonneborn-Berger should be displayed with two decimal places.

**Root cause.** Every tiebreak in the app was rendered via `formatScore()` (or its inlined copy) at `src/lib/reports/format.ts`:

```ts
export function formatScore(value: number): string {
  return value % 1 === 0 ? value.toFixed(0) : value.toFixed(1);
}
```

That helper is designed for *player scores* (whole or half points). Applied to tiebreaks it silently truncated any value finer than 0.5. Sonneborn-Berger is the most visible victim because its definition (`Σ opponent_score × my_result`) produces 0.25 increments (e.g. `6.25`, `9.75`, `14.125`). Koya was affected by the same bug class.

**Validation (FIDE / DSB).**
- FIDE C.07 (Aug 2024) mandates rounding only for *rating-based* tiebreaks (ARO/APRO/APPO → whole numbers). No precision is prescribed for Sonneborn-Berger or Buchholz.
- FIDE Arbiters' worked exercises consistently display SB/Buchholz with two decimals (`8.00`, `10.50`, `9.75`).
- DSB Turnierordnung does not override this.

→ Uniform **two-decimal display for all tiebreaks** is compliant, matches the de-facto standard (chess-results.com), and fixes the same bug class for Koya as a side effect.

**Scope.** Applies to all 7 tournament types (individual / team × Swiss / Round-Robin, plus WAM). A single shared formatter covers every call site.

## Approach (TDD)

### Step 1 — RED: failing unit tests for a new `formatTiebreak()` helper

File: `src/lib/reports/__tests__/format.test.ts` (extended existing file — it already covered `formatScore`).

Added a `describe("formatTiebreak")` block with these cases:

| Input       | Expected   | Rationale                                  |
| ----------- | ---------- | ------------------------------------------ |
| `0`         | `"0.00"`   | Integer zero keeps two decimals            |
| `5`         | `"5.00"`   | Whole number padded                        |
| `4.5`       | `"4.50"`   | Buchholz-style half-point padded           |
| `6.25`      | `"6.25"`   | Canonical Sonneborn-Berger value           |
| `14.75`     | `"14.75"`  | Higher SB value                            |
| `0.125`     | `"0.13"`   | Rounds half-up at 3rd decimal              |
| `12.345`    | `"12.35"`  | Standard rounding                          |
| `-0.5`      | `"-0.50"`  | Negative values (defensive)                |
| `1e-10`     | `"0.00"`   | Near-zero floating point noise             |

### Step 2 — GREEN: implement the helper

File: `src/lib/reports/format.ts`

```ts
/** Format a tiebreak value for display. Always two decimals (FIDE convention). */
export function formatTiebreak(value: number): string {
  return value.toFixed(2);
}
```

No new dependencies; `Number.prototype.toFixed` rounds half-away-from-zero for positive decimals.

### Step 3 — Replace every tiebreak render site

Swapped `formatScore(tb.value)` (or the inlined `tb.value % 1 === 0 ? … : tb.value.toFixed(1)`) with `formatTiebreak(tb.value)` in:

1. `src/components/reports/standings-report.tsx` — team & individual tiebreak blocks
2. `src/app/(dashboard)/tournaments/[id]/standings/page.tsx` — team, individual, WAM group standings
3. `src/app/public/tournaments/[slugOrId]/page.tsx` — individual, WAM, team

Import `formatTiebreak` from `@/lib/reports/format` where missing.

**`formatScore` is unchanged** — it keeps its role for player *scores* (e.g. `5`, `4.5`) in score columns, crosstables, and game results. Only tiebreak columns changed.

**Not changed:** `src/lib/wam/knockout.ts` used `tiebreakValues` for sorting/comparison only (never rendered); raw numbers were correct there for full-precision comparison. (The module was deleted on 2026-12-13: the WAM knockout runs on stages.)

### Step 4 — Excel export precision

File: `src/lib/export/excel.ts` — tiebreak cells (team and individual standings sections) now set `cell.numFmt = "0.00"` so exports match the on-screen report instead of inheriting Excel's default "General" format (which showed `6.25`, `6.5`, `6` inconsistently).

*No computation changes.* The pure-function tiebreak calculators in `src/lib/tiebreak/` already return full-precision numbers; only presentation changes.

## Critical files

**Modified**
- `src/lib/reports/format.ts` — added `formatTiebreak`
- `src/lib/reports/__tests__/format.test.ts` — 9 new tests (RED → GREEN)
- `src/components/reports/standings-report.tsx`
- `src/app/(dashboard)/tournaments/[id]/standings/page.tsx`
- `src/app/public/tournaments/[slugOrId]/page.tsx`
- `src/lib/export/excel.ts` — numFmt on tiebreak cells

**Read-only reference (unchanged)**
- `src/lib/tiebreak/sonneborn-berger.ts`
- `src/lib/tiebreak/team-tiebreaks.ts`
- `src/lib/tiebreak/registry.ts`, `team-registry.ts`, `calculator.ts`, `team-calculator.ts`

## Verification

1. **Unit tests (red → green):**
   `npx vitest run src/lib/reports/__tests__/format.test.ts` — 9 new cases passed after Step 2.
2. **Touched-area test run:** `npx vitest run src/lib/reports src/lib/tiebreak src/lib/export` — 172/172 passed.
3. **Lint:** `npx eslint <touched files>` — clean.
4. **Manual UI check (pending):** `npm run dev`, then for each surface verify SB (and Buchholz) columns show two decimals:
   - Dashboard standings for an individual Swiss tournament (`/tournaments/[id]/standings`)
   - Dashboard standings for a team Swiss tournament
   - Dashboard WAM group standings
   - Public view (`/public/tournaments/[slugOrId]`) — all three variants
   - Round-Robin tournaments (individual and team)
5. **Excel export (pending):** open an exported `.xlsx` for an individual and a team tournament; confirm the SB column shows `6.25`, `14.50`, `0.00`.
