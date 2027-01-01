# Role separation: VIEWER stub + SUPER_ADMIN promotion

> **Superseded in part by [one-account.md](one-account.md):** the roles PLAYER, VIEWER and ARBITER are one account now; the admin tier below still holds.

> **Status: SHIPPED (with VIEWER as a reserved stub).** Adds `VIEWER` and
> `SUPER_ADMIN` to `enum UserRole`, splits "admin" into a two-tier model
> (ADMIN can manage tournaments/users; SUPER_ADMIN can promote others into
> the admin tier and access system-level routes), and reserves `VIEWER` for a
> future read-only role. No user-facing flow grants VIEWER in this PR.

## The five roles

| Role | Tournament create | Tournament edit (own) | View any tournament (read-only) | Events manage | Rating-list import | `/admin/*` UI + API | Promote others to ADMIN/SUPER\_ADMIN | `/api/admin/system`, `/api/admin/jobs/backup-purge` |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **VIEWER** *(stub)* | — | — | — | — | — | — | — | — |
| **PLAYER** | — | — | — | — | — | — | — | — |
| **ARBITER** | yes | yes | yes (READ\_ONLY) | yes | yes | — | — | — |
| **ADMIN** | yes | yes (any) | yes (as OWNER) | yes (any) | yes | yes | — | — |
| **SUPER\_ADMIN** | yes | yes (any) | yes (as OWNER) | yes (any) | yes | yes | yes | yes |

### Scoped grants (team leagues, Phase 5 — `docs/plans/team-leagues.md`)

Not roles: rows that grant one account rights on one team or one club, held
by an account of any role (typically PLAYER). They add nothing outside their
own routes and are never satisfied by a tournament permission or READ\_ONLY.

| Grant | Granted by | What it allows | Guard |
| --- | --- | --- | --- |
| `TeamOfficial` CAPTAIN / DEPUTY | invitation by the division's director, or by a CLUB\_ADMIN of the team's club (never the club's creator or the admin tier as such — see "Who manages a team's officials") | the team's matches: submit the lineup (a rule violation goes to the director as an open block), enter board results, confirm or dispute the other side's entry, request / consent to postponements (league-mode divisions only); see the team's officials (names only: no address, no user id) | `requireTeamOfficialAccess(teamId)` |
| `TeamOfficial` MAIL\_RECIPIENT | same | read the team's matches; receives the "awaits confirmation" mails | `requireTeamOfficialAccess(teamId, { roles })` |
| `ClubOfficial` CLUB\_ADMIN | invitation by another CLUB\_ADMIN of the club or the admin tier; the club's creator only for the first admin (while the club has none) | the club's data and venues, its squad list (entries stay PENDING for the director), its admins and the officials of the club's teams; the club's contact data | `requireClubOfficialAccess(clubId, { allowOwner })`; its admins: `requireClubAdminsManager(clubId)` |

The division's director (tournament OWNER / FULL collaborator) approves,
corrects and sets official scores through the tournament routes
(`requireTournamentAccess`). A foreign arbiter has no read tier on a
league-mode division at all (final review B2, below): he sees it through its
public pages. Personal API tokens: the captain's match steps are plain
mutations (usable with a write-scoped token); granting / revoking officials
and accepting an invitation are classified in `src/lib/api-token/scope.ts`
(destructive / cookie-only). The MCP catalogue lists the captain and club
routes in the `player` tier: no global role satisfies a scoped grant on its
own, so the lowest role that can hold one is the tier, and the REST guard
decides (Phase 5 review m27).

**Who manages a team's officials** (Phase 5 review m8, final review B3). The
division's director (`requireTournamentAccess` on the team's division), or a
CLUB\_ADMIN of the club the team is linked to — only where the director
delegated the team to the club's admins explicitly: the "Delegate this team to
the club's admins" box of the team-club dialog (`Team.clubAdminsDelegated`,
default off). Linking a team to a club is no delegation. Unticking the box, or
linking the team to another club or none, ends it and removes the officials
and open invitations the club's side granted the team (granter not the
division's owner, a collaborator or the admin tier). A rollover carries the
delegation with the officials; a copy, a restore (except back to the same
team and club) and a push never set it.

**A club's admins** (final review B3). CLUB\_ADMINs are appointed by the
club's CLUB\_ADMINs or the admin tier (`requireClubAdminsManager`). Creating
a `LeagueClub` row grants nothing: its creator appoints no club admin, not
even the first one (`403 clubAdminsByAdmins`), and reaches a team's officials
only as a director of its division.

**Squad lists** (final review B3). A club's squad list of a season: the
season's directors always; a CLUB\_ADMIN only while a team of the club is
delegated in a division of that season and the season has not been rolled
over (`clubAdminsDelegatedInSeason`); new and changed entries wait for the
director's approval.

**Invitations** (review M7, m3, m5). An invitation is bound to the invited
address: a signed-in account whose normalized e-mail differs is refused
(`403 inviteOtherAccount`, the invited address masked on the server, the
account in use named) and a new account must give the invited address. Every
acceptance writes an audit row (team: `TEAM_UPDATED` on the division; club:
`AdminAuditEvent USER_UPDATED` with `payload.leagueClubOfficial`) and sends
one mail to the inviter. Removing a club admin revokes the invitations they
sent that are still open. Final review M2: registration verifies no address,
so an account of the invited address may have been registered by someone
else who is still signed in. An invitation is therefore accepted into an
existing password account only once its address is confirmed
(`User.addressConfirmedAt`, stamped by a password reset through the mailed
link and by an account created through an invitation; passwordless accounts
sign in only through mailed links and count as confirmed) — otherwise
`409 inviteConfirmAddress` explains the reset. The scoped league grants (team
officials, club admins: `requireTeamOfficialAccess`,
`requireClubOfficialAccess`, the `/league/my` pages) honour only cookie
sessions signed in after that confirmation (`session.user.signedInAt`, set at
sign-in; `401 officialSessionStale`); API tokens minted before are revoked by
the reset. Limits: 3 per hour per inviter and address, 10 per
hour per address, 20 per hour per inviter.

**Grants end with the season** (review m9). An official of a withdrawn team,
of a COMPLETED division, or of a season that was rolled over (the season has a
next season) still reads the team and its matches but can no longer act
(`403 officialGrantEnded`, with the reason). A rollover carries the officials
to the same club's team in the next season (the rollover dialog's
"Carry the team officials over", default on); a plain tournament copy never
carries officials.

**Checkout** (review m2). While a division is checked out to the offline app
nobody changes its officials online — the director, the club admin and the
invitation acceptance alike (409 TOURNAMENT_CHECKED_OUT); reads continue.

Notes on capabilities:

* **ARBITER read-only access** (see `docs/plans/arbiter-read-only-access.md`):
  every ARBITER may *view* every tournament — full dashboard detail with all
  edit controls hidden. Implemented as a parallel read tier:
  `TournamentReadAccess = PermissionLevel | "READ_ONLY"` with
  `checkTournamentReadAccess()` / `requireTournamentReadAccess()` in
  `src/lib/auth-helpers.ts`. **Invariant:** `checkTournamentPermission` and
  `requireTournamentAccess` (the mutation guard) are unchanged and must never
  return/accept READ_ONLY — every POST/PUT/PATCH/DELETE keeps returning 403
  for foreign arbiters. Excluded from the read tier (still 403 on GET):
  `audit`, `collaborators`, `backups`, `export/backup`, `registrations`,
  `check-ins`. The root tournament GET strips `registrationToken` and the
  owner's email for READ_ONLY callers.
  **Exception — league-mode divisions** (team leagues, final review B2): a
  team tournament with `leagueLineups` (`isLineupDivision`) gives a foreign
  arbiter no read tier — `readAccessFromPermission` answers null, so every
  read-tier GET is 403 and the dashboard layout sends him to the public view.
  Registration offers ARBITER to anyone, and such a division holds what its
  public pages hold back: the other team's lineup before release (a captain
  with a second, ARBITER account would read it before submitting his own),
  captain results awaiting approval, the director's internal remarks, the
  squad players a one-sided lineup materialised. Per-surface projection was
  not an option: the dashboard pages read the tables, rounds, players and
  exports directly. A collaborator the director invited keeps his
  permission. In other league divisions (no lineups) READ\_ONLY stays, with
  the director's remark replaced by the public one (match and fixtures GETs)
  and no user ids in the postponement list.

* **PLAYER** owns their own player rows, can claim a `PlayerProfile`, and (via
  the parent/trainer multi-profile flow already in master) may hold several
  unclaimed `Player.userId` links on behalf of children or coached athletes.
  The `/me` page surfaces a per-`PlayerCard` "split off" affordance so a
  child's data can be moved into its own PLAYER account when they're old
  enough to manage it themselves.
* **VIEWER** is a placeholder. The enum value exists, the auth helpers and
  navigation links treat it the same as PLAYER (no manage routes), but
  there is **no signup path and no admin-UI affordance to grant VIEWER** in
  this PR. A follow-up will ship the user-facing flow (read-only access to
  a specific tournament's portal, granted by ARBITER from the
  collaborators screen). This PR reserves the name so the follow-up
  doesn't have to re-shuffle the enum order or migrate data again.
* **ADMIN** can create users with role ARBITER, PLAYER, or VIEWER, and edit
  the role of any non-ADMIN/non-SUPER\_ADMIN user. ADMIN cannot grant
  ADMIN or SUPER\_ADMIN, and cannot edit or delete a row whose current role
  is ADMIN or SUPER\_ADMIN. (`isSystemAdmin = true` rows are also blocked
  for backward compat with the bootstrap heal loop.)
* **SUPER\_ADMIN** is the only role that can promote/demote to/from
  ADMIN or SUPER\_ADMIN. Required for `/api/admin/system` (leaks env-var
  presence) and `/api/admin/jobs/backup-purge` (destructive).

## Bootstrap & promotion rules

* `src/lib/bootstrap-admin.ts` seeds the first SUPER\_ADMIN row from
  `admin.yml` (or `ADMIN_EMAIL`/`ADMIN_PASSWORD` env vars). The row has
  `isSystemAdmin = true` AND `role = 'SUPER_ADMIN'`. Both flags are
  idempotent: re-running bootstrap heals an existing row that lost either.
* The legacy heal path (`isSystemAdmin = true` but `role = 'ADMIN'`) is
  preserved — bootstrap will heal it to `role = 'SUPER_ADMIN'`. This
  matches the migration step below.
* No other code path may set `role = 'SUPER_ADMIN'`. The admin user-management
  API rejects POST/PATCH with `role: "SUPER_ADMIN"` unless the caller is
  already SUPER\_ADMIN.

## Migration impact

A single migration, `add-viewer-and-superadmin-roles`, performs two atomic
changes:

1. **Enum additions**: `ALTER TYPE "UserRole" ADD VALUE 'SUPER_ADMIN'` and
   `ADD VALUE 'VIEWER'`. Postgres permits adding enum values without
   rewriting existing rows.
2. **Data migration**: `UPDATE "User" SET role = 'SUPER_ADMIN' WHERE
   "isSystemAdmin" = true`. Promotes the existing bootstrap admin(s) so the
   route gating below doesn't lock out the legacy operator on day 1.

**Production impact statement:**

* *Data preserved*: all existing rows. No drop, no rename, no fk re-write.
* *Locks*: `ALTER TYPE ... ADD VALUE` takes a brief ACCESS EXCLUSIVE lock on
  the type itself (sub-second). The `UPDATE` touches only the small number of
  bootstrap admin rows (typically 1) and uses the standard ROW EXCLUSIVE
  lock. No table-scan, no long lock.
* *Rollback*: Postgres does not natively support removing an enum value.
  Rollback path: keep the migration in place and revert the application
  code; the unused `VIEWER`/`SUPER_ADMIN` values are harmless. If a hard
  rollback is required, `UPDATE "User" SET role = 'ADMIN' WHERE role =
  'SUPER_ADMIN'` then ship a fresh migration with a new enum type (rename
  dance: `ALTER TYPE "UserRole" RENAME TO "UserRole_old"; CREATE TYPE
  "UserRole" AS ENUM (...); ALTER TABLE "User" ALTER COLUMN role TYPE
  "UserRole" USING role::text::"UserRole"; DROP TYPE "UserRole_old";`).
  Not needed for this change.
* *Application impact*: the route gating in step 5 of this plan REQUIRES the
  data migration to run first — otherwise the bootstrap admin (now ADMIN,
  not SUPER\_ADMIN) cannot access `/api/admin/system` after deploy. The
  combined enum-add + data-update in one migration is what makes that
  atomic.

## What's in this PR

* `prisma/schema.prisma` — `enum UserRole` extended; `prisma migrate dev
  --name add-viewer-and-superadmin-roles`.
* `src/lib/auth-helpers.ts` — `canManageTournaments(role)` helper;
  `requireSuperAdmin()` mirror of `requireAdmin()`. All `role === "PLAYER"`
  checks switched to the helper so VIEWER falls into the same bucket.
* `src/components/nav/nav-links.ts` — `getDashboardLinks(role)` filters out
  Events, Rating Lists, and Admin for PLAYER/VIEWER. Navbar passes the
  session role.
* `src/app/(dashboard)/tournaments/page.tsx` — arbiter affordances (TRF
  import, backup import, New Tournament, empty-state CTA) hidden for
  PLAYER/VIEWER.
* `src/app/(dashboard)/events/page.tsx` — "Create new event" hidden for
  PLAYER/VIEWER.
* `src/app/(dashboard)/tournaments/[id]/layout.tsx` — when permission is
  `null`, redirect to the public tournament view (was a silent 200 with
  arbiter UI shell).
* `src/app/register/page.tsx` — redirect by role after registration:
  PLAYER → `/me`, ARBITER → `/tournaments`, ADMIN/SUPER\_ADMIN → `/admin`.
* `src/components/rating-list/rating-list-tabs.tsx` — import tabs only
  rendered for ARBITER/ADMIN/SUPER\_ADMIN; PLAYER/VIEWER see the read-only
  table.
* `src/app/api/admin/users/route.ts` and `[id]/route.ts` — POST/PATCH role
  to/from `ADMIN`/`SUPER_ADMIN` requires the caller to be SUPER\_ADMIN.
  DELETE of an `ADMIN`/`SUPER_ADMIN` row requires SUPER\_ADMIN.
* `src/app/api/admin/jobs/backup-purge/route.ts`,
  `src/app/api/admin/system/route.ts` — entire route requires SUPER\_ADMIN.
* `src/lib/bootstrap-admin.ts` — seeds and heals to SUPER\_ADMIN.
* `src/lib/notify/notify-admin.ts`,
  `src/lib/notify/daily-summary-cron.ts`,
  `src/lib/notify/notify-arbiter-registered.ts` — `admin@example.org`
  hardcoded recipient replaced with a DB lookup for SUPER\_ADMIN email
  addresses (still falling back to `ADMIN_NOTIFICATION_EMAIL` env in test
  setups without a DB row).
* `src/app/(dashboard)/me/page.tsx`, `src/app/(dashboard)/account/profile/page.tsx`
  — multi-profile discoverability: "Split off" affordance moves up to
  `/me`; an "Unclaimed players linked to you" section appears on
  `/account/profile`.
* `src/app/help/content.ts` — new "Roles & permissions" section in DE+EN;
  stale `VIEWER → PLAYER` comment removed.
* `messages/{de,en}.json` — `roleSuperAdmin` and `roleViewer` badge labels.
* `CLAUDE.md`, `README.md` — role summary refreshed.

## Deferred (NOT in this PR)

* **VIEWER signup / grant UI.** Admin user-management does not currently
  let an admin create or promote a user TO `VIEWER`. The collaborators
  panel does not currently let an ARBITER add a `VIEWER` for read-only
  tournament-portal access. Both ship in a follow-up.
* **Cascading the W/L tiebreak chain into the GF itself** for
  `DOUBLE_ELIMINATION` (referenced in `CLAUDE.md`; unrelated to roles but
  mentioned here so a search for `koMatchTiedNeedsResolution` finds the
  status note).
