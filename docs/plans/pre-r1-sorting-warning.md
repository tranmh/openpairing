# Plan: Warn when participant list isn't sorted by rating before first round

> **Update (2026-11): superseded in parts by `docs/plans/pre-r1-sort-transparency.md`.**
> - The check is now **type-aware** (`src/lib/pairing/sort-check-scope.ts`):
>   SWISS / WAM always; ROUND_ROBIN / RR_TEAM order only with
>   `rrSortOrder = "rank"` (and not `rrMode = "manual"`); KNOCKOUT /
>   KNOCKOUT_TEAM order **never** (seeded per `koSeedingMethod`; "sort now"
>   used to overwrite MANUAL seeds). Team board order is still always checked.
> - The 409 payload names the **criterion** (`criterion` = the tournament's
>   `sortingDisplay`, plus `fideRatingType`) and carries `fideRelevant`
>   (SWISS / SWISS_TEAM) and `fideModeActive`. The dialog shows the criterion,
>   offers a "Sort by" select (a different choice is persisted as the
>   tournament's `sortingDisplay`, pre-R1 only) and flags "Not FIDE-conform
>   (FIDE rules for Swiss tournaments)" above "Continue anyway".
> - The sort key is rating → **FIDE title** → name (FIDE initial order; article
>   citation unverified).
> - `force=1` no longer skips silently: the check re-runs; under active FIDE
>   mode an unsorted Swiss start is refused (409 `FIDE_MODE_LOCKED`), otherwise
>   the override is attached to the round-1 `ROUND_GENERATED` audit entry as
>   `meta.startingOrderOverride` (stripped from the public feed).
> - "Sort now and continue" retries without `force`; ROUND_ROBIN Scheveningen /
>   simultaneous are always checked; changing the criterion needs config
>   permission.
>
> The sections below describe the original design; where they disagree, the
> update above wins.

## Context

User feedback (DE): *"Es gab keine Warnung, dass ich vergessen habe, die Teilnehmerliste nach TWZ zu sortieren."*

When adding players to a tournament, each new player is assigned `startingRank = max + 1` — insertion order, not rating. A **manual** "Resort Starting Rank" button (`/api/tournaments/[id]/players/resort`) sorts players by rating per the tournament's `sortingDisplay` setting (NATIONAL_RATING, INTERNATIONAL_RATING, INT_THEN_NAT_RATING, RATING_MAX). Teams have analogous manual sorting at `/api/tournaments/[id]/teams/sort`.

If the arbiter forgets to sort before generating Round 1, pairings use insertion order as seeding — wrecking Swiss R1 top-half/bottom-half, Round-Robin Berger schedule, and KO brackets. There is currently **no warning**. The user wants one, for **all tournament types**.

### Rule references (from research)

- **FIDE C.04.6 Swiss Team Pairing System** — teams get a Tournament Pairing Number based on strength; #1 is the strongest. Team seeding drives pairings.
- **DSB Turnierordnung** — board order within each team is **binding**: a player on the wrong board forfeits that game and all subsequent team games. Team-list order itself isn't penalty-enforced, but rating-average seeding is the standing norm.

### Outcome

When generating Round 1 with an unsorted list, a blocking dialog warns the arbiter with three choices: *Sort now & continue / Continue anyway / Cancel*.

---

## Scope: all tournament types, with per-type checks

Check runs only before R1 (when `existingRounds.length === 0`). After R1, pairings use points/tiebreaks, so the warning would be noise.

### Individual (`SWISS`, `ROUND_ROBIN`, `WAM`, `KNOCKOUT`)
- **Check**: `Player.startingRank` order matches rating-desc sort per `tournament.sortingDisplay`.
- **Sort now action**: POST `/api/tournaments/[id]/players/resort`.

### Team (`SWISS_TEAM`, `RR_TEAM`, `KNOCKOUT_TEAM`)
Two checks — report each independently so the warning is specific:

**Check T1: team list order** — `Team.startingRank` matches sort by team average rating (`getTeamAverageRating`, already in `src/lib/team/sort.ts:39-60`).
- *Sort now action*: POST `/api/tournaments/[id]/teams/sort` with `{ mode: "rating_avg" }`.
- False-positive risk: user may have chosen alphabetical/manual intentionally. Mitigated by the "Continue anyway" option.

**Check T2: board order within each team** — for every team, members ordered by `boardNumber` asc must also be ordered by rating desc (DSB-binding; wrong order = forfeit).
- *Sort now action*: **not offered** in this PR. DSB treats board order as a registered, binding decision, so silent auto-rewrite is wrong. The warning lists the affected teams with a deep-link to the team edit page; the arbiter fixes manually.
- Adding an auto-resort endpoint for members is explicitly out of scope.

---

## Approach: server-side check + `force` flag

Single source of truth inside POST `/api/tournaments/[id]/rounds` covers all three client views (`pairings-view.tsx`, `team-pairings-view.tsx`, `knockout-view.tsx`) uniformly.

**Flow:**
1. Client POSTs `/api/tournaments/[id]/rounds` (unchanged initial call).
2. Server — for R1 only — runs the per-type checks.
3. If any check fails, respond `409 Conflict` with a structured payload:
   ```
   {
     code: "PARTICIPANTS_NOT_SORTED",
     error: "<localized summary>",
     violations: {
       players?: true,           // individual check failed
       teamOrder?: true,         // team list check failed
       boardOrder?: [            // team-level board-order violations
         { teamId, teamName }
       ]
     }
   }
   ```
4. Client opens `AlertDialog` listing the specific violations. Actions:
   - **Sort now & continue** (hidden if only `boardOrder` violations exist): runs POST `/players/resort` and/or POST `/teams/sort` as applicable, then POSTs `/rounds?force=1`.
   - **Continue anyway**: POSTs `/rounds?force=1`.
   - **Cancel**: closes dialog; if board-order violations exist, dialog body includes a link to `/tournaments/[id]/teams`.
5. Server honors `force=1` by proceeding despite the checks (see the update at
   the top: FIDE mode refuses an unsorted Swiss start, other overrides are
   audited).

---

## Files to change

### New: `src/lib/player-sorting.ts`
Extract `getSortKey` from `src/app/api/tournaments/[id]/players/resort/route.ts:6-24`. Add:
- `getSortKey(sortingDisplay)` — moved.
- `isSortedByRating(players, sortingDisplay): boolean` — returns true iff players ordered by `startingRank` asc equals sort by `getSortKey`.

### New: `src/lib/team/check-order.ts`
- `isTeamListSortedByAvgRating(teams, sortingDisplay): boolean` — teams ordered by `startingRank` asc equal sort by `getTeamAverageRating` (reuse from `src/lib/team/sort.ts:39`).
- `findBoardOrderViolations(teamsWithMembers, sortingDisplay): { teamId, teamName }[]` — for each team, check members ordered by `boardNumber` asc also descend by rating; return teams that fail.

### Modify: `src/app/api/tournaments/[id]/players/resort/route.ts`
Replace inline `getSortKey` with import from `@/lib/player-sorting`.

### Modify: `src/app/api/tournaments/[id]/rounds/route.ts`
At the top of POST (after auth + tournament load, before type-specific branches around line 75):

```ts
const url = new URL(request.url);
const force = url.searchParams.get("force") === "1";
const existingRoundsCount = await db.round.count({ where: { tournamentId: id } });

if (!force && existingRoundsCount === 0) {
  const violations = await checkPairingOrder(id, tournament.type, tournament.sortingDisplay);
  if (violations) {
    return NextResponse.json(
      { code: "PARTICIPANTS_NOT_SORTED", error: t("participantsNotSorted"), violations },
      { status: 409 }
    );
  }
}
```

Extract `checkPairingOrder` to a helper in the same file or a small module, branching on individual vs team.

Signature change: `_request` → `request` (needed to read the query string).

### Modify: `src/components/pairing/pairings-view.tsx` (SWISS, ROUND_ROBIN, WAM)
Refactor `handleGenerateRound()` (lines 448-491) to accept `{ force?: boolean }` and append `?force=1` when set. On 409 with `code === "PARTICIPANTS_NOT_SORTED"`, open a new dialog state. The three handlers:
- `handleSortAndContinue()` → POST `/players/resort`, then `handleGenerateRound({ force: true })`.
- `handleGenerateAnyway()` → `handleGenerateRound({ force: true })`.
- Cancel → close dialog.

`AlertDialog*` already imported at lines 20-30.

### Modify: `src/components/pairing/team-pairings-view.tsx` (SWISS_TEAM, RR_TEAM)
Same pattern. POST is at line 207. `Sort now & continue`:
- If `violations.teamOrder`: POST `/teams/sort` with `{ mode: "rating_avg" }`.
- If `violations.players` (shouldn't occur for team-only types but keep defensive): POST `/players/resort`.
- Then POST `/rounds?force=1`.
- If only `violations.boardOrder` is present: hide the "Sort now" button; keep "Continue anyway" and "Cancel"; show a note listing team names with links to edit.

### Modify: `src/components/pairing/knockout-view.tsx` (KNOCKOUT, KNOCKOUT_TEAM)
Same pattern. POST is at line 143.

### Modify: `messages/de.json` and `messages/en.json`
Add under `pairing`:
- `participantsNotSortedTitle` / `…Description`
- `playersNotSorted` — "Spielerliste nicht nach {ratingLabel} sortiert."
- `teamOrderNotSorted` — "Mannschaftsliste nicht nach Durchschnitts-TWZ sortiert."
- `boardOrderNotSorted` — "Brettreihenfolge nicht nach TWZ sortiert in: {teams}. (DSB: Falsche Brettreihenfolge = Partieverlust.)"
- `sortNowAndContinue`, `continueAnyway`
- `participantsNotSorted` (server fallback)

Reuse `common.cancel`.

---

## Existing utilities to reuse

- `AlertDialog*` — `src/components/ui/alert-dialog.tsx`. Example: `pairings-view.tsx:1058-1084` (delete-round dialog).
- `getSortKey` — `src/app/api/tournaments/[id]/players/resort/route.ts:6-24` (move, don't rewrite).
- `getTeamAverageRating` — `src/lib/team/sort.ts:39-60`.
- `sortTeams(..., "rating_avg", ...)` — `src/lib/team/sort.ts:62-100`.
- `toast.error` (sonner) — already in use.

---

## Tests (TDD: red → green, per project convention)

### New: `src/lib/__tests__/player-sorting.test.ts`
- `isSortedByRating` true for correctly sorted list; false for one inversion.
- All `sortingDisplay` branches: NATIONAL_RATING, INTERNATIONAL_RATING, INT_THEN_NAT_RATING, RATING_MAX, `_ONLY` variants.
- Ties broken by name ascending.
- Empty list → true; single player → true.
- Detects `startingRank` gaps/duplicates as unsorted.

### New: `src/lib/team/__tests__/check-order.test.ts`
- `isTeamListSortedByAvgRating` across the four sort modes' outputs — correctly true/false.
- `findBoardOrderViolations`:
  - Returns empty for a valid team (members rating desc by boardNumber asc).
  - Flags exactly the teams with inversions.
  - Handles equal ratings (treat as sorted).
  - Handles empty team (treat as sorted).
  - Uses `sortingDisplay` to pick the rating field.

### New: handler test for the rounds route
Reuse existing test patterns (check `src/app/api/**/__tests__/` for shape).
- Individual R1, unsorted → 409 with `violations.players === true`.
- Individual R1, sorted → proceeds.
- Individual R1, unsorted, `?force=1` → proceeds.
- R2+ → skipped.
- Team R1, team list unsorted → 409 with `violations.teamOrder === true`.
- Team R1, board order unsorted in one team → 409 with `violations.boardOrder = [{…}]`.
- Team R1, both unsorted → both violation flags set.
- Team R1, sorted → proceeds.

---

## Verification (manual end-to-end)

1. `npm run dev`. Swiss tournament, add players in reverse-rating order. Click **Generate Round 1**.
2. Dialog shows "Spielerliste nicht nach …". Test all three buttons: Cancel (no round), Continue anyway (round created with bad seeding), Sort now (startingRanks resorted + round created with correct seeding).
3. Repeat for `ROUND_ROBIN`, `WAM`, `KNOCKOUT`.
4. `SWISS_TEAM`: teams added out of rating-avg order. Dialog says team-list not sorted. Sort now → calls `/teams/sort` with `rating_avg`, then generates.
5. `SWISS_TEAM` with board-order violation in one team (e.g., 2000-rated on board 2, 1800 on board 1): dialog lists affected team, "Sort now" button hidden, "Continue anyway" proceeds, Cancel shows link to team edit page.
6. Both violations simultaneously: dialog lists both; "Sort now" fixes team list but leaves board order for arbiter.
7. `KNOCKOUT_TEAM`: same as SWISS_TEAM.
8. Generate R2 with unsorted ranks (manually edit) — dialog must **not** appear.
9. `npm run lint` and `npm test` clean.

---

## Out of scope / follow-ups

- Auto-resort members within team: deliberate — DSB-binding decision.
- Other pre-flight checks (category cutoffs, WAM group assignment, missing pairing number for WAM host, etc.) — same pattern, separate PRs.
- Storing a preferred team-sort mode on the tournament so the check can be skipped silently when the user chose alphabetical/manual.
