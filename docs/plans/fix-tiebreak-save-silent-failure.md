# Fix: Tiebreak Save Silently Fails, UI Lies "Saved"

## Context

**Bug report (translated from German):**
> "After the last round was played, I added another tiebreak, but the standings table still shows without this additional tiebreak. It says 'saved', but the additional tiebreak wasn't actually saved."

The user's tiebreak addition was never persisted, yet the UI's Save button flipped to "Saved" and the confirmation text appeared. This is strictly a client-side error-handling bug.

## Root Cause

`src/components/tournament/tiebreak-config.tsx:259-271`

```ts
const save = async () => {
  setSaving(true);
  try {
    await fetch(`/api/tournaments/${tournamentId}/tiebreaks`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tiebreaks: active }),
    });
    setSaved(true);          // <- runs even on 4xx/5xx
  } finally {
    setSaving(false);
  }
};
```

Three failure modes are silently eaten:
1. **Server returns 4xx/5xx** (validation, auth, internal error): `await fetch()` resolves normally — `res.ok` is never inspected — UI still shows "Saved".
2. **Network/DNS error**: `fetch()` throws → there is no `catch` clause → exception propagates to React's error boundary (probably invisible), `setSaved(true)` never runs, but neither does any user-facing error. In some builds this actually does land on "Saved" because the throw still passes through the finally.
3. **Zod/Prisma rejection on server** (e.g., enum mismatch): returns 400 with `{ error, details }` — ignored.

The bug is not specific to "after the last round" — the API endpoint (`src/app/api/tournaments/[id]/tiebreaks/route.ts`) has no round-state guards. The user simply noticed the latent bug at that moment because that was the first time it bit them.

**Sibling audit** (per user rule *"sweep for UX gaps, don't narrow-scope"*):

| File | Behavior on failure |
|---|---|
| `tiebreak-config.tsx:259-271` | Lies: marks Saved even on failure |
| `category-config.tsx:128-140` | Silently no-ops on failure (`if (res.ok) setSaved(true)`) — no toast |
| `prize-config.tsx:71-89` | Silently no-ops on failure (`if (res.ok) { ... }`) — no toast |

All three should give clear error feedback. Only tiebreak lies outright; the other two are quietly broken.

## Server side — verified correct, no changes needed

- `src/app/api/tournaments/[id]/tiebreaks/route.ts:41-92` — auth + Zod + atomic transaction. No round/tournament status gating (correct: late tiebreaks are allowed by the domain).
- `src/lib/tiebreak/calculator.ts` — re-loads configs from DB on every standings render, so standings reflect current DB state as soon as the save actually persists.
- `src/app/(dashboard)/tournaments/[id]/standings/page.tsx` — plain server component, no `fetch` cache, no stale render path.
- All values in `TIER1_TIEBREAK_TYPES` / `TEAM_TIEBREAK_TYPES` (`src/lib/tiebreak/types.ts:123-146`) match the Prisma `TiebreakType` enum (`prisma/schema.prisma:88-118`), so the enum cast at `route.ts:65` won't fail for any UI-offered type.

## Fix

### 1. `src/components/tournament/tiebreak-config.tsx` (primary)

Rewrite the `save` function to:
- Check `res.ok`; only `setSaved(true)` when the server actually persisted.
- On non-ok response: parse the `{ error, details }` body and call `toast.error(...)`.
- Wrap `fetch` in try/catch to handle network errors with `toast.error(...)`.
- On success: continue to use the existing `configSaved` text (already rendered next to the button); no success toast needed.

Reuses: `toast` from `sonner` (already the project convention — see `collaborators-config.tsx`, `schedule-tab.tsx`, `check-in-dashboard.tsx`).

### 2. `src/components/tournament/category-config.tsx:128-140` (sweep)

Add `else toast.error(...)` branch and a `try/catch` around fetch for network errors. Same shape as the tiebreak fix.

### 3. `src/components/tournament/prize-config.tsx:71-89` (sweep)

Same shape as the tiebreak fix.

### 4. i18n keys

Add `failedToSave` string to each namespace that doesn't already have one:

- `messages/en.json` + `messages/de.json`:
  - `tiebreak.failedToSave` — "Failed to save tiebreak configuration" / "Feinwertungs-Konfiguration konnte nicht gespeichert werden"
  - `categories.failedToSave` — if not already present
  - `prizes.failedToSave` — if not already present

`player` and `schedule` namespaces already have `failedToSave` — follow that same wording style.

### 5. Tests (TDD, matching project's pure-function test convention)

Existing component tests are pure-logic `.test.ts` files (see `src/components/tournament/__tests__/registration-slug.test.ts`) — no React component rendering tests. Follow that pattern:

Extract the save call into a small pure async helper so it can be tested:

`src/components/tournament/tiebreak-config-save.ts`:
```ts
export type SaveResult =
  | { ok: true }
  | { ok: false; message: string };

export async function saveTiebreakConfig(
  tournamentId: string,
  tiebreaks: TiebreakConfigItem[],
  fetchImpl: typeof fetch = fetch,
): Promise<SaveResult> { ... }
```

Unit tests in `src/components/tournament/__tests__/tiebreak-config-save.test.ts`:
- ✅ Returns `{ ok: true }` on 200
- ✅ Returns `{ ok: false, message }` on 400 with `{ error }` body
- ✅ Returns `{ ok: false, message }` on 400 with no body
- ✅ Returns `{ ok: false, message }` on 500
- ✅ Returns `{ ok: false, message }` on network error (fetch throws)
- ✅ Passes the correct URL, method, headers, JSON body

The component calls this helper and drives the toast from its result. `category-config` and `prize-config` get analogous helpers + tests.

## Files to modify

- `src/components/tournament/tiebreak-config.tsx` — rewrite `save`, call helper, toast on failure
- `src/components/tournament/tiebreak-config-save.ts` *(new)* — extracted pure helper
- `src/components/tournament/__tests__/tiebreak-config-save.test.ts` *(new)*
- `src/components/tournament/category-config.tsx` — add error toast + try/catch
- `src/components/tournament/category-config-save.ts` *(new)*
- `src/components/tournament/__tests__/category-config-save.test.ts` *(new)*
- `src/components/tournament/prize-config.tsx` — add error toast + try/catch
- `src/components/tournament/prize-config-save.ts` *(new)*
- `src/components/tournament/__tests__/prize-config-save.test.ts` *(new)*
- `messages/en.json` — add `tiebreak.failedToSave`, `categories.failedToSave`, `prizes.failedToSave`
- `messages/de.json` — German translations

## Verification

1. `npm test` — new unit tests pass; existing suite stays green.
2. `npm run lint` — clean.
3. `npm run dev` — manual end-to-end:
   a. Create/open a tournament, play through the last round.
   b. Open the Tiebreaks tab, add a new tiebreak, Save.
   c. Reload the page → the new tiebreak is still in the list.
   d. Open standings → the new tiebreak column appears.
4. Induced-failure test: in DevTools Network tab, right-click the `/api/tournaments/[id]/tiebreaks` PUT and "Block request URL", then try to Save → UI shows an error toast; button does **not** flip to "Saved".
5. Repeat 3–4 for Categories and Prizes tabs.

## Out of scope

- No change to the tiebreak API's round-state behavior — late edits are intentional per chess tournament rules.
- No broader error-toast refactor across all 37 client components that use `fetch`. Only the three sibling "config save" components are in scope per this bug's pattern.
- No migration to React Query / SWR.
