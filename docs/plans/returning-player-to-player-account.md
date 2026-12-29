# Returning Player → first-class PLAYER User account (Phase 0 + A + B + C)

> On approval, save to `docs/plans/returning-player-to-player-account.md`.
>
> **Companion plans**:
> - `docs/plans/player-journey-bundle.md` (just shipped) — provides `PlayerProfile`, `MagicLinkScope`, `derivePlayerProfileKey`, `aggregateTournaments`, `Highlight`, `AchievementBadge`, the public `/public/players/[slugOrId]` page, and the claim flow this plan extends.
> - `docs/plans/public-arbiter-profile.md` (shipped) — established the `User` profile-fields convention (`publicSlug`, `bio`, `avatarUrl`, etc.) and `/account/profile` as the central settings surface.

---

## Context

After shipping the player-journey bundle, three weak spots block the player from becoming a *first-class* citizen on the platform:

1. **Magic links are tournament-scoped.** Each tournament a returning player enters re-runs the email-the-link dance. There is no "remember me, list my upcoming events" affordance.
2. **Cross-tournament stats render shallowly.** `aggregateTournaments(profileKey)` already walks every consenting Player row and sums games/wins/draws/losses, but `/public/players/[slugOrId]` shows just totals + a tournament list. Career DWZ, win-rate-by-rating-band, and head-to-head are gettable but not rendered.
3. **The VIEWER role is confusingly named.** The codebase uses `VIEWER` to mean "logged-in but read-only" (an explicit deny in 3 auth checks). Anonymous browsing is already public. So `VIEWER` is, in practice, the role registered tournament players hold after profile-claim — but the name implies a passive observer rather than an active participant. Devs and arbiters trip on this.

The companion question: **once a player has registered (with email), can they become a "normal" user — single identity across tournaments, no password fumbling, all stats aggregated?** Today profile-claim creates a `VIEWER` `User` row but with an unknowable bcrypt hash, forcing the player through `/forgot-password` to actually log in. Three steps for what should be one.

This plan delivers four phases:

- **Phase 0** — Rename `VIEWER → PLAYER` codebase-wide. Pure semantic, no behavior change.
- **Phase A** — Recognize returning email at registration + render career DWZ and lifetime stats on the public profile page. No schema change.
- **Phase B** — Auto-create a `PLAYER` `User` on first registration, link every `Player` row to a User via `Player.userId`, expose a `/me` page that lists every tournament the user is registered in. One identity, many tournaments.
- **Phase C** — Passwordless `PLAYER` authentication via custom magic-link (no NextAuth `EmailProvider`, reuse the existing `MagicLinkToken` table with a fourth scope). Make `User.passwordHash` nullable. `PLAYER` Users *cannot* set a password — they log in via emailed link only. ARBITER + ADMIN keep credentials.

The headline architectural pivot: **`User.id` becomes the cross-tournament identity for the *email holder* (registrant), `PlayerProfile.profileKey` becomes a derived alias for SEO-friendly URLs of the *player*.** Login, notifications, GDPR erasure key off `User.id`. Stats and public profile pages key off `PlayerProfile.profileKey`. The two are decoupled by design.

### Multiplicity — the key model

The User and the Player are not the same thing. One email may register many players (parent of two kids, trainer of twelve students, club secretary of an entire team). The model is:

- **1 `User`** per registrant email — represents the *email holder* / authentication subject.
- **N `Player`** rows per `User` (via `Player.userId`) — represents each tournament entry the user has registered, possibly for themselves, possibly for someone else.
- **N `PlayerProfile`** rows per `User` (via `PlayerProfile.claimedByUserId`) — represents each *player identity* (FIDE-ID/DSB-ID-keyed) that the user is authorized to manage.

Concrete patterns that all fall out of this model cleanly:

| Pattern | `User` | `Player` rows | `PlayerProfile` claims |
|---|---|---|---|
| Self-registers, single tournament | 1 User | 1 Player | 1 (self-claim) |
| Self-registers, returning across N tournaments | 1 User | N Players | 1 (already claimed) |
| Parent registers two kids | 1 User (parent's email) | 2 Players (one per kid) | 0 auto / 2 manual (see below) |
| Trainer registers twelve students | 1 User (trainer's email) | 12 Players | 0 auto / 12 manual |
| Walk-in player (no email at registration) | none yet | 1 Player with `userId=NULL` | none (until claim) |
| Walk-in player later claims via printed code | 1 User (created at claim) | 1 Player linked at claim time | 1 (self-claim during code claim) |
| **Trainer splits a kid off into their own account** | 1 User (trainer) → +1 User (kid, email-passed) | N Players move to kid's User | profile claim moves to kid's User |

**Auto-claim gating** (Phase B §B4): the auto-claim-PlayerProfile-on-registration step only fires when `registrantRelationship === "SELF"`. For `PARENT` / `COACH` / `OTHER`, the linked PlayerProfile is *not* automatically claimed — that's deliberate, because the player (the kid, the student) is a distinct identity from the registrant, and their own future claim of their profile must remain possible. Parent/coach can still claim the profile manually from `/account/profile` ("Manage this player's profile") — signalling they're acting as guardian.

`Player.registeredBy` (already in the schema as `Json?` from the player-journey-bundle) carries `{name, email, relationship}` — the registrant context that drives the gate.

---

## What already exists (reuse, do not duplicate)

| Area | Path | Status / notes |
|---|---|---|
| `MagicLinkToken` model + scope enum | `prisma/schema.prisma` (`MagicLinkScope`: `TOURNAMENT_PORTAL`, `PROFILE_CLAIM`, `WALK_IN_PORTAL`) | Phase C adds `USER_AUTH` value. Existing `email`, `playerId`, `profileKey` fields are sufficient — no new columns needed. |
| `createMagicLinkToken`, `verifyMagicLinkToken`, `createWalkInToken`, `verifyWalkInToken` | `src/lib/magic-link.ts` | Phase C adds `createUserAuthToken(email)` + `verifyUserAuthToken(rawToken)` mirroring the existing pattern. Hash + rate-limit logic reused. |
| Portal cookie shape `{email?, playerId?, expires}` | `src/lib/portal-auth.ts` | Phase B adds a third optional field `userId?`. Same cookie name pattern; `getPortalEmail`/`getPortalPlayerId`/`getPortalUserId` (new) are the three readers. Cookie-payload decoder is already a tagged-shape so a third tag drops in cleanly. |
| `derivePlayerProfileKey({fideId, pkz, dwzIndex, nationalId, email})` | `src/lib/profile/key.ts` | Phase B uses this to find an unclaimed `PlayerProfile` matching the freshly-created `User`'s data, then auto-claims. |
| `aggregateTournaments(profileKey)` | `src/lib/profile/aggregate.ts` | Phase A render depth: now goes through every consenting Player row for the key and computes wins/draws/losses. Phase A extends the rendering, not the math. |
| `loadPlayerDwzHistory(tournamentId, playerId)` | `src/lib/dwz/loader.ts` | Phase A career chart chains the latest snapshot from each tournament. |
| `DwzHistoryChart` component | `src/components/dwz/dwz-history-chart.tsx` | Reusable for both per-tournament and career rendering — accepts an array of `DwzHistoryRow`. Phase A wraps it with a "career" data adapter. |
| NextAuth v5 with `Credentials` provider + JWT sessions | `src/lib/auth.ts` | Phase C extends `authorize()` to refuse when `passwordHash IS NULL` (forces `PLAYER` to use the email-link path) and adds a separate sign-in route that mints a JWT directly via `next-auth/jwt`'s `encode()`. Sessions stay JWT — no database adapter. |
| Forgot-password flow | `src/app/api/auth/forgot-password/route.ts` (currently rejects everyone except `ARBITER` — line 18) | Phase C adjusts: `PLAYER` sees "use the email-link login on /login instead". `ARBITER`/`ADMIN` unchanged. |
| `/account/profile` page (Player tab) | `src/app/(dashboard)/account/profile/page.tsx` (added in player-journey-bundle Phase 4) | Phase B's `/me` is a *different* surface (player landing — list of tournaments). `/account/profile` stays the settings page. Cross-link both ways. |
| Bcrypt cost factor 10 | hash + compare call sites | Reused for `passwordHash` where it still applies (ARBITER/ADMIN). Removed from `PLAYER` paths in Phase C. |
| Privacy-version gate at registration (`Tournament.privacyVersion`, `Player.acceptedPrivacyVersion`) | `src/app/api/public/tournaments/[slugOrId]/register/route.ts` | Phase B inherits — auto-User creation only happens *after* privacy acceptance. |
| Existing claim flow (creates `User` with unknowable hash) | `src/app/api/public/profile/claim/route.ts`, `src/app/public/profile/claim/confirm/page.tsx` | Phase B deduplicates: when registration already created a User for this email, claim becomes idempotent (just sets `claimedByUserId`). Phase C drops the unknowable hash entirely (`passwordHash: null`). |

**In-progress / parallel plans:**

- `docs/plans/multi-arbiter-permissions.md` — orthogonal (operates on `TournamentCollaborator`).
- `docs/plans/invite-only-registration.md` — Phase B's auto-User creation honors `Tournament.registrationToken` if `isInviteOnly` (already in the registration POST).
- `docs/plans/public-arbiter-profile.md` — shipped; Phase B `/me` mirrors the arbiter `/account/profile` UX patterns where reasonable.

---

## Phase 0 — Rename `VIEWER` → `PLAYER` (no behavior change)

Pure semantic rename. The blocked surface is identical. Goal: stop confusing future-readers about who the role represents.

**Schema migration** `rename_viewer_to_player`:
```sql
ALTER TYPE "UserRole" RENAME VALUE 'VIEWER' TO 'PLAYER';
```
Postgres-supported, one-line, no data loss.

**Files to update** (string-literal `"VIEWER"` → `"PLAYER"`, plus type unions):
- `prisma/schema.prisma` — enum `UserRole` value
- `src/lib/auth-helpers.ts:28,43,110` — `if (role === "VIEWER")` checks
- `src/components/nav/role-config.ts:4,10` — `VIEWER: "roleViewer"` and badge variant
- `src/components/admin/user-table.tsx:9,128,236` — type union + dropdown options
- `src/app/api/admin/users/route.ts` + `[id]/route.ts` — Zod enum
- `src/app/api/auth/forgot-password/route.ts` (the role-check on line 18; behavior also adjusted in Phase C — see below)
- `src/app/api/public/profile/claim/route.ts`, `src/app/public/profile/claim/confirm/page.tsx` — `role: "VIEWER"` → `role: "PLAYER"`
- `src/app/api/rating-lists/route.ts` + `[id]/route.ts` — role filter
- `src/app/api/tournaments/import/route.ts`, `src/app/api/tournaments/trf-import/route.ts` — role filter
- `src/app/api/tournaments/[id]/collaborators/route.ts:63` — deny check
- `src/app/api/users/search/route.ts:14` — deny check
- `src/app/help/content.ts:735,741,758,1765,1771,1788` — DE + EN help text
- All test files referencing `VIEWER`: `src/app/api/tournaments/[id]/__tests__/collaborator-routes.test.ts`, `src/app/api/users/search/__tests__/search-route.test.ts`, `src/app/api/tournaments/trf-import/__tests__/route.test.ts`, `src/lib/__tests__/auth-helpers.test.ts`, `src/lib/__tests__/password-reset.test.ts`, `src/components/nav/__tests__/navbar-integration.test.ts`, `src/lib/validations/__tests__/collaborator.test.ts`
- One existing migration file `prisma/migrations/20260327082406_add_rr_sort_order/migration.sql` mentions VIEWER — leave it as historical record

**i18n** (`messages/(de,en).json`):
- `nav.roleViewer` → `nav.rolePlayer`
- DE value: "Beobachter" → "Spieler"
- EN value: "Viewer" → "Player"
- Help-content keys that mention the role label

**Verification**:
- `grep -rn "\\bVIEWER\\b" src prisma | grep -v generated` returns 0 hits (post-rename, excluding Phase 0's historical-migration file)
- All existing tests pass

---

## Phase A — Recognize returning email + deeper profile rendering (no schema)

### A1. Career DWZ chart on `/public/players/[slugOrId]`

`aggregateTournaments(profileKey)` returns one entry per tournament. New `buildCareerDwzSeries(tournamentEntries)` chains them chronologically: for each tournament, take the last snapshot's `ratingNew`, plot one point per tournament. Renders as an extension of `DwzHistoryChart` (same component, different data shape — accepts a generic `{x: tournamentName, y: ratingNew}` series).

**New files:**
- `src/lib/profile/career-dwz.ts` — `buildCareerDwzSeries()` (pure)
- `src/lib/profile/__tests__/career-dwz.test.ts` — TDD: chronological order, gap handling (no rated games in a tournament), retired / unrated cases

**Modified:**
- `src/components/dwz/dwz-history-chart.tsx` — accept either `DwzHistoryRow[]` (per-tournament) or `CareerDwzRow[]` (career) via a discriminated prop
- `src/app/public/players/[slugOrId]/page.tsx` — render the career chart when ≥2 tournaments

### A2. Lifetime stats on the profile

Surface what `aggregateTournaments` already computes plus three new derivations:

- **Win-rate by rating band**: `<1500`, `1500-1799`, `1800-2099`, `2100+` — derive from `Pairing` + `BoardPairing` joined by player + opponent rating.
- **Color balance over time** — % of games as white per tournament, plotted as a strip chart.
- **Head-to-head shortcuts** — top 5 opponents by game count, link to a future H2H page (out of scope; just the link).

**New files:**
- `src/lib/profile/lifetime-stats.ts` — pure derivations + tests
- `src/components/profile/lifetime-stats-card.tsx` — render

### A3. Recognize returning email at registration

In `src/app/api/public/tournaments/[slugOrId]/register/route.ts`, after the privacy gate but before `db.registration.create`:

```ts
const existingUser = await db.user.findUnique({ where: { email } });
const claimedProfile = existingUser
  ? await db.playerProfile.findFirst({
      where: { claimedByUserId: existingUser.id, consent: "OPT_IN" },
    })
  : null;
```

When a returning player is detected:
- Set `Player.profileConsent = OPT_IN` automatically (they already opted in upstream).
- Pull display-name / club / FIDE-ID / DSB-ID hints from the most recent prior `Player` row for hint-prefilling on the form (server returns them on a 200 to the form so the user can confirm).

The form (`registration-form.tsx`) shows a "Welcome back, {name}" banner when these hints arrive. Server-side check is the source of truth — banner is purely cosmetic.

### A4. "Claim your profile" CTA in the magic-link portal

In `portal-client.tsx`, when the active player's email does not yet have a User OR has a User without a claimed `PlayerProfile`, render a small card after the standings strip:

> Build a long-term profile across tournaments — claim "Maximilian Fischer" now.

Link to `/public/profile/claim?key=<derivedProfileKey>`.

### Tests
- Unit: `buildCareerDwzSeries`, `lifetime-stats`, opponent-rating histogram
- Mock-DB: registration returns "welcome back" hints when User+claim exist
- E2E (`e2e/tests/ui/profile-page-deep.spec.ts`): visit a claimed profile with ≥2 tournaments → career chart renders; lifetime stats cards visible

---

## Phase B — Auto-User creation + `/me` + cross-tournament identity

### B1. Schema migration `add_player_user_link`

```prisma
model Player {
  // … existing fields …
  userId String?
  user   User?   @relation(fields: [userId], references: [id], onDelete: SetNull)
  @@index([userId])
}

model User {
  // … existing fields …
  players Player[]
}
```

`SetNull` on User delete preserves tournament history per the GDPR carve-out (the `Player` row stays for crosstable integrity; only the FK clears).

### B2. Backfill script

`scripts/backfill-player-userids.ts` (mirror of the existing `scripts/backfill-arbiter-aliases.ts` style):

- For every existing `User`, find Player rows where `LOWER(Player.email) = LOWER(User.email)` AND `Player.userId IS NULL`. Set `Player.userId = User.id`.
- Idempotent — safe to re-run. No-op when all matches already linked.
- Walk-in players (`Player.email IS NULL`) stay unlinked until they claim.

### B3. Auto-create User at registration

Modify `src/app/api/public/tournaments/[slugOrId]/register/route.ts` to wrap the existing logic in a transaction:

```ts
const user = await db.user.findUnique({ where: { email } })
  ?? await db.user.create({
    data: {
      email,
      name: registrant?.name ?? email.split("@")[0],
      role: "PLAYER",
      passwordHash: null,                   // Phase C — passwordless from day one
    },
  });

// existing Registration creation, but pass userId through playerData so
// approval can set Player.userId on the new Player row
```

In the approval route (`src/app/api/tournaments/[id]/registrations/[registrationId]/route.ts`), set `Player.userId = registration.user.id` when creating the Player row.

### B4. Auto-claim matching unclaimed `PlayerProfile` (gated on relationship)

Right after the Player is created, **only when `registrantRelationship === "SELF"`** (the registrant is registering themselves), derive the profile key and link it:

```ts
const relationship = registrant?.registrantRelationship ?? "SELF";
const profileKey = derivePlayerProfileKey(player);

if (relationship === "SELF" && profileKey) {
  await db.playerProfile.upsert({
    where: { profileKey },
    create: { profileKey, claimedByUserId: user.id, claimedAt: new Date(), consent: "OPT_IN" },
    update: {
      claimedByUserId: { set: user.id },     // FK update only sets when currently null per Prisma `set` semantics on optional FKs — see note
      claimedAt: new Date(),
      consent: "OPT_IN",
    },
  });
}
```

For `PARENT` / `COACH` / `OTHER`, the auto-claim is skipped. The Player row still gets `userId = parent.User.id` (so /me lists the kid's tournaments under the parent), but the PlayerProfile stays unclaimed (or claimed by no-one). A parent who wants to manage the kid's profile does so explicitly from `/account/profile` Player tab — see §B6 below for the "Players in your care" section.

If the profile is already claimed by *another* user, the upsert's `update` branch leaves `claimedByUserId` untouched (Prisma's optional-FK semantics) — the Player.userId link still happens, but the profile retains its existing claimant. Conflict resolution UI is out of scope here.

### B5. User-scoped portal cookie

Extend `src/lib/portal-auth.ts`:

```ts
interface CookiePayload {
  email?: string;
  playerId?: string;
  userId?: string;            // NEW
  expires: string;
}

export async function getPortalUserId(tournamentId: string): Promise<string | null> { ... }
export async function setPortalUserCookie(tournamentId: string, userId: string): Promise<void> { ... }
```

The portal route (`/api/public/tournaments/[slugOrId]/portal/route.ts`) is updated to resolve a player set from any of three identities — email, playerId, or userId. When `userId` is set, the route queries `Player.findMany({ where: { userId, tournamentId } })`.

Convergence rule: if the user clicks a tournament-scoped magic link **while** their NextAuth session is active, both cookies are valid — preference order is `userId` → `email` → `playerId`.

### B6. New page `/me` (handles 1, 2, or many players per User)

`src/app/(dashboard)/me/page.tsx` — server component, requires authenticated `User`. Layout adapts based on how many distinct *players* the User has registered.

**Single player (self-registration case):**
```
[ Avatar ]  Maximilian Fischer (you)
            maximilian.fischer@example.com — PLAYER

  ▶ Active tournaments (1)
      ─ Stadtmeisterschaft Stuttgart 2026 — round 4 of 7, board 12 vs Müller, Hans
        DWZ 1612 → 1626 (+14, vorläufig)                                   [→ portal]
  ▶ Past tournaments · Career stats · [→ public profile]   [→ /account/profile]
```

**Multiple players (parent / trainer case):**
```
[ Avatar ]  Marie Fischer  (Parent)
            marie.fischer@example.com — PLAYER

  ▶ Players in your care (3)

      ┌─ Anna Fischer  (FIDE 12345001)                                     [→ portal]
      │   Active: Stadtmeisterschaft 2026 — round 4 of 7
      │   Profile: claimed                                  [→ public profile]
      └─ Past tournaments (2) ▾

      ┌─ Ben Fischer  (FIDE 12345002)                                      [→ portal]
      │   Active: Bezirkspokal Endrunde — awaiting check-in
      │   Profile: not yet claimed   [Claim Ben's profile]
      └─ Past tournaments (1) ▾

      ┌─ Charlie Fischer  (FIDE 12345003)
      │   No active tournaments
      └─ ...

  ▶ All registrations on this account · [→ /account/profile]
```

**Implementation**: query `Player.findMany({ where: { userId: session.user.id }, include: { tournament, ... } })`. Group rows by *player identity* (derived `profileKey`, falling back to a stable `(name, birthDate)` tuple for the rare no-key case). Each group is one card; tournaments inside the card are sorted by status (active → past). When the group count is 1, render the single-player layout; when ≥2, render the per-player cards.

**Tournament-types matrix**: every type renders the same — Player rows are the unit, regardless of SWISS / SWISS_TEAM / KO / etc.

**Pagination**: when a single user accumulates >50 player-tournament rows total (rare — trainer with 5 students × 10 events), each per-player card paginates its own past-tournaments list at 10. The top-level card list itself is not paginated (≤50 unique players per User is a reasonable hard ceiling, enforced via input validation at registration time).

### B7. Login redirect

After NextAuth credentials sign-in, redirect by role:

- `ADMIN` → `/admin`
- `ARBITER` → `/tournaments`
- `PLAYER` → `/me`

(Modify the post-login redirect logic in `src/app/login/page.tsx` or NextAuth's `redirect` callback.)

### B8. Claim flow simplification

In `src/app/api/public/profile/claim/route.ts` and `confirm/page.tsx`:

- If a User already exists for the email **and** `Player.userId` already binds them, the claim is a no-op (200 + redirect to `/me`).
- If the User exists but the profile is unclaimed, just set `claimedByUserId`.
- Drop the unknowable-password fallback when creating Users — Phase C makes `passwordHash: null` the only correct value for `PLAYER`.

### B9. `/account/profile` Player tab — two sections

Today the Player tab lists profiles claimed by the logged-in User. With multi-player households, the tab grows to two sections:

1. **Profiles you've claimed** — full edit / consent / export / erase actions (existing behavior).
2. **Players in your care** (new) — Player rows linked to your User (`Player.userId = you`) whose `derivePlayerProfileKey()` resolves to a `PlayerProfile` that is *not* claimed by you. Each row has a "Claim this player's profile" button: clicking it sets `PlayerProfile.claimedByUserId = you`, moving the row to section 1. This is the explicit guardian action — auto-claim was deliberately skipped for non-self relationships in B4.

If a Player's derived profile is already claimed by *another* User, it's not shown in section 2 (the parent has no claim path on that profile; conflict resolution requires admin).

### B10. Walk-in claim collapses correctly

The walk-in claim path (`POST /api/public/profile/claim` with `mode=code`) provides an email at claim time. The flow becomes:

1. Look up `User.findUnique({ email })`.
2. If exists: link `Player.userId = user.id`. Auto-claim only if `Player.registeredBy.relationship === "SELF"` OR `registeredBy` is null (treat null/walk-in as self by default — the player is claiming their own slip).
3. If absent: create User (passwordless per Phase C), link Player, auto-claim.

This converges with Phase B's online registration path: same gate, same outcome.

### B11. Split a player off into their own User account (trainer/parent → kid graduates)

The inverse of "consolidate under registrant's User". When a trainer's twelve kids accumulate under `coach@x.com`, eventually one of them needs their own account — they got their own email, joined another club, want to claim their own profile. The trainer (or parent) initiates a split.

**UX entry point:** `/account/profile` Player tab. Both sections — "Profiles you've claimed" and "Players in your care" — show a "Split off — give them their own account" button on each row.

**Modal flow:**

```
Split off Anna Fischer into her own account?

  New email:  [_________________________]
  Optional name to use on the new account: [Anna Fischer]

  This will:
    - Create (or find) a User with that email, role PLAYER
    - Move every tournament Anna has played under your account to her account
    - Move her claimed PlayerProfile (if any) to her account
    - Send Anna a one-tap login link to her new email

  This action is logged. You will keep your own User but no longer
  see Anna's tournaments on /me or her profile under /account/profile.

                             [Cancel]  [Split off →]
```

**Endpoint:** `POST /api/account/players/[profileKey]/split`

**Body:** `{ email: string, name?: string }`

**Authorization:** caller must own at least one Player row whose derived `profileKey === [profileKey]`. ADMIN can do this for any user (admin override path).

**Logic** (`src/lib/profile/split-player.ts`, transactional):

1. Resolve target Player rows: `Player.findMany({ where: { userId: caller.id, /* derive matches profileKey */ }})` — there may be N (one per tournament).
2. Resolve target `PlayerProfile.findUnique({ where: { profileKey } })` — may be null (unclaimed) or claimed by caller.
3. **Reject** when:
   - The PlayerProfile is claimed by *another* user (not caller, not unclaimed) — wrong owner.
   - The new email already belongs to a User who has *another* claimed PlayerProfile that the caller is unauthorized for — collision risk; surfaces as "this email already has a different player attached; please use a fresh email or contact support."
   - The new email matches the caller's own email — that's a no-op (split to self).
4. **Find-or-create** target User:
   - If `User.findUnique({ email })` returns null → create with `role: PLAYER`, `passwordHash: null` (Phase C).
   - If exists, role must be `PLAYER` (refuse if `ARBITER`/`ADMIN` — those are different identities). Re-use without modification.
5. **Transfer**:
   - `Player.updateMany({ where: { id: { in: targetPlayerIds } }, data: { userId: targetUser.id, email: newEmail } })`. Email is updated so future tournament-portal magic-links go to the kid, not the trainer.
   - If a `PlayerProfile` exists with this profileKey and `claimedByUserId === caller.id`: `playerProfile.update({ claimedByUserId: targetUser.id })`. If unclaimed: `playerProfile.update({ claimedByUserId: targetUser.id, consent: "OPT_IN" })`.
6. **Audit**: write a `JobRun` row with `kind = "PLAYER_SPLIT"`, `metadata = { profileKey, fromUserId, toUserId, playerCount, callerId, callerRole }` so admin can trace.
7. **Welcome email** to the new email: passwordless `USER_AUTH` magic-link via Phase C plumbing — copy says "Your account has been set up by {caller.name}. Click to sign in." Locale follows `Player.preferredLocale` of the most recent Player row.
8. **Response**: `{ ok: true, newUserId: targetUser.id, transferred: { players: N, profileClaim: boolean } }`.

**Edge cases handled in tests:**

- Split when target profile is unclaimed → claim transfers cleanly to the new user.
- Split when target profile is already claimed by caller → claimedByUserId reassigned.
- Split when new email belongs to an existing PLAYER User (the kid already had an account from elsewhere) → merge into that User.
- Split when new email belongs to ARBITER/ADMIN → 409 with "this email is already used for an arbiter account."
- Split when caller has no Player rows for that profileKey → 403.
- Split-to-self (caller's own email) → 400 "no-op".
- Concurrent splits on the same profileKey → second one wins; first's transaction sees an updated state and may fail on a not-found check — surfaces as 409.

**Tests** (TDD, `src/lib/profile/__tests__/split-player.test.ts`):

- All edge cases above as table-driven cases against a mocked Prisma.
- Idempotency: re-issuing the same split when state is already split → 409 (no Player rows for caller match).
- The transactional guarantee — if the email send fails, the split DB write must still succeed (welcome email is best-effort, retried out-of-band).

### Tests
- Unit: `findOrCreatePlayerUser(email)` — idempotent
- Unit: `linkRegistrationToUser(registration, user)`
- Unit: `autoClaimMatchingProfile(player, user)` — handles already-claimed-by-other case
- Mock-DB: registration POST creates User on first call, links on second
- Backfill script: idempotent (run twice → identical state)
- E2E (`e2e/tests/api/auto-user-on-registration.spec.ts`): register email A in tournament X, register same email in tournament Y → `/me` lists both, both link to same `User.id`
- E2E (`e2e/tests/ui/me-page.spec.ts`): role × viewport × locale matrix

---

## Phase C — Passwordless `PLAYER` authentication

### C1. Schema migration `passwordless_player`

```prisma
model User {
  // … existing fields …
  passwordHash String?    // was String, now nullable
}

enum MagicLinkScope {
  TOURNAMENT_PORTAL
  PROFILE_CLAIM
  WALK_IN_PORTAL
  USER_AUTH                // NEW
}
```

No new tables. `MagicLinkToken.email` is sufficient to identify the User.

### C2. Magic-link helpers

In `src/lib/magic-link.ts`:

```ts
export async function createUserAuthToken(email: string): Promise<{ token: string } | { error: string }> {
  // Reuse rate-limit pattern (3/hour per email, MAX_TOKENS_PER_HOUR).
  // Persist with scope=USER_AUTH, no tournamentId.
}

export async function verifyUserAuthToken(rawToken: string): Promise<{ email: string } | null> {
  // Hash, find by tokenHash, validate scope=USER_AUTH, single-use (delete on read).
}
```

Same hash + rate-limit pattern as `createMagicLinkToken`.

### C3. Email-link auth endpoints

**Request**: `POST /api/auth/email-link/request` (`src/app/api/auth/email-link/request/route.ts`)

- Body: `{ email }`
- Look up User → only `PLAYER` accepted (`ARBITER`/`ADMIN` keep credentials login)
- Mint token via `createUserAuthToken(email)`
- Send email with one-click URL: `${baseUrl}/api/auth/email-link/verify?token=${token}`
- Returns `{ ok: true }` regardless of whether the email matched (no info-leak — same as forgot-password's "always success" pattern)

**Verify**: `GET /api/auth/email-link/verify?token=X` (`src/app/api/auth/email-link/verify/route.ts`)

- Validates token + consumes it
- Mints a NextAuth-compatible JWT directly via `next-auth/jwt`'s `encode()`:
  ```ts
  import { encode } from "next-auth/jwt";

  const token = await encode({
    secret: process.env.NEXTAUTH_SECRET!,
    token: { sub: user.id, email: user.email, role: "PLAYER", name: user.name },
    salt: process.env.NEXTAUTH_SALT ?? "next-auth.session-token",
  });
  cookieStore.set("next-auth.session-token", token, { httpOnly: true, sameSite: "lax", secure: prod, path: "/" });
  ```
- Redirects to `/me` (or `?next=` URL when provided)

This avoids adding NextAuth's `EmailProvider` (which requires a database adapter for `VerificationToken` rows; the project uses JWT sessions without an adapter). The custom magic-link table already exists, has the right scoping, and is the natural fit.

### C4. Login page tabs

`src/app/login/page.tsx` becomes tabbed:

```
┌─────────────────┬─────────────────┐
│  Magic link     │  Password       │  ← tabs
└─────────────────┴─────────────────┘
       │
       ▼
  Email: [_______________________]
                  [ Send link ]

  We'll email you a one-tap login link.
  No password needed for player accounts.
```

`Magic link` tab is default. `Password` tab is for ARBITER + ADMIN. Form submits to `/api/auth/email-link/request` (magic) or `signIn("credentials", ...)` (password).

### C5. Credentials provider gating

`src/lib/auth.ts` — extend `authorize()`:

```ts
async authorize(credentials) {
  const user = await db.user.findUnique({ where: { email: credentials.email }});
  if (!user) return null;
  if (user.passwordHash === null) return null;     // PLAYER — credentials path closed
  const ok = await bcrypt.compare(credentials.password, user.passwordHash);
  return ok ? { id: user.id, email: user.email, role: user.role } : null;
}
```

### C6. Forgot-password adjustment

`src/app/api/auth/forgot-password/route.ts`:

- If the email matches a `PLAYER`, return success with a different message in the response body (e.g. `{ ok: true, hint: "playerEmailLink" }`) — the form translates that into "Check your inbox — we sent you a sign-in link instead." Behind the scenes, the endpoint mints a `USER_AUTH`-scoped magic-link token instead of a `PasswordResetToken`.
- `ARBITER` / `ADMIN` flow unchanged.

### C7. Drop the unknowable-password hack

In `src/app/api/public/profile/claim/route.ts` and `src/app/public/profile/claim/confirm/page.tsx`:

```ts
// Before:
passwordHash: await unknowablePasswordHash(),

// After:
passwordHash: null,
```

Delete `unknowablePasswordHash()` function entirely.

### C8. Admin user-management UI

`src/components/admin/user-table.tsx` and the create/edit forms:

- When role is `PLAYER`, hide the password field (admin can't set one)
- "Send magic-link" button (calls `/api/auth/email-link/request` for that user) replaces the "Reset password" button for `PLAYER` rows
- Existing `ARBITER`/`ADMIN` flow unchanged

### Tests
- Unit: `createUserAuthToken` / `verifyUserAuthToken` round-trip; rate limit; secret rotation invalidates tokens
- Mock-DB: PLAYER login attempt with credentials → 401; PLAYER login attempt with magic-link → 200 + cookie set
- Mock-DB: ARBITER login with credentials → 200; ARBITER attempting magic-link → 401 (with explanation)
- E2E (`e2e/tests/ui/passwordless-login.spec.ts`): claim → check inbox stub → click link → land on `/me` with session
- E2E (`e2e/tests/api/email-link-rate-limit.spec.ts`): 4th request in an hour → 429

---

## Cross-cutting

### Tournament-type matrix (all 7)

Every type works identically — `Player.userId` is type-agnostic, `/me` lists rows of any type. Verified explicitly in B7's tests.

| Feature | SWISS | RR | WAM | KO | SWISS_TEAM | RR_TEAM | KO_TEAM |
|---|---|---|---|---|---|---|---|
| `Player.userId` link | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `/me` lists row | ✓ | ✓ | ✓ | ✓ | ✓ (per-board) | ✓ (per-board) | ✓ (per-board) |
| Career DWZ | merges Pairing + BoardPairing across all 7 |  |  |  |  |  |  |
| Email-link login | unrelated to tournament type — operates on `User` |  |  |  |  |  |  |

### i18n

New namespaces:
- `auth.emailLink.*` — request/sent/check-inbox/expired
- `me.*` — page strings, section headings, empty states
- `playerProfile.welcomeBack.*` — banner shown to returning players at registration
- `nav.rolePlayer` — replaces `nav.roleViewer`
- Help-content updates: "VIEWER (read-only)" → "PLAYER (registered tournament players, system access read-only)"

DE values are hand-translated. `Spieler` / `Anmeldelink` / `Mein Bereich`.

### UI/UX QA matrix (mandatory per project memory)

| Page | Roles | Viewports | Locales | Auth state |
|---|---|---|---|---|
| `/login` (with tabs) | anonymous | 360, 768, 1280, 1920 | de, en | none |
| `/me` | PLAYER (with 0/1/2/5/20 tournaments) | 360, 768, 1280 | de, en | PLAYER session |
| `/me` redirect on missing role | ADMIN, ARBITER | n/a | n/a | session — redirect to /admin or /tournaments |
| `/account/profile` Player tab (cross-link to /me) | PLAYER, ARBITER (also player), ADMIN | 1280 | de, en | session |
| `/public/players/[slug]` (with career chart + lifetime stats) | anonymous, PLAYER | 360, 768, 1280, 1920 | de, en | none + claimed |
| Registration with "welcome back" banner | anonymous returning | 360, 768, 1280 | de, en | n/a |
| Email-link request form | anonymous | 360, 768 | de, en | n/a |
| Email-link verify (redirect-only route) | anonymous → PLAYER | n/a | n/a | sets session cookie |
| Admin user-table (PLAYER row with magic-link button) | ADMIN | 1280, 1920 | de, en | ADMIN session |

Plus:
- **axe-core a11y** scan on every new public page; zero serious/critical
- **Playwright snapshots** at four viewports × two locales for `/me`, `/login`, `/public/players/[slug]`
- **Sceptical heuristic sweep**: keyboard-only nav, focus rings, contrast, screen-reader landmarks, locale fallback, "no tournaments yet" empty state
- **Pagination scope rule**: `/me` Past Tournaments paginates at 50 (cross-tournament aggregator scope)

### Testing strategy (TDD per project memory)

**Tests first, implementation second.** Co-located in `src/.../__tests__/`. Real-world DSB TRF fixtures from the player-journey-bundle reused — same `e2e/fixtures/real-trf/` set.

Phase 0 tests are mostly **rename verification** — the existing test suite continues to pass, plus an added integration test that validates `enum UserRole` includes `PLAYER` and excludes `VIEWER` (one assertion in `src/lib/__tests__/auth-helpers.test.ts`).

Phase A unit tests already enumerated in §A above.
Phase B unit + mock-DB tests already enumerated in §B above.
Phase C unit + integration tests already enumerated in §C above.

E2E (Playwright, `e2e/tests/{api,ui}/`) coverage list:
- `e2e/tests/api/role-enum-rename.spec.ts`
- `e2e/tests/api/auto-user-on-registration.spec.ts`
- `e2e/tests/api/cross-tournament-link.spec.ts`
- `e2e/tests/api/email-link-rate-limit.spec.ts`
- `e2e/tests/api/split-player.spec.ts` — trainer registers 3 kids → splits one off → all three User states correct, welcome email logged
- `e2e/tests/api/split-player-conflict.spec.ts` — split into existing-arbiter email → 409
- `e2e/tests/ui/profile-page-deep.spec.ts`
- `e2e/tests/ui/me-page.spec.ts` — multi-player layout for trainer
- `e2e/tests/ui/passwordless-login.spec.ts`
- `e2e/tests/ui/login-tabs-by-role.spec.ts`
- `e2e/tests/ui/admin-player-row.spec.ts`
- `e2e/tests/ui/split-player-flow.spec.ts` — full UI: trainer-of-3 logs in → /account/profile → modal split-off-Anna → Anna logs in via emailed link → /me shows only Anna's tournaments

---

## Phase ordering and ship sequencing

| Phase | Branch | Schema migration | Risk | Ship order |
|---|---|---|---|---|
| 0 | `chore/rename-viewer-player` | `rename_viewer_to_player` (1-line ALTER TYPE) | Low — pure rename | First |
| A | `feat/returning-player-recognition` | None | Low — pure additions | Second |
| B | `feat/player-userid-link` | `add_player_user_link` + backfill script | Medium — schema + new auth path | Third |
| C | `feat/passwordless-player-auth` | `passwordless_player` (nullable `passwordHash` + `USER_AUTH` enum) | Medium — auth surface change, login UI | Fourth |

Each phase ships independently and is reversible. Phase 0 unblocks the rest by establishing the correct vocabulary in code + tests.

**Suggested cadence:** Phase 0 + A in one PR (no schema), Phase B in its own PR (schema + backfill), Phase C in its own PR (auth surface).

---

## Files to be modified or created (consolidated)

**Phase 0 — modify:**
- `prisma/schema.prisma` (enum value)
- ~22 source files string-replace `VIEWER → PLAYER` (already enumerated above)
- `messages/de.json`, `messages/en.json` (rolePlayer key + value, help content)

**Phase A — new:**
- `src/lib/profile/career-dwz.ts` + tests
- `src/lib/profile/lifetime-stats.ts` + tests
- `src/components/profile/lifetime-stats-card.tsx`

**Phase A — modify:**
- `src/components/dwz/dwz-history-chart.tsx` (accept career-shape input)
- `src/app/public/players/[slugOrId]/page.tsx`
- `src/app/api/public/tournaments/[slugOrId]/register/route.ts` (returning-player detection)
- `src/components/public/registration-form.tsx` (welcome-back banner)
- `src/app/public/tournaments/[slugOrId]/portal/portal-client.tsx` (claim CTA)

**Phase B — new:**
- `prisma/migrations/{ts}_add_player_user_link/migration.sql`
- `scripts/backfill-player-userids.ts`
- `src/app/(dashboard)/me/page.tsx`
- `src/components/me/active-tournaments-card.tsx`, `past-tournaments-card.tsx`, `career-summary-card.tsx`, `players-in-care-card.tsx`
- `src/lib/profile/user-resolver.ts` (`findOrCreatePlayerUser(email)`, `autoClaimMatchingProfile(player, userId, relationship)`)
- `src/lib/profile/split-player.ts` + tests
- `src/app/api/account/players/[profileKey]/split/route.ts`
- `src/components/account/split-player-modal.tsx`

**Phase B — modify:**
- `prisma/schema.prisma` (`Player.userId`, reverse relation)
- `src/lib/portal-auth.ts` (third cookie variant)
- `src/app/api/public/tournaments/[slugOrId]/portal/route.ts` (resolve via userId)
- `src/app/api/public/tournaments/[slugOrId]/register/route.ts` (auto-create User)
- `src/app/api/tournaments/[id]/registrations/[registrationId]/route.ts` (set Player.userId on approval)
- `src/app/api/public/profile/claim/route.ts`, `src/app/public/profile/claim/confirm/page.tsx` (deduplicate User-create)
- `src/app/login/page.tsx` (post-login redirect by role)

**Phase C — new:**
- `prisma/migrations/{ts}_passwordless_player/migration.sql`
- `src/app/api/auth/email-link/request/route.ts`
- `src/app/api/auth/email-link/verify/route.ts`
- `src/components/auth/email-link-form.tsx`

**Phase C — modify:**
- `prisma/schema.prisma` (`User.passwordHash` nullable, `MagicLinkScope.USER_AUTH`)
- `src/lib/magic-link.ts` (`createUserAuthToken`, `verifyUserAuthToken`)
- `src/lib/auth.ts` (Credentials provider rejects when `passwordHash` is null)
- `src/app/api/auth/forgot-password/route.ts` (PLAYER → email-link instead)
- `src/app/login/page.tsx` (tabbed UI)
- `src/app/api/public/profile/claim/route.ts` + `claim/confirm/page.tsx` (drop unknowable-hash, set `passwordHash: null`)
- `src/components/admin/user-table.tsx` (per-row magic-link button for PLAYER, hide password field)
- `messages/(de,en).json` (auth.emailLink namespace, login tabs)

**Tests** — every phase contributes co-located unit tests + the E2E specs listed above.

---

## Verification (end-to-end)

1. **Phase 0**: `npm test && npm run lint && npx tsc --noEmit` clean. `grep -rn "\\bVIEWER\\b" src prisma | grep -v generated` returns 0 hits.
2. **Phase A migration**: none. Visit `/public/players/fide-12345001` after seed → career chart renders with 2+ tournaments, lifetime-stats card visible. Submit a registration with a returning email → server response includes welcome-back hints; form shows banner.
3. **Phase B migration**: `npx prisma migrate dev --name add_player_user_link` then `npx tsx scripts/backfill-player-userids.ts` (idempotent — second run reports zero links). Register with a brand-new email → User created with `role=PLAYER`, Player linked. Register the same email in a second tournament → second Player row links to the same User. Visit `/me` → both tournaments listed.
4. **Phase C migration**: `npx prisma migrate dev --name passwordless_player`. As a freshly-claimed PLAYER, attempt `signIn("credentials", { email, password: "anything" })` → 401. Submit `POST /api/auth/email-link/request { email }` → email body printed to console (dev SMTP fallback) contains a one-click URL → click → land on `/me` with session cookie. As ARBITER, the credentials path remains operative.
5. **Cross-cutting**: axe-core scan on `/login`, `/me`, `/public/players/[slug]`; Playwright snapshots match goldens at 360 / 768 / 1280 / 1920 in `de` and `en`. CLI `npm run dev:magic-link` (existing dev tool) keeps working — it operates on TOURNAMENT_PORTAL scope, unrelated to the new USER_AUTH scope.
6. **Seed updated**: `prisma/seed/journey-bundle.ts` is updated so that `seed-arbiter@test.com` keeps `role=ARBITER`, the auto-User-creation path is exercised by registering a fresh email at the showcase tournament, and the test-account banner adds a `PLAYER` row with the email-link login URL.
7. **Manual journey**, in `de` then `en`:
   - **First-time player**: register at `test-journey-showcase` with `anna@example.com` → "PLAYER User created" log line → `/login` → magic-link tab → enter email → click console link → `/me` shows the tournament.
   - **Returning player**: register `anna@example.com` in a second tournament → registration form shows welcome-back banner → submit → `/me` lists both tournaments → public profile shows merged career DWZ.
   - **Trainer-of-three**: register `coach@x.com` with three kids in the showcase → trainer logs in via magic-link → `/me` shows multi-player card layout (3 kids, each with their tournaments) → `/account/profile` shows three rows under "Players in your care" → click "Split off" on Anna's row, enter `anna.k@gmail.com` → Anna receives login link → Anna logs in → her `/me` shows only her own tournaments → trainer's `/me` now shows two kids.
   - **Admin manages PLAYER**: log in as admin → `/admin/users` → click `Send magic link` on Anna's row → console log shows the URL. → admin can also perform a Split via the user-detail panel.
   - **PLAYER tries password**: `/forgot-password` with Anna's email → response message says "we emailed you a sign-in link" (not a password-reset link) → console URL is a `USER_AUTH` magic-link.
   - **Split-conflict edge**: trainer attempts to split a kid into `existing-arbiter@x.com` → 409 with explanatory message; UI suggests another email.

---

## Open questions answered along the way (recorded for traceability)

- **Why a custom magic-link USER_AUTH scope and not NextAuth's `EmailProvider`?** EmailProvider requires a database adapter for VerificationToken rows. The project uses JWT sessions without an adapter. Adding the adapter just for VerificationToken would be heavier than reusing the existing `MagicLinkToken` table (which already has the right shape).
- **Why nullable `User.passwordHash` instead of a sentinel value?** Sentinel is fragile (someone could happen to set their password to that exact bcrypt hash). NULL is unambiguous and makes the credentials provider's gate (`if passwordHash is null → reject`) explicit.
- **Why a separate `/me` page instead of folding into `/account/profile`?** `/account/profile` is settings (edit your bio, claim aliases, manage profiles). `/me` is dashboard (what's happening *now* with my tournaments). Different jobs, different surfaces. Cross-link both ways.
- **Why rename `VIEWER → PLAYER` instead of removing the role outright?** Anonymous browsing is already public. The role still exists because it carries semantic meaning: "this email belongs to a known player who has registered for tournaments here." It also gates auth-helper checks (`role === "PLAYER"` denies tournament edits). Removing it would mean every logged-in non-admin/arbiter is unconstrained — wrong default.
- **Cookie convergence**: when both `userId` and `email` cookies are present, `userId` wins. When the User logs out, the user-scoped cookie clears but tournament-scoped magic-link cookies persist (they have separate expiry). Re-logging in via email-link mints a fresh user-scoped cookie. No conflict.
- **What if a User claims a profile that another User has already claimed?** The email-claim flow's birth-year gate makes collisions improbable. When they happen, the second claim is rejected with a "this profile is already linked to another account; contact support" message. Out of scope here; admin-side conflict resolution UI is a follow-up.
- **Is there a 1:1 between PlayerProfile and email?** No — explicitly. Multiplicity is documented in the Context "Multiplicity — the key model" section. One email → one User → many Player rows (one per tournament-entry the user has registered, possibly for themselves and/or for others) → many PlayerProfiles claimable (one per *player* identity, gated by `registrantRelationship`).
- **Why doesn't auto-claim run for PARENT/COACH relationships?** Because the player (kid / student) is a distinct human whose future autonomy must be preserved. If the parent auto-claimed at registration, a 16-year-old growing into independent play would have no path to take over their own profile without a parental hand-off. The explicit "Claim this player's profile" action in `/account/profile` Player tab makes the guardian relationship a deliberate signal, and the platform can treat such claims as guardianship rather than ownership for future features (e.g., transfer-on-majority).
- **What about a kid who graduates and now wants their own User?** Phase B §B11 ("Split a player off into their own User account") handles this: the parent/trainer enters the kid's new email on `/account/profile` and clicks "Split off". The kid's Player rows + claimed PlayerProfile transfer to the new User; the new User is created (passwordless per Phase C) and receives a one-tap login link. The trainer keeps their own User and remaining players. Admin can also perform splits as an override.
- **Why an explicit "Split off" button instead of editing the Player row's email?** Editing a Player.email field shouldn't surprise-create a new User — the action is too consequential to be implicit. Clear button + modal makes the guardianship handoff a deliberate, audit-logged event.
- **What if the new email already has a User?** Three sub-cases: (1) PLAYER User with no claim conflict → merge. (2) PLAYER User with a different already-claimed PlayerProfile → 409 "different player attached". (3) ARBITER/ADMIN → 409 "this email is already an arbiter account, choose another." See §B11 logic step 4.
- **Is there a 1:1 between PlayerProfile and email?** No — explicitly. Multiplicity is documented in the Context "Multiplicity — the key model" section. One email → one User → many Player rows (one per tournament-entry the user has registered, possibly for themselves and/or for others) → many PlayerProfiles claimable (one per *player* identity, gated by `registrantRelationship`). Splits move a single profileKey's worth of Players + claim to a different User.
- **Audit trail for splits?** Yes — `JobRun` rows with `kind = "PLAYER_SPLIT"` and metadata `{profileKey, fromUserId, toUserId, playerCount, callerId, callerRole}` so admins can reconstruct who moved what when. JobRun infrastructure already exists (`prisma/schema.prisma:232`, used by DWZ-sync etc.) — reuse rather than introduce a new audit table.
- **Welcome-email locale on split?** Follow `Player.preferredLocale` of the most recent transferred Player row. Falls back to `de` per the project default.
- **Concurrency on splits?** Last-writer-wins. Two trainers attempting to split the same profileKey simultaneously: first transaction transfers the claim, second fails its precondition check (the PlayerProfile is no longer `claimedByUserId === caller.id`) and returns 409. Documented in tests.
- **Why doesn't auto-claim run for PARENT/COACH relationships?** Because the player (kid / student) is a distinct human whose future autonomy must be preserved. If the parent auto-claimed at registration, a 16-year-old growing into independent play would have no path to take over their own profile without an explicit guardianship hand-off (§B11 Split). The explicit "Claim this player's profile" action in `/account/profile` Player tab makes the guardian relationship a deliberate signal, and Split lets that signal be reversed when the kid is ready.
