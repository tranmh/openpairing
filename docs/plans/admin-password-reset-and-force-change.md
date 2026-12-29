> **Status: NOT IMPLEMENTED** — plan only. No code changes shipped.

# Admin password reset (link-based) + Force-change-on-first-login

## Context

The current admin "Passwort zurücksetzen" button (in `/admin/users`) is super-admin friendly and bypasses everything: it generates a random plaintext password, hashes it, and shows the plaintext to the admin in a modal. The admin then conveys it to the user out-of-band. Same story for newly-created users — `POST /api/admin/users` returns a plaintext temp password.

Two improvements:
1. **Link-based reset**: admin click → user receives a password-reset email; admin never sees a plaintext password.
2. **Force change on first login**: when a user logs in with a credential the admin set (e.g. via the legacy fallback path or `admin.yml`), they're forced to change it before they can do anything else.

The infrastructure for #1 already exists for the *public* "Forgot my password" flow — it just isn't reachable from the admin path. #2 needs a new schema flag and an enforcement gate.

## Existing infrastructure to reuse

| Piece | Path | Notes |
| --- | --- | --- |
| `createPasswordResetToken(email)` | `src/lib/password-reset.ts` | Mints + persists hashed token, rate-limited. **Restricted to ARBITER role** today — needs loosening for the admin path. |
| `consumePasswordResetToken(token)` | `src/lib/password-reset.ts` | Single-use verification. |
| `passwordResetEmail(url)` | `src/lib/email-templates.ts` | DE/EN-aware HTML template. |
| `sendEmail({to, subject, html})` | `src/lib/email.ts` | nodemailer wrapper; falls back to console-log when SMTP unconfigured. |
| `POST /api/auth/reset-password` | `src/app/api/auth/reset-password/route.ts` | Consumes token, writes new password. |
| `/reset-password?token=...` UI | `src/app/reset-password/page.tsx` | Form for the user to pick a new password. |
| `PasswordResetToken` model | `prisma/schema.prisma` | Already migrated. |

Net change for #1 is small: wire the admin button to the existing pipeline.

## Feature 1 — Link-based admin-triggered reset

### What changes for the admin

Click "Passwort zurücksetzen" → admin sees a confirmation toast: *"Reset link sent to user@example.com"*. No plaintext modal.

If SMTP isn't configured (`!process.env.SMTP_HOST`), the response also includes the raw URL so the admin can paste it manually — same dev/offline UX as the existing `sendEmail` fallback (which already prints links to the console). Surfaced with a clear "SMTP not configured — share this link manually" disclaimer in the toast.

If the user is a `PLAYER` (passwordless), the response is a short error: *"Player accounts are passwordless — they sign in with magic links from the login page."* Today the existing `forgot-password` route does the right thing; the admin path should mirror.

### What changes for the user

- Receives the existing `passwordResetEmail` template, with a 1-hour link.
- Clicks → `/reset-password?token=...` page (already exists) → picks new password → logs in normally.

### Files to change

**`src/app/api/admin/users/[id]/reset-password/route.ts`** — replace plaintext-generation logic.

```ts
// Pseudocode
const target = await db.user.findUnique({ where: { id }, select: { email, name, role } });
if (target.role === "PLAYER") return 400 "Use magic-link sign-in for players";

const tokenResult = await createPasswordResetTokenForAdmin(target.email); // see lib change below
if ("error" in tokenResult) return 429 tokenResult.error; // rate limit
const baseUrl = process.env.NEXTAUTH_URL || `${url.origin}`;
const resetUrl = `${baseUrl}/reset-password?token=${tokenResult.token}`;
const html = await passwordResetEmail(resetUrl);
await sendEmail({ to: target.email, subject: t("passwordResetSubject"), html });

const smtpConfigured = Boolean(process.env.SMTP_HOST);
return NextResponse.json({
  email: target.email,
  smtpConfigured,
  fallbackUrl: smtpConfigured ? null : resetUrl,
});
```

**`src/lib/password-reset.ts`** — add `createPasswordResetTokenForAdmin(email)` that bypasses the ARBITER-only role gate (admins can reset ARBITER + ADMIN passwords; PLAYER is rejected upstream). Keep `createPasswordResetToken` strict for the public path. Same rate-limit + token TTL.

**`src/components/admin/user-table.tsx`** — replace `TempPasswordDialog` invocation:
```tsx
const { email, smtpConfigured, fallbackUrl } = await res.json();
if (smtpConfigured) {
  toast.success(t("passwordResetEmailSent", { email }));
} else {
  // Show modal with the URL the admin can paste
  setFallbackLink({ email, url: fallbackUrl });
}
```

The existing `TempPasswordDialog` component can be repurposed as `FallbackResetLinkDialog` (same shape: title, descriptive text, a `select-all` block holding the URL).

### Audit + safety

- **Audit log**: `SYSTEM_PASSWORD_RESET_ISSUED` event with `{ adminId, targetUserId, emailHash }`. Pattern matches `SYSTEM_MAGIC_LINK_ISSUED` in `src/lib/magic-link.ts:74`.
- **Self-reset guard**: don't allow an admin to reset their own password via this endpoint — they should use `/forgot-password` like everyone else. Avoids the "I locked myself out" footgun where the only admin clicks reset-on-self and never receives the email.
- **Bootstrap admin guard**: `isSystemAdmin` users can be reset by other admins, but the current code doesn't have multiple admins. If `isSystemAdmin && admin.yml exists` → still allow, since `admin.yml` rebuilds them on next login anyway.

### Translation keys

Add to `messages/{de,en}.json` `admin` namespace:
- `passwordResetEmailSent` — "Reset link sent to {email}"
- `passwordResetSmtpUnconfigured` — "SMTP not configured. Share this link manually:"
- `passwordResetSelfDenied` — "Use the public Forgot Password page to reset your own account."

### Tests

- `src/app/api/admin/users/[id]/reset-password/__tests__/route.test.ts`
  - Sends email, returns `{ email, smtpConfigured: true, fallbackUrl: null }`.
  - SMTP unconfigured → returns `fallbackUrl` non-null.
  - PLAYER target → 400.
  - Self-reset → 403 with `passwordResetSelfDenied` error code.
  - Token created in DB and consumable via `consumePasswordResetToken`.
- Update `src/app/api/admin/users/__tests__/id-route.test.ts` — drop assertions on `tempPassword` field.
- `src/lib/__tests__/password-reset.test.ts` — add `createPasswordResetTokenForAdmin` covers ARBITER + ADMIN, rejects PLAYER, rate-limits.

---

## Feature 2 — Force change on first login

### Why

Even with link-based reset as the default, two paths still result in the admin (or `admin.yml`) picking the password:
1. `admin.yml` bootstrap — the system admin's initial password.
2. New user creation — `POST /api/admin/users` today returns a plaintext password (if we keep the legacy-fallback flow for offline/SMTP-down scenarios).

In both cases, the user shouldn't be able to keep using a credential someone else picked. Force-change-at-next-login closes the gap.

### Schema change

Add to `User`:

```prisma
model User {
  // ... existing fields ...
  mustChangePassword Boolean @default(false)
}
```

**Migration**: `npx prisma migrate dev --name add_user_must_change_password`. Production-data impact:
- Adds a non-null Boolean column with default `false`. Backfill: existing rows get `false` (no forced change for current users — they already chose their passwords or are still using ones we know are theirs).
- No locks beyond the brief `ALTER TABLE` for adding a column; PostgreSQL handles default-false additions in metadata only.
- Rollback path: drop column. No data migration needed.

### When the flag flips to `true`

| Path | Set to `true`? | Why |
| --- | --- | --- |
| `bootstrapAdmin()` | Yes | `admin.yml` plaintext. |
| `POST /api/admin/users` (legacy plaintext fallback) | Yes | Admin picked the password. |
| `POST /api/admin/users` (link-based, see Feature 1 extension) | No (handled by user setting their own password via the link) | Implicit — the user picks. |
| `POST /api/admin/users/[id]/reset-password` (link-based) | No | Same as above. |
| `POST /api/auth/reset-password` (user completing reset) | **Set to `false`** | User just chose their own. |
| `POST /api/account/change-password` (the new force-change endpoint) | **Set to `false`** | User completed the forced change. |

### When the flag flips to `false`

Only by the user's own action: completing a password change (either via the public reset-password flow OR via the new force-change form). The admin can never clear the flag without resetting the password.

### Enforcement gate

Three places have to know about the flag:

1. **`authorize` callback** (`src/lib/auth.ts:31-87`) — include `mustChangePassword` in the returned User object.
2. **`jwt` + `session` callbacks** — propagate the flag into the JWT/session.
3. **Middleware** (`src/middleware.ts` if present, otherwise a server-side check in the dashboard layout) — if `session.user.mustChangePassword === true` and the request is for any path other than:
   - `/account/change-password`
   - `/api/auth/*` (sign-out, callbacks)
   - `/api/account/change-password`
   - static assets

   Then 302-redirect to `/account/change-password`.

### New UI: `/account/change-password`

A simple form: current password + new password + confirm. Submits to `POST /api/account/change-password`.

The user's session is intact; the gate just won't let them navigate elsewhere until the flag is cleared.

If they click sign-out, that's allowed — they end up at `/login` again, and any future login still hits the gate until they complete the change.

### New API: `POST /api/account/change-password`

```ts
// pseudocode
const session = await auth();
if (!session) return 401;
const { currentPassword, newPassword } = parsed;
const user = await db.user.findUnique({ where: { id: session.user.id }, select: { passwordHash } });
if (!await bcrypt.compare(currentPassword, user.passwordHash)) return 400 "wrongCurrent";
if (newPassword.length < 8) return 400 "tooShort";
if (await bcrypt.compare(newPassword, user.passwordHash)) return 400 "sameAsCurrent";

await db.user.update({
  where: { id: session.user.id },
  data: { passwordHash: await bcrypt.hash(newPassword, 10), mustChangePassword: false },
});
return { success: true };
```

The session JWT carries the (now-stale) `mustChangePassword: true` until next refresh. Two options:
- **(a)** Force a sign-out + sign-in after success. Cleanest.
- **(b)** Mint a fresh session cookie inline (`mintAndSetSessionCookie` already exists for the magic-link verify route).

Option (b) is smoother UX. Pick (b).

### Files to change / add

| File | Change |
| --- | --- |
| `prisma/schema.prisma` | `User.mustChangePassword Boolean @default(false)` |
| `prisma/migrations/<timestamp>_add_user_must_change_password/migration.sql` | Auto-generated by Prisma |
| `src/lib/bootstrap-admin.ts` | Set `mustChangePassword: true` on bootstrap |
| `src/app/api/admin/users/route.ts` | (legacy plaintext branch) set `mustChangePassword: true` |
| `src/app/api/auth/reset-password/route.ts` | Clear `mustChangePassword: false` on success |
| `src/lib/auth.ts` | Pull flag in `authorize`, propagate via JWT + session |
| `src/middleware.ts` (new) or layout-level guard | Redirect to `/account/change-password` when flag is true |
| `src/app/account/change-password/page.tsx` (new) | The form |
| `src/app/api/account/change-password/route.ts` (new) | The handler |
| `messages/{de,en}.json` `auth` namespace | Add force-change copy |

### Tests

- `src/lib/__tests__/auth-must-change-password.test.ts` — `authorize` returns the flag; `jwt`/`session` propagate it.
- `src/app/api/account/change-password/__tests__/route.test.ts` — happy path, wrong current, too short, same-as-current, clears flag, mints fresh session cookie.
- `src/app/api/auth/reset-password/__tests__/route.test.ts` — extend to assert flag is cleared after a successful reset.
- E2E: `e2e/tests/api/auth/force-change-password.spec.ts` — admin creates user via legacy path → user logs in → redirected to `/account/change-password` → submits new password → can navigate freely.

### Edge cases to cover in tests

- User with `mustChangePassword: true` gets a magic-link sign-in (`/api/auth/email-link/verify`) — should the gate fire? Yes — the magic link signs them in, but they still have to change the credential. Magic-link path doesn't set the flag itself (magic links don't write to passwordHash), so the gate just enforces the existing flag.
- User completes public `/reset-password` flow — flag clears (already in the diff above).
- Admin's own session has the flag (e.g., bootstrap admin) — they can still hit `/account/change-password`. The middleware allowlist must include the admin nav too, otherwise they can't get there. Actually no — the middleware redirect TO `/account/change-password` means they land there directly. After clearing the flag, full access resumes.
- Concurrent admin reset while user is mid-session: if the admin re-resets a user who's logged in, the user's existing JWT still says `mustChangePassword: false`. They keep working until next refresh. The DB row says `true`. Acceptable — the next time they re-auth, they get gated. Could be tightened by invalidating sessions on reset but that's a larger refactor.

---

## Sequencing

Implement in this order:
1. Schema migration (Feature 2's flag) — required before any other change touches `User.mustChangePassword`.
2. Feature 1 — link-based reset (no behavior change for force-change yet).
3. Feature 2 — force-change UI + middleware + flag set/clear in the relevant routes.
4. (Optional) Remove the legacy plaintext path entirely once the link path is proven in production. Until then, keep both as a fallback.

Each step is its own commit and can be tested in isolation.

## Verification

End-to-end manual smoke (`npm run dev`):
1. Admin creates a new user → confirm an email link arrives (or console-log shows it in dev).
2. User clicks link → sets password → logs in normally.
3. Admin clicks "Passwort zurücksetzen" on an existing user → confirm reset email.
4. Bootstrap admin (`admin.yml`) logs in → forced to `/account/change-password`. Submits new password → can navigate.
5. Admin can NOT reset their own password via the admin button (403 with helpful error).
6. PLAYER user is shown an appropriate error when admin clicks reset.

CI:
- `npm test` passes (unit + new tests above).
- `e2e/run.sh` passes (new force-change spec).
- `npx prisma migrate deploy` applies cleanly to a fresh DB.
