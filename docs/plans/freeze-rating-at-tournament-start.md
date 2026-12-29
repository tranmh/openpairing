# Freeze player rating at tournament start (Tournier-DWZ snapshot)

## Context

A 6-month league or club championship outlives at least one DSB DWZ evaluation cycle. Today the codebase has **no separate "rating at tournament start" field** — `Player.ratingNational` and `Player.ratingInternational` are the only rating fields, and they are both **live and mutable**. Two paths can rewrite them mid-tournament:

1. `POST /api/tournaments/[id]/players/update-ratings` (`src/app/api/tournaments/[id]/players/update-ratings/route.ts:92-98`) overwrites `ratingNational` / `ratingInternational` with no in-progress guard.
2. Direct edit of a player row in the UI.

When that happens, every read path silently uses the new rating retroactively:

- `src/lib/pairing/converter.ts:54-63` (individual) and `:124-145` (team) feeds the *current* rating into `bbpPairings` for every round, so subsequent pairings drift from the seed they should have used.
- `src/lib/tiebreak/performance.ts:25-29` (Performance / TPR) and `src/lib/tiebreak/simple.ts:59-63, :80-84` (ARO, RSO) recompute opponent ratings against current values, **changing finished rounds' standings retroactively**.
- A future DSB *Turnierauswertung* export (planned in `docs/plans/dwz-xml-export.md`) would publish the wrong base ratings.

This is contrary to **FIDE C.04** (starting list and pairing numbers fixed at round 1) and **DSB DWZ-Ordnung / Turnierordnung** (Stichtag = tournament start). Buchholz and Sonneborn-Berger are score-based and unaffected.

The intended outcome is a single source of truth — the rating that was valid on the tournament's starting date — that drives **pairing, tiebreaks, standings display, and the DWZ XML export** for the duration of the tournament. Live rating fields remain editable for everyday DWZ-list refreshes; they no longer leak into running tournaments.

This plan harmonizes with five existing plans. See **§ Cross-plan harmonization** below.

---

## Design

### Invariant

`(rounds.length === 0)` → "live" mode: pairing/tiebreak read `Player.ratingNational` / `ratingInternational`.
`(rounds.length ≥ 1)` → "frozen" mode: pairing/tiebreak read `Player.ratingNationalAtStart` / `ratingInternationalAtStart`.

The transition is one-shot: when round 1 is **first generated**, copy live → atStart for every player. Re-snapshot on R1 regeneration (R1 deleted then re-generated). After R2 exists, the snapshot is read-only via the API.

Late-entry players added while `rounds.length ≥ 1` get atStart populated at insert time from the live values.

### Schema (`prisma/schema.prisma`)

Add to `Player`:

```prisma
ratingNationalAtStart      Int?
ratingInternationalAtStart Int?
```

Both nullable. **Existing in-flight tournaments** keep `NULL` and continue to read live rating (zero behavior change on data already in prod). New tournaments populate atStart at R1 generation.

Migration: `prisma/migrations/<ts>_add_player_rating_at_start/migration.sql` — `ALTER TABLE "Player" ADD COLUMN ...`. No backfill in the migration; ship a separate opt-in script (§ Backfill).

### Read path — single helper

New `src/lib/pairing/rating-snapshot.ts`:

```ts
export function effectiveRating(p: {
  ratingNational: number;
  ratingInternational: number;
  ratingNationalAtStart: number | null;
  ratingInternationalAtStart: number | null;
}, sortingDisplay: SortingDisplay): number {
  const nat = p.ratingNationalAtStart ?? p.ratingNational;
  const int = p.ratingInternationalAtStart ?? p.ratingInternational;
  return getPlayerRating(nat, int, sortingDisplay);
}
```

`getPlayerRating` (`src/lib/pairing/converter.ts:30-49`) is unchanged.

### Write path — snapshot trigger

New `src/lib/pairing/rating-snapshot.ts` (same module):

```ts
export async function snapshotTournamentRatings(tx: PrismaTx, tournamentId: string)
```

Bulk `UPDATE "Player" SET ratingNationalAtStart=ratingNational, ratingInternationalAtStart=ratingInternational WHERE tournamentId=$1`.

**Call sites:**

1. `src/app/api/tournaments/[id]/rounds/route.ts` POST handler — when generating R1 (detect via `existingRoundsCount === 0` already gathered for the *pre-R1 sort warning* plan; reuse). Wrap snapshot + round generation in the same Prisma transaction so a failed round generation rolls back the snapshot.
2. Same route on R1 regeneration: if the call is generating round 1 *and* there are zero rounds in the DB at start of the request, take the snapshot. That covers "delete R1 → regenerate R1" naturally.
3. Player creation in `src/app/api/tournaments/[id]/players/route.ts` (POST) and in any team-tournament player creation paths: if `tournament` has at least one round, set `ratingNationalAtStart = ratingNational`, same for international, in the create payload. (For pre-R1 creation, leave `NULL`; the R1 trigger will populate.)

### Read-path edits

| File | Change |
|---|---|
| `src/lib/pairing/converter.ts:54-63` | `playersToPairingInput` accepts the two atStart fields; calls `effectiveRating`. |
| `src/lib/pairing/converter.ts:124-145` | `teamsToPairingInput` — same for each `member.player`. Team avg rating thus uses frozen member ratings. |
| `src/lib/tiebreak/types.ts:10-22` | `PlayerData` gets two optional atStart fields. |
| `src/lib/tiebreak/calculator.ts:78-88` | Map atStart fields onto `PlayerData`. |
| `src/lib/tiebreak/calculator.ts:111-115` | Standings display rating uses `effectiveRating`. |
| `src/lib/tiebreak/performance.ts:25-29` | TPR opponent rating via `effectiveRating`. |
| `src/lib/tiebreak/simple.ts:59-63, :80-84` | ARO and RSO opponent rating via `effectiveRating`. |
| `src/lib/tiebreak/team-calculator.ts` | Equivalent edits for team standings (board-level rating). |
| All Prisma `findMany` that today select `ratingNational, ratingInternational` for pairing/tiebreak inputs (e.g. `src/app/api/tournaments/[id]/rounds/route.ts:1624`) | Also select the two atStart fields. |

### Update-ratings endpoint guard

`src/app/api/tournaments/[id]/players/update-ratings/route.ts`:

- After auth (line 29), count rounds: `const rounds = await db.round.count({ where: { tournamentId: id } })`.
- If `rounds > 0` and request does **not** carry `force=1`, return `409`:
  ```json
  { "code": "TOURNAMENT_IN_PROGRESS", "error": t("ratingUpdateBlockedInProgress"), "rounds": <n> }
  ```
- If `force=1`: proceed, AND **only** update the live `ratingNational` / `ratingInternational` fields. Never touch atStart from this endpoint. Emit an `AuditEvent` (or equivalent — confirm the model name during implementation; add one if absent) recording `tournamentId`, `actorUserId`, list of `{playerId, oldRating, newRating}`.
- Add a Zod schema parse for the `force` query parameter (`"1"` literal).

UI side: `src/components/rating-list/...` (the import button on the players page) — on `409`, open `AlertDialog` with three actions: *Cancel*, *Override (audit-logged)*, *Open audit log*. Same UX pattern as `docs/plans/pre-r1-sorting-warning.md`.

### Direct player edit guard

`PATCH /api/tournaments/[id]/players/[playerId]` — when `rounds > 0`, **silently allow** edits to live `ratingNational` / `ratingInternational` (operator may want to keep the live rating accurate for the next event), but **reject** edits to `ratingNationalAtStart` / `ratingInternationalAtStart` unless `force=1` is passed and an audit row is written. The form does not expose these fields by default; an "Edit Tournament-DWZ" affordance appears only with explicit override permission.

### DSB Turnierauswertung XML export

`docs/plans/dwz-xml-export.md` (not yet implemented) currently reads `Player.ratingNational` for `<dwz>`. Update that plan in lockstep so its `buildDwzExport` reads `effectiveRating` (the frozen value). This is the entire reason DSB exists as a "yes — include in plan" answer in this design conversation.

Concretely, in this PR we **add a comment** to `dwz-xml-export.md` clarifying: "The `<dwz>` element MUST emit `ratingNationalAtStart` (or `ratingNational` if NULL — pre-R1 export). Same for `<elo>` from `ratingInternationalAtStart`." When the DWZ export plan is implemented, it inherits the snapshot field. No code conflict; the plans land in either order safely.

### Tournament-type coverage (7 types)

| Type | Mechanism | Notes |
|---|---|---|
| SWISS | Player.atStart fields → `playersToPairingInput` → bbpPairings TRF | core path |
| ROUND_ROBIN | same as SWISS | Berger schedule reads start rating for seeding only |
| WAM | same | rating influences group seeding pre-R1; frozen post |
| KNOCKOUT | same | rating influences bracket seeding |
| SWISS_TEAM | each `TeamMember.player.atStart` → `teamsToPairingInput` avg | team seed = avg of frozen member ratings |
| RR_TEAM | same | |
| KNOCKOUT_TEAM | same | |

Single mechanism covers all seven; no per-type branching.

### Backfill (separate, opt-in)

`scripts/backfill-rating-snapshot.ts` — for each tournament with `rounds > 0` and any player having `ratingNationalAtStart IS NULL`, copy `ratingNational → ratingNationalAtStart` (and international). Run manually after deploy with `--dry-run` first. Not part of the migration so the deploy is reversible.

---

## Cross-plan harmonization

| Plan | Interaction | Action |
|---|---|---|
| `docs/plans/dwz-xml-export.md` | Reads `Player.ratingNational` for `<dwz>` | Update its read paths to `effectiveRating()`; add note in that plan referencing the snapshot field. No conflict. |
| `docs/plans/unofficial-dwz-preview.md` | Computes ΔDWZ from `R₀ = Player.ratingNational` | Switch `R₀` source to `ratingNationalAtStart ?? ratingNational`. Without this, the DWZ-preview drifts when the live rating is ever refreshed. |
| `docs/plans/idempotent-rating-list-import.md` | About rating-list ingest atomicity (no per-tournament effect) | No conflict. Imports keep populating `RatingList` rows; tournament players still need the explicit *update-ratings* call to propagate, which my plan now guards. |
| `docs/plans/smarter-dwz-sync.md` | About cron-driven `RatingList` refresh frequency | No conflict; same layer as above. |
| `docs/plans/pre-r1-sorting-warning.md` | Uses `existingRoundsCount === 0` at the same call site as my snapshot trigger | **Reuse** that count. Whichever plan ships first owns the introduction of the helper; the second plan slots in. |

---

## Files modified

**Schema / DB**
- `prisma/schema.prisma` — add two `Int?` fields to `Player`.
- `prisma/migrations/<ts>_add_player_rating_at_start/migration.sql` — additive `ALTER TABLE`.

**New helpers**
- `src/lib/pairing/rating-snapshot.ts` — `effectiveRating()`, `snapshotTournamentRatings()`.

**Read path**
- `src/lib/pairing/converter.ts` — `playersToPairingInput`, `teamsToPairingInput` use `effectiveRating`.
- `src/lib/tiebreak/types.ts` — extend `PlayerData`.
- `src/lib/tiebreak/calculator.ts` — load and route atStart through standings + tiebreak input.
- `src/lib/tiebreak/team-calculator.ts` — equivalent for team.
- `src/lib/tiebreak/performance.ts`, `src/lib/tiebreak/simple.ts` — opponent rating via `effectiveRating`.
- `src/app/api/tournaments/[id]/rounds/route.ts` — also select atStart fields in player query (`:1624`); call `snapshotTournamentRatings()` inside the R1 generation transaction.

**Write path**
- `src/app/api/tournaments/[id]/players/update-ratings/route.ts` — guard for in-progress + `force` override + audit log.
- `src/app/api/tournaments/[id]/players/route.ts` (POST) — populate atStart for late entries.
- Any team-member POST endpoint that creates a `Player` — same.
- `src/app/api/tournaments/[id]/players/[playerId]/route.ts` (PATCH) — reject atStart edits without `force`.

**UI**
- `src/components/rating-list/...` (the "Update from rating list" entry point) — handle 409 with new dialog.
- Player detail page: surface "Tournament-DWZ" alongside "Current DWZ" with tooltip.
- `messages/de.json`, `messages/en.json` — `ratingUpdateBlockedInProgress`, `tournamentDwzTooltip`, `currentDwzTooltip`, dialog labels.

**Backfill**
- `scripts/backfill-rating-snapshot.ts` (run manually, `--dry-run` default).

**Cross-plan docs**
- Add a "Reads frozen rating via `effectiveRating()`" note to `docs/plans/dwz-xml-export.md` and `docs/plans/unofficial-dwz-preview.md`.

---

## Tests (TDD: red → green)

Per the standing "extensive unit tests with edge cases" + "TDD" + "scope all 7 types" rules.

**Unit — `src/lib/pairing/__tests__/rating-snapshot.test.ts` (new)**
- `effectiveRating` prefers atStart when set, falls back to live when null, per all six `SortingDisplay` variants.
- `snapshotTournamentRatings` writes both fields for every player in scope; doesn't touch other tournaments.

**Unit — extend `src/lib/pairing/__tests__/converter.test.ts`**
- `playersToPairingInput` reads atStart when set; falls back to live when null.
- `teamsToPairingInput` averages atStart member ratings; falls back per-member.

**Unit — extend tiebreak tests**
- `src/lib/tiebreak/__tests__/performance.test.ts` — TPR uses opponent atStart.
- `src/lib/tiebreak/__tests__/simple.test.ts` — ARO and RSO use opponent atStart.
- Mixed scenario: opponent has atStart=1900, live=2050 → tiebreak uses 1900.

**Handler — `src/app/api/tournaments/[id]/players/__tests__/update-ratings.test.ts`** (new or extend)
- Tournament with 0 rounds → endpoint runs unchanged.
- Tournament with 1 round → 409 `TOURNAMENT_IN_PROGRESS`, no DB writes.
- Tournament with 1 round + `force=1` → live fields update, atStart unchanged, audit row written.

**Handler — extend `src/app/api/tournaments/[id]/__tests__/rounds.test.ts`**
- Generating R1 snapshots all players atomically; rolling back the round generation rolls back the snapshot (transaction).
- Deleting R1 then regenerating R1 re-runs the snapshot (so a typo fix between attempts is captured).
- Generating R2 does **not** re-snapshot.

**Handler — late entry**
- Creating a player when `rounds === 0` → atStart is NULL.
- Creating a player when `rounds === 1` → atStart copies live values at insert time.

**E2E — Playwright (`e2e/tests/api/`)** — per the "/e2e not /tests/e2e" memo and "TDD" rule.
- `e2e/tests/api/rating-update-blocked-in-progress.spec.ts`: log in as arbiter, create tournament with R1, try to import a fresh DSB list → 409 → override flow → audit log row visible.

**UI/UX QA matrix** (per the "explicit UI/UX QA" rule)
| Role | Page | Viewport | Locale | Check |
|---|---|---|---|---|
| Arbiter | Players page | desktop | DE | Update-ratings dialog blocks when running, shows DE copy |
| Arbiter | Players page | mobile | DE | Same dialog, button stack readable |
| Arbiter | Players page | desktop | EN | English copy |
| Arbiter | Player detail | desktop | DE | "Tournament-DWZ" + "Current DWZ" both visible with tooltips |
| Public | Public standings | desktop | DE | Standings show frozen rating; live changes don't leak |
| Public | Public standings | mobile | DE | Frozen-rating column collapses gracefully |
| Arbiter | Generate R1 dialog | desktop | DE | Confirms snapshot will be taken (info text) |

axe a11y on the new dialog. Playwright snapshot before/after `force=1`.

---

## Verification

1. `npx prisma migrate dev --name add_player_rating_at_start` — applies cleanly.
2. `npx vitest run src/lib/pairing src/lib/tiebreak src/app/api/tournaments` — all green.
3. `npm run test:e2e:api` — new spec passes.
4. `npm run lint && npm run build` — zero warnings.
5. Manual end-to-end with seeded fixture:
   - Create a SWISS tournament with 8 players (mixed DWZ + ELO).
   - Generate R1; verify in DB that all 8 players have atStart populated equal to live values.
   - Manually edit one player's `ratingNational` (admin UI).
   - Generate R2; inspect the TRF written for bbpPairings — the edited player's TRF rating equals the **snapshot**, not the new live value.
   - Try "Update from rating list" → blocked dialog appears; *Override* path produces audit row.
   - Inspect standings before and after the manual edit: TPR / ARO / RSO unchanged.
6. Repeat condensed flow for `SWISS_TEAM` (board-rating snapshot ⇒ team avg unchanged on member edit).
7. Run the backfill script `--dry-run` against a copy of prod, confirm row count and a sample diff, then run for real.
8. Confirm that pre-existing tournaments (where atStart is NULL) keep working — pairings reproduce identically because read path falls back.

---

## Out of scope

- DSB Turnierauswertung XML output itself — handled by `docs/plans/dwz-xml-export.md` (will inherit `effectiveRating`).
- Unofficial DWZ preview — handled by `docs/plans/unofficial-dwz-preview.md` (will read atStart as `R₀`).
- Per-round rating snapshots (Option C from the design conversation) — revisit only if late-entry handling proves insufficient.
- Auto-resort or auto-correct of `Player.startingRank` based on atStart — separate concern, owned by `docs/plans/pre-r1-sorting-warning.md`.
- Surfacing live-vs-frozen rating diff on the public site (could mislead spectators) — keep public view single-rating, frozen.
