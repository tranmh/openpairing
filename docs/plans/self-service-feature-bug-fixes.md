# Plan: Review, Fix Bugs & Increase Test Coverage (TDD)

## Context

Code review of the self-service feature (registration, check-in, result entry) revealed bugs, security issues, and missing test coverage. This plan fixes issues using TDD: write failing tests first, then fix code.

---

## Bug Fixes (ordered by severity)

### Fix 1: QR `verifyCheckInSignature` crashes on invalid hex (CRITICAL)

`Buffer.from(signature, "hex")` throws `TypeError` on non-hex input, causing 500 errors.

- **File:** `src/lib/qr.ts:22-25`
- **Fix:** Wrap `timingSafeEqual` in try-catch, return `false` on error. Also check that both buffers have equal length before calling `timingSafeEqual` (it throws on mismatched lengths).
- **TDD tests:**
  - `verifyCheckInSignature` with non-hex string `"not-hex!!!"` → returns `false`
  - `verifyCheckInSignature` with empty string → returns `false`  
  - `verifyCheckInSignature` with wrong-length hex → returns `false`
  - `verifyCheckInSignature` with valid signature → returns `true` (existing)

### Fix 2: XSS in email templates (HIGH)

All template functions interpolate user strings directly into HTML without escaping.

- **File:** `src/lib/email-templates.ts`
- **Fix:** Add `escapeHtml()` utility at top of file. Apply to ALL interpolated values: tournamentName, playerName, opponentName, rejectionNote, claimedResult. Do NOT escape URLs (they go into `href` attributes and need to be valid URLs).
- **TDD tests:**
  - `magicLinkEmail` with `tournamentName = '<script>alert(1)</script>'` → output contains `&lt;script&gt;` not `<script>`
  - `registrationRejectedEmail` with `note = '<img src=x onerror=alert(1)>'` → escaped
  - `registrationReceivedEmail` with `playerName = 'O\'Brien & Co <b>bold</b>'` → `&amp;` and `&lt;b&gt;`
  - All templates: verify `<`, `>`, `&`, `"` are escaped in interpolated values

### Fix 3: Portal GET route leaks opponent emails (HIGH)

`src/app/api/public/tournaments/[slugOrId]/portal/route.ts` returns `email` field on white/blackPlayer.

- **File:** `src/app/api/public/tournaments/[slugOrId]/portal/route.ts:60-62`
- **Fix:** Remove `email: true` from player select in pairing query. Also filter `resultSubmissions` to not expose `submittedByEmail`.
- **No test needed** (API structure change, not pure function)

### Fix 4: Zod error details leaked in error responses (MEDIUM)

`register/route.ts:69` returns `details: error` exposing Zod internals.

- **Files:** `src/app/api/public/tournaments/[slugOrId]/register/route.ts:69`
- **Fix:** Remove `details: error` from the JSON response. Just return `{ error: "Invalid registration data" }`.

### Fix 5: Registration approval doesn't validate `playerData` JSON (MEDIUM)

`playerData` from DB is cast to `Record<string, unknown>` and used without validation. If the JSON is corrupted/malicious, fields like `name` could be null causing DB errors.

- **File:** `src/app/api/tournaments/[id]/registrations/[registrationId]/route.ts:56-86`
- **Fix:** Re-parse `playerData` through `registrationFormSchema.parse()` before using. Catch parse errors and return 400.
- **TDD tests (validation schema):**
  - `registrationFormSchema.parse({ name: null })` → throws
  - `registrationFormSchema.parse({})` → throws (name required)

### Fix 6: `sendEmail` doesn't catch errors (MEDIUM)

If SMTP fails in production, the error propagates and callers return 500 instead of graceful degradation.

- **File:** `src/lib/email.ts`
- **Fix:** Wrap `transport.sendMail()` in try-catch. Log error, but don't throw. Return `void` still (callers don't need to handle email failures — registration/result submission should succeed even if notification email fails).
- **TDD test:**
  - `sendEmail` with no SMTP config → logs to console, doesn't throw
  - `sendEmail` basic call structure test

### Fix 7: Portal-auth email not normalized on read (LOW)

`getPortalEmail()` returns email as-is from cookie. If cookie stored mixed-case for any reason, lookups could fail.

- **File:** `src/lib/portal-auth.ts:28`
- **Fix:** Normalize: `return parsed.email?.toLowerCase().trim() || null;`
- **TDD test:**
  - Cookie with `"Email@Example.COM"` → returns `"email@example.com"`

### Fix 8: `verifyCheckInSignature` result used in portal-games logic bug (LOW)

In `src/components/public/portal-games.tsx:76-78`, the `canSubmit` logic has a precedence bug:

```tsx
const canSubmit =
  !isBye &&
  !hasResult &&
  roundStatus !== "COMPLETED" &&
  resultEntryMode !== "ARBITER_APPROVE" || resultEntryMode === "ARBITER_APPROVE";
```

This evaluates as `(A && B && C && D) || E` which is always `true` when mode is `ARBITER_APPROVE`. It should be: the player can always submit regardless of mode (since the mode only affects what happens server-side). The condition should simply be `!isBye && !hasResult && roundStatus !== "COMPLETED"`.

- **File:** `src/components/public/portal-games.tsx:76-78`
- **Fix:** `const canSubmit = !isBye && !hasResult && roundStatus !== "COMPLETED";`

---

## Test Coverage Additions

### New test file: `src/lib/__tests__/portal-auth.test.ts`

Currently ZERO tests. Test the pure logic:
- `getCookieName` → returns `__portal_{tournamentId}` (internal, test via getPortalEmail behavior)
- Test `getPortalEmail` with mocked `cookies()`:
  - Missing cookie → null
  - Malformed JSON → null
  - Expired cookie → null
  - Valid cookie → returns email
  - Email normalization (lowercase/trim)
- Test `setPortalCookie` sets correct cookie structure
- Test `verifyAndSetCookie` integration with mocked `verifyMagicLinkToken`

Note: These require mocking `next/headers` `cookies()`. Follow existing test patterns.

### New test file: `src/lib/__tests__/email.test.ts`

Test the pure logic:
- No SMTP_HOST → `createTransport` returns null → `sendEmail` logs to console
- With SMTP_HOST → transport is created with correct config
- SMTP port 465 → secure = true
- SMTP port 587 → secure = false
- Missing SMTP_USER/SMTP_PASS → no auth object
- `sendEmail` with failing transport → catches error, doesn't throw

### Expand: `src/lib/__tests__/qr.test.ts`

Add:
- `verifyCheckInSignature` with invalid hex → `false` (not crash)
- `verifyCheckInSignature` with empty string → `false`
- `verifyCheckInSignature` with wrong-length hex → `false`
- `generateQRCodeSVG` returns string containing `<svg`
- `generateQRCodeDataURL` returns string starting with `data:image/png;base64`
- `generateCheckInUrl` with special chars in slugOrId

### Expand: `src/lib/__tests__/email-templates.test.ts`

Add XSS tests:
- Each template with `<script>alert(1)</script>` in string params → output does NOT contain literal `<script>`
- Each template with `<img onerror=...>` → properly escaped
- Special chars: `&`, `<`, `>`, `"`, `'` → escaped in output
- Unicode names: `José`, `李明` → preserved correctly
- Empty string params → don't break HTML structure

### Expand: `src/lib/validations/__tests__/registration.test.ts`

Add:
- `name: null` → throws
- `name: " "` (only spaces) → passes (min 1 char satisfied by space — debatable but matches existing)
- `ratingNational: 2147483647` (max int32) → passes
- `ratingNational: 99999` → passes
- `clubNumber: 0` → passes
- `clubNumber: -1` → throws
- `clubNumber: 1.5` → throws

### Expand: `src/lib/validations/__tests__/result-submission.test.ts`

Add:
- `claimedResult: "white_win"` (lowercase) → throws
- `claimedResult: "HALF_POINT_BYE"` → throws
- `claimedResult: "ZERO_POINT_BYE"` → throws
- `resultSubmissionApprovalSchema` with `action: "OVERRIDE"` but no `result` → passes (result is optional, used as `undefined` which falls back to claimed result — this is actually correct behavior per the API logic)
- `pairingId: " "` (whitespace only) → passes (min 1 satisfied — should this be stricter?)

---

## Files to modify

| File | Change |
|------|--------|
| `src/lib/qr.ts` | Fix `verifyCheckInSignature` crash on invalid hex |
| `src/lib/email-templates.ts` | Add `escapeHtml()`, apply to all interpolated values |
| `src/lib/email.ts` | Wrap `sendMail` in try-catch |
| `src/lib/portal-auth.ts` | Normalize email in `getPortalEmail` |
| `src/app/api/public/tournaments/[slugOrId]/portal/route.ts` | Remove email from player select, filter submissions |
| `src/app/api/public/tournaments/[slugOrId]/register/route.ts` | Remove `details: error` |
| `src/app/api/tournaments/[id]/registrations/[registrationId]/route.ts` | Re-validate playerData with schema |
| `src/components/public/portal-games.tsx` | Fix `canSubmit` operator precedence |
| `src/lib/__tests__/qr.test.ts` | Add crash + QR generation tests |
| `src/lib/__tests__/email-templates.test.ts` | Add XSS tests |
| `src/lib/__tests__/email.test.ts` | New file: email sending tests |
| `src/lib/__tests__/portal-auth.test.ts` | New file: cookie auth tests |
| `src/lib/validations/__tests__/registration.test.ts` | Add edge case tests |
| `src/lib/validations/__tests__/result-submission.test.ts` | Add edge case tests |

## Verification

1. Write all new/expanded tests FIRST — they should fail on the current code
2. Apply fixes one by one — tests should turn green
3. `npm test` — all existing + new tests pass
4. `npm run build` — no type errors
5. `npm run lint` — no new lint errors
