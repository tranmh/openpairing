# Arbiter feedback: club-protection thresholds, women's category, seniors manual creation

## Context

An experienced arbiter raised three concrete gaps after using the app:

1. **Vereinsschutz** — today it is an all-or-nothing boolean. Top scorers from the same club must be allowed to meet near the end, so club avoidance needs configurable thresholds. The TRF writer currently hardcodes `firstRound: 1, lastRound: targetRound`, applying the constraint equally to every round (`src/lib/pairing/trf-writer.ts:321-334`).
2. **Women's category** — `CategoryType` enum is `AGE | AGE_MIN | RATING` only (`prisma/schema.prisma:123-127`). `Player.sex` already exists and is parsed from FIDE/DSB rating lists into `RatingListEntry.sex`, but the data is discarded on import and there is no category that filters on it.
3. **Seniors manual creation** — `category-config.tsx` has custom-name input forms for AGE and RATING categories but the AGE_MIN section ends after the preset buttons (S50, S65). The backend already supports custom AGE_MIN entries; this is a pure UI omission.

User decisions captured (AskUserQuestion):
- Club protection: **both** round-cutoff and score-release fields, independently configurable.
- Women category: **GENDER as a modifier**, composable with AGE/RATING (data-model refactor — not a fourth `CategoryType` variant).
- Rating-list import: **auto-fill `Player.sex`** from `RatingListEntry.sex` when adding a player.
- Workflow: **three worktrees / three branches**, merged sequentially to `master`, worktrees removed at the end.

All three changes follow TDD: red tests first, then implementation. Each track is independent; conflicts at merge time should be limited to `messages/{de,en}.json` (additive only) and `prisma/schema.prisma` (additive only) and resolvable trivially.

## Track A — Vereinsschutz with round + score thresholds

**Branch:** `feat/club-protection-thresholds`

### Schema (additive — safe migration)
`prisma/schema.prisma` Tournament model (~line 560):
```prisma
clubProtection            Boolean @default(false)
clubProtectionUntilRound  Int?    // applies up to and including this round
clubProtectionMinScore    Float?  // a player at/above this score is released
```
Migration: `npx prisma migrate dev --name club_protection_thresholds`. Two nullable columns, no backfill, no lock — `NULL` means "no limit", preserving today's all-rounds behavior for existing tournaments.

### Validation
`src/lib/validations/tournament.ts`: add the two optional fields. Cross-field rule: if either threshold is non-null, `clubProtection` must be `true` (otherwise it is dead config).

### Pairing logic
`src/lib/pairing/types.ts` — extend `PairingControls` to carry `releasedPlayerIds: Set<string>` (players released for this round by either threshold).

`src/lib/pairing/pairing-controls.ts:65-79` — compute `released` per round:
- If `tournament.clubProtectionUntilRound != null && currentRound > clubProtectionUntilRound` → release everyone (skip club grouping entirely for this round).
- Else if `tournament.clubProtectionMinScore != null` → release any player whose current score ≥ `clubProtectionMinScore`. Exclude released players from the club groups passed to bbpPairings (they can be paired with anyone, including club-mates).
- Otherwise: today's behavior.

`src/lib/pairing/trf-writer.ts:321-334` — instead of a single global prohibited-pairings block, emit groups only for the players still inside the club constraint for the round being paired. Bound stays `firstRound: targetRound, lastRound: targetRound` — bbpPairings is invoked once per round, so per-round semantics is correct.

### UI
`src/components/tournament/tournament-form.tsx:922-931` — under the Vereinsschutz checkbox, add two numeric inputs that are enabled only when the checkbox is on:
- "Vereinsschutz bis Runde" / "Until round" (placeholder: "alle Runden" / "all rounds")
- "Vereinsschutz lockern ab Punkten" / "Release at score" (placeholder: "nie / never")

Both empty = today's behavior. Help text updated to reflect the new semantics.

### Tests (red first)
`src/lib/pairing/__tests__/pairing-controls.club-thresholds.test.ts`:
1. round threshold respected (round ≤ cutoff: groups present; round > cutoff: empty)
2. score threshold respected (player with score ≥ min is absent from any club group; player below min still grouped)
3. both thresholds together — released by either condition is sufficient
4. neither threshold (null,null) — today's full all-rounds behavior preserved
5. clubProtection=false — no groups regardless of threshold values

E2E unit test for the validation rule: setting either threshold while `clubProtection=false` fails Zod parse.

### Files
- `prisma/schema.prisma` (Tournament model + new migration directory)
- `src/lib/validations/tournament.ts`
- `src/lib/pairing/types.ts`
- `src/lib/pairing/pairing-controls.ts`
- `src/lib/pairing/trf-writer.ts`
- `src/components/tournament/tournament-form.tsx`
- `messages/{de,en}.json` (new keys: tournamentForm.clubProtectionUntilRound, .clubProtectionMinScore, help text)
- New: `src/lib/pairing/__tests__/pairing-controls.club-thresholds.test.ts`

## Track B — Women's category as a GENDER modifier (composable)

**Branch:** `feat/women-gender-modifier`

### Schema (additive — safe migration)
`prisma/schema.prisma` CategoryConfig model (~line 870-882): add nullable `genderFilter String?` (values "F" or "M"). Keep `CategoryType` enum unchanged.

This allows a single `CategoryConfig` row to express "Women" (type=RATING with `maxValue=9999, genderFilter='F'`), "U18 Women" (type=AGE, maxValue=2008, genderFilter='F'), or pure gender (a new AGE/RATING preset with effectively no other constraint).

Migration: `npx prisma migrate dev --name category_gender_filter`. One nullable column, additive — existing rows behave identically.

### Validation
`src/lib/validations/category.ts`: add `genderFilter: z.enum(['F','M']).optional().nullable()`.

### Predicate
`src/lib/category/predicate.ts`: extend `CategoryDef`:
```ts
type CategoryDef = {
  type: "AGE" | "AGE_MIN" | "RATING";
  maxValue: number;
  genderFilter?: "F" | "M" | null;
};
```
Predicate composes: first the existing type-filter (`AGE`/`AGE_MIN`/`RATING`), then if `genderFilter` is set, require `player.sex === genderFilter`.

`src/lib/category/player-filter.ts`: add `sex: string | null` to `FilterablePlayer` and to the Prisma `select`.

### Rating-list import → Player.sex auto-fill
Locate the route that adds players from a rating list (look in `src/app/api/tournaments/[id]/players/` for the "add from rating list" endpoint; also check `src/lib/rating-lists/` for the sync helper). When creating the `Player` record, set `sex: ratingListEntry.sex ?? null`. Add a unit test covering: rating-list entry with sex='F' → player.sex='F'; entry with null sex → player.sex=null.

### UI
`src/components/tournament/category-config.tsx`:
- Add a small "Geschlechterfilter" / "Gender filter" selector to every "Add" form (Age, Senior, Rating, plus an optional new "Women" preset row). Options: none / F / M.
- Existing custom forms get a new optional column.
- Add a "Frauen / Women" preset button that creates a `type=RATING, maxValue=9999, genderFilter='F'` row by default (sensible "everyone female" preset). Arbiters can add "U18 Frauen" by picking the U18 preset *with* genderFilter=F.
- Active-category tables show a "♀ / ♂ / —" indicator next to the category name.

### Tests (red first)
`src/lib/category/__tests__/predicate.gender.test.ts`:
1. genderFilter='F' includes female players, excludes male, excludes null-sex
2. genderFilter='M' inverse
3. genderFilter=null behaves identically to today (no gender filter)
4. Composition: AGE + genderFilter — only female U18s qualify
5. Composition: RATING + genderFilter — only female under-N
6. RatingListEntry.sex='F' → Player.sex='F' on import (integration test)

### Files
- `prisma/schema.prisma` (CategoryConfig + migration)
- `src/lib/validations/category.ts`
- `src/lib/category/predicate.ts`
- `src/lib/category/player-filter.ts`
- `src/lib/category/filter.ts` (propagate `sex` through the projection)
- `src/components/tournament/category-config.tsx`
- The rating-list "add to tournament" route (path TBD by the implementing agent — `grep -r "ratingListEntry" src/app/api/tournaments/`)
- `messages/{de,en}.json` (genderFilter labels: "Frauen", "Männer", "Alle"; "♀", "♂")
- New: `src/lib/category/__tests__/predicate.gender.test.ts`
- New: rating-list import integration test

## Track C — Seniors manual creation

**Branch:** `feat/seniors-manual-create`

Pure UI fix in `src/components/tournament/category-config.tsx`. Backend (schema, validation `src/lib/validations/category.ts:10-19`, predicate `src/lib/category/predicate.ts:20-23`) already supports custom AGE_MIN rows with any name and any birth year ≥ 1920.

### Implementation
Mirror the Age-Group custom form into the Senior section. Concretely:
- Add `customSeniorName` and `customSeniorYear` state (alongside `customAgeName`/`customAgeYear`).
- Add `addCustomSenior()` mirroring `addCustomAge()` but calling `addItem({ type: "AGE_MIN", name, maxValue: year })` and validating against existing `seniorNames`.
- Add a form block after the senior items table (current end at ~line 296): name input + birth-year input + "Add" button.

### Tests (red first)
A component test for `category-config.tsx`:
1. Render with no senior items → custom form is visible.
2. Filling name + valid birth year + clicking Add → calls `addItem` with `{type:'AGE_MIN', name, maxValue:year}`.
3. Duplicate senior name is rejected (matches age-group behavior).
4. Invalid year (NaN, < 1920, > current year) is rejected.

### Files
- `src/components/tournament/category-config.tsx` (≈15 new lines + state)
- New: `src/components/tournament/__tests__/category-config.senior-custom.test.tsx`
- `messages/{de,en}.json` (only if new strings — the Add button reuses existing keys)

## Verification (end-to-end)

After all three branches are merged:

1. `npm test` — every new vitest spec passes, existing suite green.
2. `npm run lint` — clean.
3. `npx prisma migrate dev` runs cleanly on a fresh DB; no destructive operations on existing tournaments.
4. Manual smoke (only the parts not covered by tests):
   - Tournament edit form: toggle Vereinsschutz, fill round + score, save, reopen — values persisted.
   - Pair a Swiss round with `currentRound = clubProtectionUntilRound + 1` and confirm bbpPairings receives no club groups (`DEBUG=bbp` env or log inspection in `bbp-engine.ts`).
   - Category page: add "Frauen U18" by clicking U18 preset with genderFilter=F, save, reload, confirm the row carries the filter. Import a player from FIDE rating list and confirm `player.sex` is set.
   - Category page: add a custom senior "S70" via the new input, confirm it appears in the standings filter.

## Parallelization

Three worktrees, three branches, sequential merge into `master`. Conflict surface is limited to additive Prisma columns and additive i18n keys.
