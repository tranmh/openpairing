# Fix: Expired magic link leads to dead end for check-in

## Context

Magic links are valid for 24 hours (`TOKEN_EXPIRY_HOURS = 24` in `src/lib/magic-link.ts:5`). A player who registers days before the tournament and clicks the same email link on tournament day to check in will get a JSON error response `{ error: "Invalid or expired token" }` — a dead end with no way to recover without knowing the portal URL.

Two issues:
1. **Dead-end UX**: The verify route (`src/app/api/public/tournaments/[slugOrId]/portal/verify/route.ts`) returns raw JSON on expired tokens instead of redirecting to a helpful page.
2. **No guidance**: The user sees `{"error":"Invalid or expired token"}` with no way to request a fresh link.

## Fix

**Redirect expired/invalid tokens to the portal page with an error query param** instead of returning JSON.

The portal page (`src/app/public/tournaments/[slugOrId]/portal/portal-client.tsx`) already shows the `MagicLinkRequest` component when the user is unauthenticated (line 93-111). We just need to:

### Step 1: Update verify route to redirect on failure

**File:** `src/app/api/public/tournaments/[slugOrId]/portal/verify/route.ts`

- When token is missing, expired, or invalid: redirect to `/public/tournaments/{slug}/portal?error=expired` instead of returning JSON.
- When token doesn't match tournament: same redirect with `?error=invalid`.
- Keep the happy path (valid token) as-is.

### Step 2: Show error message on portal page

**File:** `src/app/public/tournaments/[slugOrId]/portal/portal-client.tsx`

- Read `error` query param (via `useSearchParams`).
- When `error=expired` (or `error=invalid`), show an alert/toast message above the MagicLinkRequest form: "Your magic link has expired. Please request a new one below."
- Clear the error param from the URL after displaying.

### Step 3: Add i18n keys

**Files:** `messages/de.json`, `messages/en.json`

- Add translation keys under `portal` namespace:
  - `linkExpired`: "Your access link has expired. Please request a new one below."

## Files to modify

1. `src/app/api/public/tournaments/[slugOrId]/portal/verify/route.ts` — redirect instead of JSON error
2. `src/app/public/tournaments/[slugOrId]/portal/portal-client.tsx` — show expired message
3. `messages/en.json` — add translation key
4. `messages/de.json` — add translation key

## Verification

1. Create a magic link token, wait for it to expire (or temporarily set `TOKEN_EXPIRY_HOURS = 0`), click the link — should redirect to portal with helpful message.
2. Normal (non-expired) magic link flow should still work as before.
3. Portal page should show the "link expired" message and the request-new-link form.
