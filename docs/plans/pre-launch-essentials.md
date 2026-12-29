# Plan: Pre-Launch Essentials (4 Features)

## Context
Going live soon. Need a public-facing landing page, admin bootstrap for fresh DB, and password reset. Minimum effort, reuse existing patterns.

---

## 1. Schema Migration — `PasswordResetToken`

**Modify `prisma/schema.prisma`** — add after `MagicLinkToken`:
```prisma
model PasswordResetToken {
  id        String   @id @default(cuid())
  email     String
  tokenHash String   @unique
  expiresAt DateTime
  createdAt DateTime @default(now())
  @@index([email])
}
```
Run `npx prisma migrate dev --name add-password-reset-token`.

---

## 2. Admin Bootstrap on Empty DB

**Create `src/lib/bootstrap-admin.ts`**
- Check `db.user.count()` — if > 0, return
- Generate random 16-char password via `crypto.randomBytes(12).toString('base64url')`
- Email from `process.env.ADMIN_EMAIL` or `admin@openpairing2.local`
- Hash with bcryptjs, create User with `role: ADMIN`, `name: Admin`
- Write `admin.yml` to `process.cwd()` (email + password)
- Fallback: if file write fails, log credentials to console
- Add `admin.yml` to `.gitignore`

**Create `src/instrumentation.ts`**
```ts
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { bootstrapAdmin } = await import('@/lib/bootstrap-admin');
    await bootstrapAdmin();
  }
}
```

---

## 3. Public Tournament Landing Page

**Replace `src/app/page.tsx`** — server component (no auth):
- Query `db.tournament.findMany({ where: { isPublished: true }, include: { _count: { select: { players: true } } }, orderBy: { dateFrom: 'asc' } })`
- Categorize into 3 sections:
  - **Upcoming**: `registrationOpen === true` OR `(status === 'SETUP' && dateFrom > now)`
  - **In Progress**: `status === 'IN_PROGRESS'`
  - **Recently Completed**: `status === 'COMPLETED'` within last **90 days**
- Link to archive page at bottom: "View past tournaments"
- Header with title, subtitle, "Arbiter Login" link → `/login`
- Reuse card pattern from `src/app/(dashboard)/tournaments/page.tsx`:
  - `Card`, `CardHeader`, `CardTitle`, `CardDescription`, `CardContent`, `Badge`
  - `statusColors` map for badges
  - Show: name, type, location, dates, player count, registration badge
- Each card links to `/public/tournaments/{publicSlug || id}`
- i18n via `getTranslations` (new `"landing"` namespace)

**Create `src/app/archive/page.tsx`** — public archive of older tournaments:
- Shows completed tournaments **older than 90 days** but within the last year
- No auth required
- Same card layout as landing page
- Link back to `/`

**Create `src/app/archive/[year]/page.tsx`** — yearly archive pages:
- URL: `/archive/2025`, `/archive/2024`, etc.
- Shows all completed published tournaments from that calendar year
- Available years: from earliest completed tournament year up to (current year - 1)
- The archive index (`/archive`) shows the current rolling year; yearly pages show full calendar years
- Navigation: links to other available years

---

## 4. Password Reset for Arbiters (not Admin)

### 4a. `src/lib/password-reset.ts` (new)
Reuse `generateToken()` and `hashToken()` from `src/lib/magic-link.ts`.
- `createPasswordResetToken(email)` — verify user exists with `role: ARBITER`, rate-limit 3/hour, create token with 1h expiry
- `consumePasswordResetToken(token)` — verify, delete token, return `{ email }` or `null`

### 4b. Email template in `src/lib/email-templates.ts`
Add `passwordResetEmail(resetUrl)` — same pattern as `magicLinkEmail`.

### 4c. `src/app/api/auth/forgot-password/route.ts` (new)
POST: parse email, create token, send email, always return `{ success: true }` (no info leak).

### 4d. `src/app/api/auth/reset-password/route.ts` (new)
POST: parse `{ token, password }`, consume token, hash password, update user (where `role: ARBITER`), return success.

### 4e. `src/app/forgot-password/page.tsx` (new)
Client component: email form → POST to forgot-password API → show "check your email" message. Copy structure from login page.

### 4f. `src/app/reset-password/page.tsx` (new)
Client component: read `?token=` from URL, new password + confirm fields → POST to reset-password API → redirect to login.

### 4g. Modify `src/app/login/page.tsx`
Add "Forgot password?" link below password field → `/forgot-password`.

### 4h. i18n
Add keys to both `messages/en.json` and `messages/de.json`:
- `landing.*` — landing page strings
- `auth.forgotPassword`, `auth.forgotPasswordTitle`, `auth.resetLinkSent`, `auth.sendResetLink`, `auth.resetPasswordTitle`, `auth.newPassword`, `auth.confirmPassword`, `auth.passwordsDoNotMatch`, `auth.resetPassword`, `auth.passwordResetSuccess`, `auth.invalidResetToken`, `auth.tryAgain`
- `email.passwordReset*` — email template strings

---

## 5. Arbiter Registration — No Changes
Already defaults to `ARBITER` role. VIEWER not exposed anywhere. Confirmed.

---

## Files Summary

| Action | File |
|--------|------|
| Modify | `prisma/schema.prisma` |
| Modify | `.gitignore` |
| Create | `src/instrumentation.ts` |
| Create | `src/lib/bootstrap-admin.ts` |
| Rewrite | `src/app/page.tsx` |
| Create | `src/app/archive/page.tsx` |
| Create | `src/app/archive/[year]/page.tsx` |
| Create | `src/lib/password-reset.ts` |
| Modify | `src/lib/email-templates.ts` |
| Create | `src/app/api/auth/forgot-password/route.ts` |
| Create | `src/app/api/auth/reset-password/route.ts` |
| Create | `src/app/forgot-password/page.tsx` |
| Create | `src/app/reset-password/page.tsx` |
| Modify | `src/app/login/page.tsx` |
| Modify | `messages/en.json` |
| Modify | `messages/de.json` |

## Verification
1. `npx prisma migrate dev` — migration succeeds
2. Delete all users from DB → restart dev server → `admin.yml` appears with credentials → login works
3. Visit `/` — see public tournaments (publish one first via dashboard)
4. Register new arbiter → login → "Forgot password?" → receive email → reset → login with new password
5. Try password reset with admin email → no email sent (silent, no error)
6. `npm run build` — no build errors
