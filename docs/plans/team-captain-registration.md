# Team captain self-registration (SWISS_TEAM, RR_TEAM, KNOCKOUT_TEAM)

A team captain registers a whole team (name + roster in board order) through the
public tournament page, gated by an arbiter-controlled flag. The arbiter reviews
the submission on the registrations tab and approves it into a real
`Team` + `Player` + `TeamMember` set, or rejects it.

## Scope

- Applies to all three team tournament types: `SWISS_TEAM`, `RR_TEAM`,
  `KNOCKOUT_TEAM` (gated via `isTeamTournament`).
- Individual types (`SWISS`, `ROUND_ROBIN`, `WAM`, `KNOCKOUT`) are excluded by
  definition: they have no teams to register. Individual self-registration
  (existing flow) continues to cover all seven types, including team types
  (players without a team, assigned by the arbiter).
- The existing individual registration flow is unchanged; on team tournaments
  the public register page gains a "Register a team" mode next to it.

## Data model

New Prisma bits (all additive):

- `Tournament.allowTeamRegistration Boolean @default(false)` — the arbiter's
  gate. Team registration requires `registrationOpen && allowTeamRegistration`
  and respects the same invite token + deadline gates as individual
  registration.
- `model TeamRegistration` — one row per submitted team:
  `id, email (captain), status RegistrationStatus, teamData Json,
  rejectionNote, tournamentId (FK, Cascade), teamId (FK Team, unique, set on
  approval), createdAt, updatedAt` with indexes `(tournamentId, status)` and
  `(email, tournamentId)` — mirroring `Registration`.

`teamData` JSON envelope: `{ name, shortName?, captainName?, players: [<same
shape as registrationFormSchema player fields>...], _consents, _registrant,
_preferredLocale, _userId }`. Board order = array order (board 1 first).

### Migration impact (ritual)

1. **What survives**: every existing row and column, untouched. No data is
   read, rewritten, or backfilled.
2. **What changes**: `ALTER TABLE "Tournament" ADD COLUMN
   "allowTeamRegistration" BOOLEAN NOT NULL DEFAULT false` (metadata-only on
   PostgreSQL 11+, no table rewrite); `CREATE TABLE "TeamRegistration"` (new,
   empty) + two indexes + two FKs.
3. **Lock type + duration**: `ACCESS EXCLUSIVE` on `Tournament` for the ADD
   COLUMN — metadata-only, sub-second even on prod-sized data. CREATE TABLE /
   CREATE INDEX on the new empty table locks nothing user-visible.
4. **Rollback path**: `DROP TABLE "TeamRegistration"; ALTER TABLE "Tournament"
   DROP COLUMN "allowTeamRegistration";` then
   `npx prisma migrate resolve --rolled-back 20260901..._add_team_registration`.

## API

Public (magic-link portal auth, same gates as individual registration):

- `POST /api/public/tournaments/[slugOrId]/register-team` — validates
  `teamRegistrationSchema` (Zod), enforces team tournament type,
  `registrationOpen`, `allowTeamRegistration`, invite token, deadline,
  rules/privacy versions; duplicate guards (team name vs existing teams +
  pending team registrations; each player vs tournament players + pending
  individual registrations + pending team registrations + same submit, via
  `isSameRegistrationIdentity`); creates one `TeamRegistration` row; sends the
  existing registration-received email to the captain; audit
  `TEAM_REGISTRATION_CREATED` (portal actor, PII redacted).
- `GET  /api/public/tournaments/[slugOrId]/register-team` — the captain's own
  submissions (by portal email) for the status list on the register page.

Arbiter (`requireTournamentAccess`, i.e. mutation guard — registrations carry
contact data, foreign read-only arbiters get 403 like the individual routes):

- `GET   /api/tournaments/[id]/team-registrations` — list (optional
  `?status=` filter).
- `PATCH /api/tournaments/[id]/team-registrations/[registrationId]` — body
  `{ status: APPROVED|REJECTED, rejectionNote? }`. Approval runs in one
  transaction: create `Team` (next `startingRank`), create one `Player` per
  roster entry via the shared `buildApprovedPlayerData` (same envelope
  handling as individual approvals, incl. `atStart` rating snapshot when
  rounds exist), create `TeamMember` rows with `boardNumber` = roster order,
  link `TeamRegistration.teamId`, audit `TEAM_REGISTRATION_APPROVED`.
  Rejection stores the note and audits `TEAM_REGISTRATION_REJECTED`. Both
  email the captain (existing approved/rejected templates, team name as
  subject entity).

Shared logic lives in `src/lib/registration/approve-team.ts` (pure helpers +
transaction body), parallel to `approve-player.ts`.

## UI

- Public register page (`/public/tournaments/[slugOrId]/register`): on team
  tournaments with `allowTeamRegistration`, a mode switch
  Player ↔ Team. Team mode: team name, short name, captain name, dynamic
  roster rows (board order, drag-free — order = board), the same
  rules/privacy/photo/profile consent block, plus the captain's own submitted
  teams with status tags.
- Arbiter registrations tab (`/tournaments/[id]/registrations`): on team
  tournaments, a "Team registrations" section above the player table —
  expandable roster per row, approve/reject per row.
- Tournament settings form: "Allow team registration" checkbox (visible for
  team types only) next to the existing registration toggles.

## i18n

New keys in `registration`, `publicRegistration`, `apiError`, `tournamentApi`,
`auditEvents`, `selfService`, `arbiterHelp` namespaces — authored in `de` +
`en`, propagated to all 31 locales (parity test enforces).

## Tests

- `src/lib/validations/__tests__/team-registration.test.ts` — schema accepts a
  valid team, rejects empty roster / >20 players / missing name.
- `src/lib/registration/__tests__/approve-team.test.ts` — pure helpers:
  roster parsing, board-number assignment, envelope extraction, invalid data
  error.
- i18n parity test covers the 31-locale key propagation.
- E2E (Playwright): `e2e/tests/api/team-registration/team-registration-flow.spec.ts`
  — full lifecycle (submit → approve → Team/Players/board order) for all three
  team types, reject-with-note, double-decision 409, gates (flag off,
  registration closed, non-team type, missing portal auth, privacy consent)
  and duplicate guards (team name, roster player across submissions).
  `e2e/tests/ui/team-registration/register-team-page.spec.ts` — browser
  smoke (3 viewports × de/en, screenshot baselines + axe) plus a
  fill-roster-and-submit flow. Drivers gained team-registration methods
  (all four: api/ui × arbiter/portal) and `TournamentBuilder.withTeamRegistration()`.

## Non-goals (documented gaps, unchanged)

- No captain field on `Team`/`TeamMember` (no captain concept post-approval);
  the registration keeps the captain's email/name for contact.
- No lineup editing by captains after approval; roster changes stay with the
  arbiter.
- No rating-order enforcement at submission (the pairing preflight's
  board-order check remains the arbiter-side guard).
