# Notify super-admin when a new arbiter registers

## Context

The system already emails `admin@example.org` (overridable via `ADMIN_NOTIFICATION_EMAIL`) for **failure** events — backup failures, HTTP 5xx, cron failures, etc. — via `notifyAdmin()` in `src/lib/notify/notify-admin.ts`.

The user wants a **growth signal**: every time someone self-registers (which always creates an `ARBITER` per `prisma/schema.prisma:367`), the super-admin gets an email. Today, `src/app/api/auth/register/route.ts:68` creates the user and returns — no notification.

This is informational, not a failure. The plan adds a sibling helper rather than overloading the failure pipeline (which has red badge styling and a "daily error digest" footer that doesn't fit a celebratory event).

## Decision

- **Trigger**: every successful POST to `/api/auth/register`. Fires for ARBITER role only — which today is every self-signup. If a future PLAYER self-signup path is added, the trigger needs to be gated on `role === ARBITER`.
- **Recipient**: reuse `ADMIN_NOTIFICATION_EMAIL` (default `admin@example.org`).
- **Kill-switch**: reuse `ADMIN_NOTIFICATION_ENABLED=false`.
- **Dedup**: none. `User.email` is unique → one signup, one email. The failure-pipeline `ErrorNotification` table is not used.
- **Template**: new neutral-tone email (green/blue badge), separate from failure styling.
- **Locales**: DE + EN, via existing `notifications` namespace in `messages/{de,en}.json:1600`.
- **Failure handling**: fire-and-forget from the route (`void notifyArbiterRegistered(...)`). Helper itself swallows all errors and `console.error`s. Notifier failure must never affect the 201 response.

## Out of scope

- Notifications for role promotion (ARBITER → ADMIN).
- Notifications for player-account creation via magic-link or portal.
- A super-admin in-app activity feed (covered by `docs/plans/super-admin-panel.md`).
- Per-event throttling. The unique-email constraint is already throttle enough.

## TDD plan

### Phase 1 — Red (failing tests)

**`src/lib/notify/__tests__/notify-arbiter-registered.test.ts`** (new)

Mock `@/lib/email.sendEmail` and `next-intl/server.getTranslations`. Cases:

1. Sends to default `admin@example.org` when env unset.
2. Sends to `ADMIN_NOTIFICATION_EMAIL` when set.
3. No-op when `ADMIN_NOTIFICATION_ENABLED=false` (`sendEmail` not called).
4. Subject contains the user's name.
5. HTML body contains name, email, and total-users count.
6. HTML escapes a name containing `<script>alert(1)</script>` (must not appear unescaped).
7. Long name (length 500) does not throw; passed through to template.
8. Never throws when `sendEmail` rejects (resolves to undefined).
9. Calls `getTranslations("notifications")` so locale routing works.

**`src/app/api/auth/register/__tests__/route.test.ts`** (new — no existing test for this route)

Mock `db.user`, `bcrypt`, and `notifyArbiterRegistered`. Cases:

1. 201 success → `notifyArbiterRegistered` called once with `{ name, email, totalUsers }`.
2. 409 duplicate-email → notifier NOT called.
3. 400 validation failure (bad body) → notifier NOT called.
4. 429 rate-limit (NODE_ENV=production, >5 attempts/IP) → notifier NOT called.
5. Notifier rejection does NOT change the 201 response (proves fire-and-forget).

**Snapshot test** — render `newArbiterEmail` in DE and EN to confirm i18n keys resolve.

Run `npm test` — all new tests must fail (red).

### Phase 2 — Green (implement)

1. **i18n keys** in `messages/en.json` and `messages/de.json` under `notifications`:
   - `newArbiterSubject` — `"New arbiter registered: {name}"` / `"Neuer Schiedsrichter registriert: {name}"`
   - `newArbiterGreeting` — opening line
   - `newArbiterDetailsLabel` — section header for name/email/timestamp
   - `newArbiterTotalUsers` — ICU plural: `"{count, plural, one {1 arbiter total} other {# arbiters total}}"` / German equivalent
   - `newArbiterFooter` — closing line explaining why this email was sent + how to disable

2. **`src/lib/notify/templates.ts`** — add `newArbiterEmail({ name, email, totalUsers, registeredAt })`:
   - Reuse existing `baseStyle`, `escapeHtml`.
   - New badge style: green (`background: #dcfce7; color: #166534`).
   - Render greeting → details block → total-users line → footer.

3. **`src/lib/notify/notify-arbiter-registered.ts`** (new, ~30 LOC):
   ```ts
   import { sendEmail } from "@/lib/email";
   import { getTranslations } from "next-intl/server";
   import { newArbiterEmail } from "./templates";

   const DEFAULT_RECIPIENT = "admin@example.org";

   export interface NotifyArbiterRegisteredInput {
     name: string;
     email: string;
     totalUsers: number;
     registeredAt?: Date;
   }

   export async function notifyArbiterRegistered(
     input: NotifyArbiterRegisteredInput,
   ): Promise<void> {
     if (process.env.ADMIN_NOTIFICATION_ENABLED === "false") return;
     try {
       const recipient = process.env.ADMIN_NOTIFICATION_EMAIL || DEFAULT_RECIPIENT;
       const t = await getTranslations("notifications");
       const subject = `[OpenPairing2] ${t("newArbiterSubject", { name: input.name })}`;
       const html = await newArbiterEmail({
         ...input,
         registeredAt: input.registeredAt ?? new Date(),
       });
       await sendEmail({ to: recipient, subject, html });
     } catch (err) {
       console.error("[Notify] notifyArbiterRegistered failed (suppressed):", err);
     }
   }
   ```

4. **`src/app/api/auth/register/route.ts`** — after `db.user.create(...)`:
   ```ts
   const totalUsers = await db.user.count();
   void notifyArbiterRegistered({ name, email, totalUsers });
   return NextResponse.json({ success: true }, { status: 201 });
   ```

Run `npm test` — all tests must pass (green).

### Phase 3 — Verify

- `npm run lint`
- `npm run build`
- Manual smoke: register a fake user in dev (`npm run dev`), confirm SMTP delivery to a mailcatcher (or production-style SMTP if configured).
- Confirm a second registration with a *different* email also triggers an email (no false dedup).
- Confirm `ADMIN_NOTIFICATION_ENABLED=false` silences it without breaking the registration response.

## Edge cases covered by tests

- XSS via display name → HTML-escaped in body and subject.
- Very long name (500 chars) → no template crash.
- SMTP outage → registration still returns 201.
- Double-submit same email → second attempt 409, no duplicate notification.
- Locale fallback → DE template renders for default-locale request, EN for override.

## Files touched

| File | Change |
|---|---|
| `messages/en.json` | +5 keys under `notifications` |
| `messages/de.json` | +5 keys under `notifications` |
| `src/lib/notify/templates.ts` | + `newArbiterEmail()` |
| `src/lib/notify/notify-arbiter-registered.ts` | new file (~30 LOC) |
| `src/app/api/auth/register/route.ts` | +2 lines (count + fire) |
| `src/lib/notify/__tests__/notify-arbiter-registered.test.ts` | new file |
| `src/app/api/auth/register/__tests__/route.test.ts` | new file |

Total: ~250 LOC including tests. No schema migration. No new packages.
