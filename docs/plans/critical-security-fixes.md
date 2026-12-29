# Codebase Review: Critical & High Severity Fixes

## Context

Full codebase review covering bugs, security, edge cases, performance, and best practices. The review found **3 critical** and **2 high** severity issues that need TDD fixes. Medium/low issues are documented below for awareness but not fixed in this pass.

---

## Issues to Fix (Critical + High)

### CRITICAL-1: Race condition in DIRECT_SUBMIT result submission
**File:** `src/app/api/public/tournaments/[slugOrId]/results/route.ts:126-142`
**Problem:** `pairing.update`, `resultSubmission.create`, and `updateRoundStatus()` are 3 separate DB calls — not transactional. A crash between them leaves inconsistent state (result written but no audit trail, or result without status update).
**Fix:** Wrap in `db.$transaction()`. Refactor `updateRoundStatus()` (line 209) to accept a Prisma transaction client.

### CRITICAL-2: Race condition in result confirmation
**File:** `src/app/api/public/tournaments/[slugOrId]/results/confirm/route.ts:88-124`
**Problem:** `submission.update`, `pairing.update`, `pairing.findMany` (for status), and `round.update` are 4 separate DB calls. Concurrent confirmations can corrupt round status.
**Fix:** Wrap in `db.$transaction()`. Use `submission.pairing.roundId` (already included) instead of extra `findUnique` at line 99.

### CRITICAL-3: Unauthenticated tournament GET (IDOR)
**File:** `src/app/api/tournaments/[id]/route.ts:10-37`
**Problem:** GET has NO auth check. Any user can access full tournament data (players, creator email, pairings) by guessing the ID. PUT correctly uses `requireTournamentAccess()`.
**Fix:** Add `requireTournamentAccess(id)` check (already imported on line 3).

### HIGH-1: Missing ownership checks on 6 GET endpoints
**Files:**
- `src/app/api/tournaments/[id]/checklist/route.ts` (line 15-18)
- `src/app/api/tournaments/[id]/forbidden-pairs/route.ts` (line 13-17)
- `src/app/api/tournaments/[id]/export/backup/route.ts` (line 12-15)
- `src/app/api/tournaments/[id]/export/trf/route.ts` (line 14-17)
- `src/app/api/tournaments/[id]/export/dwz/route.ts` (line 13-16)
- `src/app/api/tournaments/[id]/export/excel/route.ts` (line 44-48)

**Problem:** These use `auth()` for authentication but don't verify the user owns the tournament. Any logged-in user can access any tournament's exports, checklist, and forbidden pairs.
**Fix:** Replace `auth()` + session check with `requireTournamentAccess(id)`.

### HIGH-2: Weak default QR secret
**File:** `src/lib/qr.ts:4`
**Problem:** `process.env.QR_SECRET || "default-qr-secret-change-me"` — hardcoded fallback allows forged check-in QR codes if env var is missing in production.
**Fix:** Convert to lazy `getQrSecret()` function that throws in production when unset. Existing tests at `src/lib/__tests__/qr.test.ts`.

---

## Implementation Order (TDD)

### 1. HIGH-2: QR Secret validation
**Test:** `src/lib/__tests__/qr.test.ts` — add tests:
- Throws in production when `QR_SECRET` unset
- Works in non-production without `QR_SECRET`

**Code:** `src/lib/qr.ts` — replace line 4 constant with `getQrSecret()` function, called lazily in `generateCheckInSignature` and `verifyCheckInSignature`.

### 2. CRITICAL-3: Tournament GET auth
**Test:** `src/app/api/tournaments/[id]/__tests__/route-auth.test.ts` — source-reading test asserting GET contains `requireTournamentAccess`.
**Code:** `src/app/api/tournaments/[id]/route.ts` — add 2 lines to GET handler.

### 3. HIGH-1: Ownership checks on 6 GET endpoints
**Test:** `src/app/api/tournaments/[id]/__tests__/ownership-checks.test.ts` — source-reading tests for all 6 files asserting `requireTournamentAccess` usage in GET handlers.
**Code:** Each file: replace `auth()` + session check with `requireTournamentAccess(id)`. The `requireTournamentAccess` import already exists in files that have PUT handlers; add it to others.

### 4. CRITICAL-1: DIRECT_SUBMIT transaction
**Test:** `src/app/api/public/tournaments/[slugOrId]/results/__tests__/result-transaction.test.ts` — source-reading test asserting `$transaction` usage in DIRECT_SUBMIT path.
**Code:**
1. Refactor `updateRoundStatus()` at line 209 to accept `tx` parameter
2. Wrap lines 126-142 in `db.$transaction(async (tx) => { ... })`

### 5. CRITICAL-2: Confirm transaction
**Test:** `src/app/api/public/tournaments/[slugOrId]/results/confirm/__tests__/confirm-transaction.test.ts` — source-reading test asserting `$transaction` usage.
**Code:** Wrap lines 88-124 in `db.$transaction(async (tx) => { ... })`. Remove redundant `findUnique` at line 99, use `submission.pairing.roundId` directly.

---

## Key Patterns to Reuse
- `requireTournamentAccess(id)` from `src/lib/auth-helpers.ts:25` — returns `{ error }` or `{ session, tournament }`
- `db.$transaction(async (tx) => { ... })` — already used throughout codebase
- Source-reading test pattern — pragmatic for verifying structural properties

## Verification
1. `npx vitest run` — all new and existing tests pass
2. Manual: unauthenticated GET to `/api/tournaments/{id}` returns 401
3. Manual: logged-in user accessing another user's tournament export returns 403

---

## Issues NOT Fixed (Medium/Low — for awareness)

### Security (Medium)
- No rate limiting on public endpoints (registration, QR generation, magic link)
- Weak password minimum (6 chars) in reset-password
- No explicit CSRF token validation on JSON API mutations
- No bounds on bulk player import (could import 100k+ players)
- Unsafe `as ReportType` cast in excel export without validation

### Edge Cases (Medium)
- Player deactivation mid-tournament doesn't handle existing pairings
- Team board generation silently skips unmatched boards (uneven teams)
- Age category uses birth year only, not exact date
- Timezone-naive date handling in schedule autofill
- No concurrent edit detection (no optimistic locking)

### Performance (Medium/High)
- Missing composite DB indexes: `Player(tournamentId, active)`, `Pairing(roundId, whitePlayerId)`
- Tiebreak re-sorts full standings after each tiebreak (O(n * m * log n))
- No pagination on list endpoints (players, registrations)
- TRF export uses O(p*r) array searches (should use Map)
- Excel export loads entire tournament regardless of report type
- Crosstable creates dense n*n matrix (should be sparse)

### Code Quality (Low)
- Confusing variable names in Buchholz cutting logic
- Redundant `|| pairing.blackPlayerId === null` in progressive.ts (harmless but misleading)
