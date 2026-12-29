# Pending arbiter alias claims with super-admin approval

> **Status: NOT IMPLEMENTED** — design only. Filed for later; deemed too heavy for the current footprint of the arbiter-profile feature.

## Context

The security review of the arbiter-profile branch flagged `POST /api/me/aliases` as an identity-spoofing path: any authenticated user can self-claim *any* unclaimed `ArbiterAlias` row, then `PATCH /api/me/profile` to set `profileEnabled: true` + `publicSlug`, and the public profile page `/public/arbiters/<slug>` will then aggregate every tournament where the *real* arbiter was listed in `Tournament.chiefArbiter`. Self-registration is open (default `role = ARBITER`), so the entire chain is reachable in two API calls after sign-up.

Goal: keep the self-claim affordance, but make it a *request* that requires super-admin approval. On submission the system emails the super admin; the alias only binds to the requesting user when an admin approves.

"Super admin" here = the bootstrap `User` with `isSystemAdmin = true` (`prisma/schema.prisma:193`). There is no separate role — `UserRole` is `ADMIN | ARBITER | VIEWER` (`prisma/schema.prisma:12-16`).

## Approach

Introduce a separate `ArbiterAliasClaim` row that tracks state without touching `ArbiterAlias.userId` until approval. Aggregation/resolution code stays as-is — `userId IS NOT NULL` continues to mean "approved owner", so pending claims cannot leak onto public profiles.

### 1. Schema (`prisma/schema.prisma` + new migration)

Add enum and model:

```prisma
enum AliasClaimStatus {
  PENDING
  APPROVED
  REJECTED
  WITHDRAWN
}

model ArbiterAliasClaim {
  id                String           @id @default(cuid())
  aliasId           String
  alias             ArbiterAlias     @relation(fields: [aliasId], references: [id], onDelete: Cascade)
  userId            String           // requester
  user              User             @relation("aliasClaimsRequested", fields: [userId], references: [id], onDelete: Cascade)
  status            AliasClaimStatus @default(PENDING)
  requestedAt       DateTime         @default(now())
  decidedAt         DateTime?
  decidedById       String?          // admin who approved/rejected
  decidedBy         User?            @relation("aliasClaimsDecided", fields: [decidedById], references: [id], onDelete: SetNull)
  rejectionReason   String?
  createdAt         DateTime         @default(now())
  updatedAt         DateTime         @updatedAt

  @@index([status])
  @@index([userId])
  @@index([aliasId])
}
```

Add the corresponding inverse relations on `User` and `ArbiterAlias`. A partial unique index (`@@unique([aliasId, userId])` on `WHERE status = 'PENDING'`) cannot be expressed in Prisma directly — enforce uniqueness in app code (return existing pending claim instead of creating a duplicate).

New migration: `prisma/migrations/<timestamp>_add_arbiter_alias_claims/migration.sql`. Create `AliasClaimStatus` enum and `ArbiterAliasClaim` table; preserve existing `ArbiterAlias` rows. No data migration needed (existing aliases that already have `userId` set are treated as legacy/grandfathered approvals — not surfaced as claims).

### 2. Rewrite `POST /api/me/aliases` — `src/app/api/me/aliases/route.ts:25-83`

Replace the immediate `db.arbiterAlias.update({ data: { userId, claimedAt }})` with:

1. Resolve alias by `aliasId` or `normalizedName` (existing logic, keep).
2. If `alias.userId === user.id` → return alias (idempotent, existing behaviour).
3. If `alias.userId` is set and not current user → 409 `aliasAlreadyClaimed` (existing).
4. Look up existing claim `{ aliasId, userId, status: PENDING }`; if found → return it (idempotent, no second email).
5. Look up existing claim `{ aliasId, userId, status: REJECTED }`; if found and rejected within last N days → return 409 `aliasClaimRecentlyRejected` (avoids spam re-requests). Otherwise let the user submit again.
6. Create new `ArbiterAliasClaim` with `status: PENDING`.
7. Fire-and-forget `notifySuperAdminOfAliasClaim(claim, alias, user)` — wrapped in try/catch so a transient email failure does not roll back the claim. Log failures.
8. Return `{ status: "PENDING", claim }` with HTTP 202 `Accepted`.

### 3. Extend `GET /api/me/aliases`

Currently returns only approved (`userId = user.id`) aliases. Extend the response shape to also list the user's own pending and recently-rejected claims so the UI can show "awaiting approval" state. Return:

```ts
{
  claimed: AliasRow[];              // unchanged
  pendingClaims: ClaimRow[];        // status = PENDING
  rejectedClaims: ClaimRow[];       // status = REJECTED (last 30d)
}
```

This is a backwards-incompatible change for the existing client (`src/components/account/aliases-manager.tsx`), so the component must be updated in lockstep — see §5.

### 4. New endpoint: withdraw own claim — `DELETE /api/me/aliases/claims/[claimId]/route.ts`

Allow a user to cancel their own pending request. Validate ownership (`claim.userId === user.id`) and `claim.status === PENDING`. Set `status = WITHDRAWN`, `decidedAt = now`. Returns 204.

### 5. Update existing `DELETE /api/me/aliases/[id]/route.ts`

Unchanged in semantics: unbinds an *approved* alias the user already owns. No coupling to the new claim state.

### 6. Admin approval endpoints — `src/app/api/admin/alias-claims/`

- `GET /api/admin/alias-claims/route.ts` — list all `PENDING` claims with joined user + alias details. Guard with `requireAdmin()` (`src/lib/auth-helpers.ts:88-97`). Optional `?status=` query param.
- `PATCH /api/admin/alias-claims/[claimId]/route.ts` — body `{ action: "approve" | "reject", reason?: string }`. Guard with `requireAdmin()`. Inside a Prisma transaction:
  - **approve:** re-validate (alias still unclaimed; if not, reject with 409 and mark claim `REJECTED` with `rejectionReason: "alias_taken"`). Set `ArbiterAlias.userId = claim.userId`, `claimedAt = now`. Set `claim.status = APPROVED`, `decidedAt = now`, `decidedById = admin.id`. Auto-reject any other pending claims on the same alias with `rejectionReason: "alias_taken"`.
  - **reject:** set `claim.status = REJECTED`, `decidedAt = now`, `decidedById = admin.id`, `rejectionReason = reason ?? null`.
  - After commit, fire-and-forget email to the requester (approval / rejection notice). Reuses existing `sendEmail()`.

Validation via Zod schema in `src/lib/validations/profile.ts`, near `aliasClaimSchema`.

### 7. Email infrastructure — reuse what exists

- Transport already configured: `src/lib/email.ts` (nodemailer, SMTP env vars).
- Templates pattern: `src/lib/email-templates.ts` — async functions returning HTML, use `escapeHtml()` and `getTranslations("email")`.

Add three templates to `src/lib/email-templates.ts`:

- `aliasClaimRequestedAdminEmail({ requesterName, requesterEmail, aliasNormalized, aliasRawNames, claimId, adminUrl })` → email to super admin
- `aliasClaimApprovedRequesterEmail({ aliasNormalized, profileUrl })` → notify requester on approval
- `aliasClaimRejectedRequesterEmail({ aliasNormalized, reason })` → notify requester on rejection

Helper `src/lib/notify/notify-alias-claim.ts` — looks up `User.findFirst({ where: { isSystemAdmin: true } })`, falls back to `process.env.ADMIN_NOTIFICATION_EMAIL` if no system admin user exists (defensive — bootstrap is supposed to guarantee one). Sends via `sendEmail()`. Wrap call sites in try/catch + console.error so an email outage never blocks an HTTP request.

This is a *user action notification*, not a system failure, so use `sendEmail()` directly — do **not** route through `notifyAdmin()` (which exists for failure dedup, `src/lib/notify/notify-admin.ts`).

I18n keys go under a new `email.aliasClaim*` namespace in `messages/de.json` + `messages/en.json`, alongside the existing `email.*` block.

### 8. Admin UI — `src/app/(dashboard)/admin/alias-claims/page.tsx`

Server component. Lists pending claims (calls Prisma directly, gated by `requireAdmin()` at the page level). Renders a table:

| Requester | Alias (normalized) | Raw names seen | Requested | Actions |

Each row has `Approve` and `Reject` buttons. Reject opens a small dialog (reuse `AlertDialog` primitive from `src/components/ui/alert-dialog.tsx`) with an optional reason `<textarea>`. Buttons call the `PATCH` endpoint via fetch.

Add a dashboard nav link visible only to ADMIN users (existing pattern in `src/components/nav/navbar.tsx`).

### 9. User-facing UI — extend `src/components/account/aliases-manager.tsx`

Three sections instead of two:

1. **Claimed aliases** — unchanged.
2. **Pending approval** — list of pending claims with a "Withdraw" button (calls new DELETE endpoint).
3. **Recent decisions** — list of rejected/withdrawn claims (last 30d) with reason for context, so the user understands why the suggestion list still shows that name.

Update suggestions section: filter out aliases for which the current user already has a `PENDING` claim (server-side, in `GET /api/me/aliases/suggest` — check the new claims table).

After a successful claim submission, toast says "Claim submitted, awaiting admin approval" (new i18n key) instead of "alias claimed". The input is cleared, a row appears in the Pending section.

### 10. Aggregation / resolution code stays untouched

- `src/lib/public/resolve-arbiter.ts` — already keys off `ArbiterAlias.userId IS NULL`. Pending claims do not set `userId`, so the unclaimed-stub branch still wins, and the public stub page still shows the claim CTA.
- `src/lib/arbiter/aggregate.ts` — already keys off `User.id ↔ ArbiterAlias.userId`. Pending claims invisible.

This is the load-bearing reason the security fix actually *works*: the `userId` write is gated behind admin approval, and every code path that confers public visibility/aggregation only reads `userId`.

### 11. Tests (TDD)

`src/app/api/me/aliases/__tests__/route.test.ts` (new):

- POST creates a `PENDING` claim and does not set `ArbiterAlias.userId`.
- POST is idempotent: second call returns the existing pending claim, sends only one email.
- POST returns 409 if the alias is already approved-bound to another user.
- POST returns 409 if the user has a `REJECTED` claim within the cooldown window.
- Email send is mocked (`vi.mock("@/lib/email")`) and asserted: recipient = system admin email, subject contains alias name.
- Email send failure does not roll back the claim.

`src/app/api/me/aliases/claims/__tests__/withdraw.test.ts`:

- Owner can withdraw own pending claim → 204, status=WITHDRAWN.
- Cannot withdraw someone else's claim → 403.
- Cannot withdraw an already-decided claim → 409.

`src/app/api/admin/alias-claims/__tests__/route.test.ts`:

- ARBITER role gets 403 on GET and PATCH.
- ADMIN gets the pending list.
- approve: sets `ArbiterAlias.userId`, `claim.status = APPROVED`, auto-rejects other pending claims for same alias, sends approval email.
- reject: sets `claim.status = REJECTED`, alias unchanged, sends rejection email.
- approve when alias was claimed in the meantime: rejects with 409 and marks the stale claim `REJECTED` with reason `alias_taken`.

`src/lib/notify/__tests__/notify-alias-claim.test.ts`:

- Looks up system admin via `isSystemAdmin = true`.
- Falls back to `ADMIN_NOTIFICATION_EMAIL` env var if no system admin exists.

I18n parity test (`src/lib/i18n/__tests__/parity.test.ts`) will catch missing DE/EN keys automatically.

### 12. Files to be modified or added

Modify:
- `prisma/schema.prisma` — enum + model + relations
- `src/app/api/me/aliases/route.ts` — POST rewrite, GET shape extension
- `src/components/account/aliases-manager.tsx` — three-section UI, withdraw button, status toasts
- `src/lib/email-templates.ts` — three new templates
- `src/lib/validations/profile.ts` — new admin-decision Zod schema
- `messages/de.json`, `messages/en.json` — new keys
- `src/components/nav/navbar.tsx` — admin link
- `src/app/api/me/aliases/suggest/route.ts` — exclude aliases the user has pending claims on

Add:
- `prisma/migrations/<ts>_add_arbiter_alias_claims/migration.sql`
- `src/app/api/me/aliases/claims/[claimId]/route.ts` (DELETE = withdraw)
- `src/app/api/admin/alias-claims/route.ts` (GET list)
- `src/app/api/admin/alias-claims/[claimId]/route.ts` (PATCH approve/reject)
- `src/app/(dashboard)/admin/alias-claims/page.tsx`
- `src/components/admin/alias-claims-table.tsx` (client)
- `src/lib/notify/notify-alias-claim.ts`
- `src/app/api/me/aliases/__tests__/route.test.ts`
- `src/app/api/me/aliases/claims/__tests__/withdraw.test.ts`
- `src/app/api/admin/alias-claims/__tests__/route.test.ts`
- `src/lib/notify/__tests__/notify-alias-claim.test.ts`

## Verification

1. `npx prisma migrate dev --name add_arbiter_alias_claims` — applies cleanly.
2. `npx prisma generate` — client regenerates.
3. `npm test` — all new tests pass; existing aliases tests updated and pass.
4. `npm run lint` — no new errors.
5. `npm run build` — clean.
6. Manual end-to-end (dev server):
   - Sign in as a non-admin user. POST a claim via the settings UI → toast says "awaiting approval". Console (no SMTP_HOST in dev) logs the admin email with the approval URL.
   - DB inspection: `ArbiterAlias.userId` is still NULL, `ArbiterAliasClaim` row exists with `status = PENDING`.
   - Public profile page for that alias still shows the unclaimed-stub CTA — confirms aggregation/resolution did not change.
   - Sign in as the system admin. Open `/admin/alias-claims` — pending row visible. Click Approve → claim moves to APPROVED, alias `userId` is set, requester gets approval email (logged to console in dev). Public profile (after the requester opts into `profileEnabled`) now resolves to the requester.
   - Sign in as the requester again. Try to claim a different alias → second pending claim queued. Withdraw it → row disappears, claim status WITHDRAWN.
   - Sign in as an ARBITER non-admin and request `/api/admin/alias-claims` directly → 403.
7. Re-run the original exploit from the security review (self-register, claim "John Smith", set profileEnabled): confirm the alias does **not** bind on the POST and the public arbiter page does **not** resolve to the attacker until an admin approves.
