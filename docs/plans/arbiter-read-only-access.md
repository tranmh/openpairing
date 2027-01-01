# Arbiter read-only access to all tournaments

> **Superseded in part by [one-account.md](one-account.md):** nobody but its creator, its collaborators and admins sees a tournament's dashboard any more. The guards stay.

> **Status: SHIPPED.** Every ARBITER can view every tournament in the
> system read-only — the full dashboard detail (players, pairings,
> standings, reports, settings) with all edit controls hidden and all
> mutations blocked. The tournament list gained a "My tournaments"
> (default for arbiters) / "All tournaments" tab pair.

## Permission model

A parallel **read tier** on top of the existing collaborator model — the
mutation path is untouched:

- `TournamentReadAccess = PermissionLevel | "READ_ONLY"` (`src/lib/auth-helpers.ts`)
- `checkTournamentReadAccess(role, userId, tournamentId, createdById)` —
  delegates to `checkTournamentPermission`; a foreign ARBITER (no ownership,
  no collaborator row) gets `"READ_ONLY"`. PLAYER/VIEWER/unknown stay `null`.
- `requireTournamentReadAccess(tournamentId)` — GET-route guard mirroring
  `requireTournamentAccess` (401 stale-JWT, 403 non-manage roles, 404
  missing) but granting READ_ONLY. Returns `{ session, tournament, access }`
  — deliberately `access`, not `permission`, so it is not drop-in compatible
  with mutating handlers, and `"READ_ONLY"` is not assignable to
  `PermissionLevel` (compile error if fed to `requireConfigPermission` /
  `requireOwnerPermission`).
- `getTournamentAccess(tournamentId)` (`src/lib/tournament-access.ts`) —
  React-`cache()`d per-request resolver for dashboard pages/components:
  `{ access, readOnly, canAccessConfig, userId } | null`.

### Mutation-safety invariant

`checkTournamentPermission` and `requireTournamentAccess` are **byte-for-byte
unchanged**. Every POST/PUT/PATCH/DELETE keeps using the mutation guard and
keeps returning 403 for foreign arbiters. Do not "unify" the two guards.
Regression test: `src/lib/__tests__/auth-helpers.test.ts` ("foreign ARBITER
is STILL 403 on the mutation guard…").

## API surface

GET switched to `requireTournamentReadAccess` (19 route files under
`/api/tournaments/[id]/`): root, categories, checklist, forbidden-pairs,
impact-summary, players, prizes, report-layouts (+`[layoutId]`),
result-submissions, rounds/`[roundNumber]` (+exclusions), schedule,
standings, teams, tiebreaks, export/{excel,trf,dwz}.
(`players/[playerId]/dwz-history` was already public.)

Still strict (`requireTournamentAccess` on GET — 403 for read-only): audit,
collaborators (emails), backups + `backups/[backupId]` + export/backup
(contain secrets), registrations (registrant PII), check-ins.

Secret stripping: the root GET removes `registrationToken` and
`createdBy.email` from the payload when `access === "READ_ONLY"`.

League-mode divisions (team leagues, final review B2): no read tier for a
foreign arbiter at all — see `docs/plans/role-separation.md` ("Exception —
league-mode divisions"); `readAccessFromPermission` takes the tournament's
`type` / `leagueLineups` (`READ_ACCESS_TOURNAMENT_SELECT`).

## UI surface

- **List** (`/tournaments`): segmented My/All tabs (`?scope=all`) for
  ARBITER (default mine) and ADMIN/SUPER_ADMIN (default all; the loader's
  old `role === "ADMIN"` check also missed SUPER_ADMIN — fixed). Foreign
  tournaments get a "Read-only" outline badge in All scope. PLAYER/VIEWER
  cannot escalate via `?scope=all`.
- **Detail layout**: foreign arbiters render the dashboard shell (no more
  public-view redirect); PLAYER/VIEWER still redirect to the public view.
- **Hero**: "Read-only" pill; tabs hide registrations, check-in, activity, broadcast,
  backups; settings stays as a view-only surface (`<fieldset disabled>`,
  no submit/danger-zone/collaborators/invite panel).
- **Per-page gating** (`readOnly` prop, rendering-level): overview toolbar/
  status control/invite panel, PlayerTable, all per-type pairing components
  (Swiss/WAM, RR, KO single+double elim incl. both grand-final variants,
  team views — seven-types rule), TeamTable. Data exports (TRF/DWZ/Excel)
  stay available; backup export does not.
- **Operational pages** (activity, backups, registrations, check-in,
  disputes): server-side `redirect` back to the overview for read-only.

## i18n

`tournament.{tabMyTournaments,tabAllTournaments,readOnlyBadge,readOnlyNotice}`
in all 31 locale files (DE/EN/FR/RO authored, rest delta-translated).

## Accepted trade-offs

- "All tournaments" includes `isInviteOnly` ones — there is no visibility
  flag on `Tournament`; add a schema field if hiding is ever needed.
- Player data (names, birth years, ratings) is visible to all arbiters —
  vetted tier; same data appears on printed pairing sheets. Registrant and
  collaborator emails stay protected.

## Tests

- Unit: `src/lib/__tests__/auth-helpers.test.ts` (read-access matrix +
  mutation-guard regression), loader scope tests, tab tests, source-scan
  gating tests in `src/components/{tournament,pairing}/__tests__/`.
- e2e api: `e2e/tests/api/roles/arbiter-read-only.spec.ts` (GET 200 matrix,
  secret stripping, protected 403s, mutation 403s, PLAYER/VIEWER lockout,
  SWISS_TEAM repeat); `e2e/tests/arbiter/setup/create-all-types.spec.ts`
  (all seven types: GET 200 + PUT 403 for a foreign arbiter).
- e2e ui: `e2e/tests/ui/roles/arbiter-read-only.spec.ts` (tabs, badge,
  pill, hidden tabs/controls, activity redirect, axe scans).
