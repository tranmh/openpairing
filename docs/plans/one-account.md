# One account for everything

> **Status: SHIPPED** (2026-12-31).

## Accounts and rights

- Every account can play and run tournaments. No choice of a role when registering, no separate areas. The stored value of an ordinary account is `ARBITER` (`ACCOUNT_ROLE`, `src/lib/roles.ts`); `PLAYER` and `VIEWER` stay in the enum and are treated the same. An unknown value has no rights. ADMIN and SUPER_ADMIN are unchanged.
- Rights come from the tournament: the creator (OWNER) and the accounts it adds (`TournamentCollaborator`: FULL or OPERATIONS). Checked on the server by `requireTournamentAccess` / `requireTournamentReadAccess` and, on pages, `requireTournamentPage`.
- The former read-only view of every tournament for arbiters is gone: with one account it would have opened every tournament's internal data to everyone who registers. Public pages are unchanged.
- Rating lists are shared by all tournaments: import and deletion by admins only.
- The search for arbiters finds by name only people who already run or officiate a tournament, and admins; anyone else by the complete e-mail address. Otherwise every account could list all players' addresses.

### Migration `20261231200000_one_account`

- Deletes `TournamentCollaborator` rows of PLAYER / VIEWER accounts: they had no effect and would have become rights on other people's tournaments. Then sets those accounts to ARBITER.
- Survives: every account, tournament, club, player row, all collaborators who were arbiters or admins.
- Locks: row locks on the changed `User` / `TournamentCollaborator` rows, well under a second.
- Rollback: not possible from the data (the old role is not kept); restore the database backup made before the deploy.
- Deploy: migration and new code together. With the old code still running after the migration, every account would have the old read-only view until the restart.

## Navigation

One bar (`barLinks`), one account menu (`accountLinks`); see `src/components/CLAUDE.md`. "My tournaments" (`/tournaments`) separates "I play" from "I run"; admins also have "All". Without the bar: kiosk, print, projector, the service worker's offline page, the global error page.

## Club directory

- Official = table `Club` (built from the federations' rating lists, no form writes to it). Group = table `LeagueClub` (made by users). The table is the kind, so nothing had to be assigned and no request can make a group official.
- A group may carry a club number (ZPS) its user typed in: it stays a group.
- `/public/clubs?view=groups&q=…`: view and search are in the address.

## Local test version

- `npm run dev:local`: development mode on an embedded database in `.local-dev/`, never the `DATABASE_URL` of the shell or `.env`. No mail leaves the machine; links are printed. Test accounts `…@test.local`, password `Testtest123!`.
- Why registering failed locally: the form accepted passwords from 6 characters, the server needs 8 and did not say so; and five attempts in 15 minutes, failed ones included, blocked the address.
- The account switcher without a password (`OPENPAIRING_TEST_MODE`, `/api/dev/*`) was removed again on 2026-12-31. Sign in with the password; registration has its usual limit of five attempts in 15 minutes.
