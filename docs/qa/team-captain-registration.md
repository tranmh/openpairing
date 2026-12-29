# QA checklist — team captain self-registration

Feature: `docs/plans/team-captain-registration.md`. Surfaces touched:
public register page (team mode + status list), arbiter registrations tab
(team registrations section), tournament settings form (self-service tab,
"Allow team registration" checkbox).

Automated coverage in the branch: Zod schema tests
(`src/lib/validations/__tests__/team-registration.test.ts`), approval-helper
tests (`src/lib/registration/__tests__/approve-team.test.ts`), i18n 31-locale
key-parity test, full vitest suite, `tsc --noEmit`, eslint. Playwright:
`e2e/tests/api/team-registration/team-registration-flow.spec.ts` (lifecycle ×
all three team types, gates, duplicate guards) and
`e2e/tests/ui/team-registration/register-team-page.spec.ts` (3 viewports × 2
locales with committed screenshot baselines + axe WCAG 2 A/AA, and a
fill-roster-and-submit browser flow). The axe scan excludes the global site
header — its language switcher has a preexisting tablet contrast finding that
also fails the committed player-journey registration spec; that is shared
chrome, tracked outside this feature.

## Test matrix (role × page × viewport × locale)

Pages: R = public register page (team mode), A = arbiter registrations tab,
S = settings self-service tab.

### Roles

- [ ] anonymous — R shows magic-link gate; team tab only on team tournaments with flag on
- [ ] PLAYER (no claimed profile) — R team mode submit + status list
- [ ] PLAYER (claimed profile) — R team mode submit + status list
- [ ] ARBITER (owner) — A approve/reject; S checkbox visible on SWISS_TEAM/RR_TEAM/KNOCKOUT_TEAM, hidden on SWISS/RR/WAM/KO
- [ ] ARBITER (foreign, read-only) — A redirects to overview; team-registrations API answers 403
- [ ] ADMIN — A + S full access
- [ ] SUPER_ADMIN — A + S full access

### Tournament types

- [ ] SWISS_TEAM — end-to-end: enable flag → captain submits → approve → Team + Players + boards 1..n
- [ ] RR_TEAM — same flow
- [ ] KNOCKOUT_TEAM — same flow
- [ ] SWISS / ROUND_ROBIN / WAM / KNOCKOUT — no team tab on R, no team section on A, no checkbox on S; POST register-team answers 400 notTeamType

### Viewports

- [ ] 375 px — R roster rows stack, A table scrolls horizontally
- [ ] 768 px
- [ ] 1280 px

### Locales

- [ ] de (default)
- [ ] en
- [ ] ar (RTL — chips, roster rows, expand chevron)
- [ ] zh or ja (CJK)
- [ ] parity test covers the other 27

## Functional checks

- [ ] Flag off / registrationOpen off → POST answers 403 teamRegistrationNotOpen; team tab hidden
- [ ] Deadline passed → 403; invite-only without token → 403
- [ ] Missing magic-link cookie → 401 + magic-link gate in UI
- [ ] Rules/privacy consent gates enforced server-side (tamper the POST)
- [ ] Duplicate team name (existing team or pending submission) → 409 with name
- [ ] Duplicate roster player (existing player, pending individual or team registration, same submit) → 409 with name
- [ ] Approve creates Team (next startingRank), Players (consecutive ranks), TeamMembers boards 1..n; registration links teamId
- [ ] Approve after R1 started snapshots atStart ratings
- [ ] Reject stores note; captain sees it in the status list
- [ ] Approve/reject audit events appear in the audit log (PII redacted)
- [ ] Captain receives received/approved/rejected emails
- [ ] Second PATCH on a processed registration → 409

## Heuristic sweep

- [ ] Empty states: A shows noTeamRegistrations row; R hides status card when empty
- [ ] focus-visible on chips, expand button, roster remove buttons
- [ ] aria: role=tablist/tab + aria-selected on mode chips; aria-expanded on roster toggle; aria-labels on icon-only buttons
- [ ] Keyboard: add/remove roster rows, submit, approve/reject reachable
- [ ] No hardcoded strings outside t() on the new surfaces
- [ ] Mobile overflow: A table wrapped in overflow-x container

## axe / screenshots

- [x] @axe-core/playwright zero WCAG 2 A/AA violations on R (team mode) —
      `e2e/tests/ui/team-registration/register-team-page.spec.ts` (global
      header excluded, see note above)
- [ ] axe on A (arbiter registrations tab) and S (settings self-service tab)
- [x] Screenshot snapshots for R (team mode): mobile/tablet/desktop × de/en
- [ ] Screenshot snapshots for A and S
