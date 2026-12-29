# WAM Group Standings Implementation Plan

## Context

WAM tournaments divide players into groups (A, B, C...) that play round-robin within their group. A pure function `calculateWamGroupStandings()` exists in `src/lib/wam/standings.ts` (with 134 passing tests) but is not wired into any API or UI. Currently, WAM falls through to the generic `calculateStandings()` which shows all players in a flat list ignoring groups — making standings meaningless.

## Approach: Show all groups at once with group headers

Each group gets its own standings table with a heading like "Group A (3/3 rounds)". No round selector (groups have different round counts). No group tabs — all groups visible at once for easy comparison and printing.

## Files to change

### 1. New: `src/lib/wam/wam-calculator.ts` — DB orchestrator

Async function that loads data and calls the existing pure function per group:

```typescript
export interface WamGroupStandingsEntry {
  groupName: string;
  playerCount: number;
  totalRounds: number;       // n-1 for even n, n for odd n
  completedRounds: number;   // rounds with results for this group
  standings: StandingsResult;
}

export interface WamStandingsResult {
  groups: WamGroupStandingsEntry[];
}

export async function calculateWamStandings(tournamentId: string): Promise<WamStandingsResult>
```

Steps:
1. Load tournament (`pointsForBye`, tiebreak configs)
2. Load active players with `group`, `name`, `ratingNational`, `startingRank`
3. Group by `player.group`, sort groups alphabetically
4. Load completed rounds with pairings
5. For each group: build `WamStandingsInput`, call `calculateWamGroupStandings()`, compute `totalRounds` from group size via `getRoundCount()` from `src/lib/wam/pairing.ts`
6. Return all groups

### 2. Modify: `src/app/api/tournaments/[id]/standings/route.ts`

Add WAM branch before the existing `isTeam` check:

```typescript
if (tournament.type === "WAM") {
  const standings = await calculateWamStandings(id);
  return NextResponse.json(standings);
}
```

### 3. Modify: `src/app/(dashboard)/tournaments/[id]/standings/page.tsx`

Add `WamStandingsView` async component (following `IndividualStandingsView` pattern):
- Calls `calculateWamStandings(tournamentId)` directly
- Renders each group: heading with name + round progress, then standings table (reuse same table markup as individual)
- No `RoundSelector`, no category tabs
- Add `StandingsExportButton` support

Update `StandingsPage` conditional:
```
isWam → WamStandingsView
isTeam → TeamStandingsView  
else → IndividualStandingsView
```

### 4. Modify: `src/app/public/tournaments/[slugOrId]/page.tsx`

Add `WamStandingsTable` async function (following `IndividualStandingsTable` pattern):
- Same group-header + table rendering
- Hide round selector for WAM

Update conditional:
```
isWam → WamStandingsTable (no round selector)
isTeam → TeamStandingsTable
else → IndividualStandingsTable
```

### 5. Modify: `messages/de.json` and `messages/en.json`

Add to `standings` namespace:
- `"group"`: "Group" / "Gruppe"
- `"roundProgress"`: "{completed} of {total} rounds" / "{completed} von {total} Runden"

### 6. Excel export — skip for now

Excel export (`src/app/api/tournaments/[id]/export/excel/route.ts`) currently calls `calculateStandings` for non-team types. WAM would produce flat standings. This can be addressed in a follow-up since it doesn't crash — it just shows ungrouped standings.

## Verification

1. `npm run build` — no type errors
2. `npx vitest run src/lib/wam` — existing WAM tests pass
3. Manual: open seed tournament "TEST WAM Completed" standings page → should show 4 groups (A, B, C, D) with per-group rankings
4. Manual: open public page for "TEST WAM Completed" → same group standings
5. Manual: open "TEST WAM In Progress" → groups with partial rounds should show correctly
