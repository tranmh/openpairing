# Plan: WAM Group Assignment UI

## Context

WAM tournaments require players to be split into round-robin groups before the first round. The backend logic exists (`src/lib/wam/group-assignment.ts`, `group-size-solver.ts`) but there's no UI to trigger it. The user needs a button on the tournament detail page to assign groups.

## Approach

Add a "Gruppen einteilen" button on the tournament detail page for WAM tournaments in SETUP status. It opens a dialog where the user selects the assignment method (sequential/serpentine/random), sees a preview of the group assignment with club conflict warnings, and confirms.

## Files to modify

### 1. New API endpoint: `src/app/api/tournaments/[id]/wam-groups/route.ts`

**`POST`** — Assign players to WAM groups:
- Uses `requireTournamentAccess()` for auth
- Validates: tournament type is WAM, status is SETUP
- Body: `{ method: "SEQUENTIAL" | "SERPENTINE" | "RANDOM" }`
- Uses `tournament.boardCount` as `defaultGroupSize`
- Loads active players, maps to `WamPlayer` interface (id, name, ratingNational as rating, club, 0 for jokerPoints since there's no jokerPoints field on Player)
- Calls `assignPlayersToGroups()` from `src/lib/wam/group-assignment.ts`
- Updates all players' `group` field in a transaction
- Returns `{ groups: GroupAssignment[], conflicts: ClubConflict[] }`

**`DELETE`** — Clear group assignments (reset):
- Sets `group: null` on all players in the tournament

### 2. New component: `src/components/tournament/wam-group-dialog.tsx`

- Props: `tournamentId: string, playerCount: number, defaultGroupSize: number`
- Dialog with:
  - Select for method (Sequential / Serpentine / Random) — default Serpentine
  - Preview: shows calculated group sizes from `solveGroupSizes()` (imported client-side since it's pure)
  - Confirm button → POST to API
  - On success: show result summary (group names + player counts + any club conflicts as warnings)
  - router.refresh() to update the page
- Pattern: follows `split-dialog.tsx` (AlertDialog + fetch)

### 3. Modify: `src/app/(dashboard)/tournaments/[id]/page.tsx`

- Import `WamGroupDialog`
- Add after SplitDialog block (line ~96), condition: `tournament.type === "WAM" && tournament.status === "SETUP"`
- Pass `tournamentId`, `playerCount: tournament._count.players`, `defaultGroupSize: tournament.boardCount`

### 4. i18n: `messages/de.json` and `messages/en.json`

Add to `tournament` namespace:
- `wamAssignGroups`: "Gruppen einteilen" / "Assign Groups"
- `wamAssignGroupsTitle`: "WAM-Gruppen einteilen" / "Assign WAM Groups"
- `wamAssignGroupsDescription`: "Spieler werden nach Wertungszahl in Gruppen eingeteilt." / "Players will be assigned to groups by rating."
- `wamMethodSequential`: "Sequentiell" / "Sequential"
- `wamMethodSerpentine`: "Mäander (empfohlen)" / "Serpentine (recommended)"
- `wamMethodRandom`: "Zufällig" / "Random"
- `wamMethod`: "Einteilungsmethode" / "Assignment Method"
- `wamGroupPreview`: "Vorschau: {count} Gruppen" / "Preview: {count} groups"
- `wamClubConflict`: "Vereinskonflikt: {players} in Gruppe {group}" / "Club conflict: {players} in Group {group}"
- `assigning`: "Einteilen..." / "Assigning..."

### 5. Tests: `src/lib/wam/__tests__/group-assignment.test.ts`

Already has comprehensive tests. No new tests needed for existing logic. The API route is not unit-tested (follows project pattern — no API route tests).

## Key reusable code

- `assignPlayersToGroups()` from `src/lib/wam/group-assignment.ts`
- `detectClubConflicts()` from `src/lib/wam/group-assignment.ts`
- `solveGroupSizes()` from `src/lib/wam/group-size-solver.ts` (for client-side preview)
- `requireTournamentAccess()` from `src/lib/auth-helpers.ts`
- AlertDialog pattern from `src/components/tournament/split-dialog.tsx`

## Verification

1. Open WAM tournament in SETUP status at `/tournaments/[id]`
2. Verify "Gruppen einteilen" button appears
3. Click it, select method, confirm
4. Verify players now have group assignments (visible in player table)
5. `npm run build && npm run lint`
