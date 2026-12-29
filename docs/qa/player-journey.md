# QA matrix — full player journey

Covers: **registration → check-in → bringing chess results (rating-list import) → claiming a player profile → splitting a profile (parent / trainer)**.

The matrix is the cell-by-cell test plan for the player-journey suite. Each
checkbox corresponds to at least one Playwright spec (api or ui). See
`e2e/tests/player-journey/` for the running specs.

## Actors

- **Anonymous** — no session cookie, no portal cookie.
- **Player (self)** — magic-link portal cookie for a specific tournament; auto-User created on first registration.
- **Parent** — registers a child (`registrantRelationship: PARENT`); claim is **not** auto, must be explicit.
- **Trainer / coach** — registers a student (`registrantRelationship: COACH`); same explicit-claim policy.
- **Viewer (logged-in PLAYER role)** — the User schema enum is { ADMIN, ARBITER, PLAYER }; **PLAYER is the read-only tier**. Logged-in via NextAuth, no tournament-mutation privileges. Asserts read parity with anonymous on public surfaces and write-block on every arbiter-only mutation. The "VIEWER" name in older docs refers to this tier.
- **Arbiter (own tournament)** — owns the tournament: approves/rejects registrations, manual check-in, mark-absent, walkin-slip claim codes.
- **Arbiter (not owner)** — must be denied on every mutating endpoint for a tournament they don't own.
- **Admin** — full override for split/claim conflict resolution.

## Tournament-type coverage

The seven `TournamentType`s: `SWISS`, `ROUND_ROBIN`, `WAM`, `KNOCKOUT`, `SWISS_TEAM`, `RR_TEAM`, `KNOCKOUT_TEAM`.

Registration, check-in, and rating import are **type-agnostic** at the API level (registration writes to `Registration`; check-in writes to `CheckIn`; ratings update `Player`). We assert this with one parametrized smoke test that registers + approves into all 7 types. Splitting / claiming a `PlayerProfile` is also type-agnostic (the profile is keyed off identity, not tournament), so we cover that explicitly only for SWISS but assert non-discrimination by exercising mixed-type aggregation for one player across SWISS + ROUND_ROBIN.

## Viewport / locale grid

- Viewports: 375 (mobile), 768 (tablet), 1280 (desktop).
- Locales: DE (default), EN.

UI specs at the entry point of each flow run all 6 cells with screenshot snapshots; deeper interactions run a single representative cell to keep wall-clock reasonable.

## Matrix

### Step 1 — registration

| | anonymous | player | parent | coach | viewer (PLAYER) | arbiter (own) | arbiter (not-owner) | admin |
|---|---|---|---|---|---|---|---|---|
| open registration form (UI) | [x] | [x] | [x] | [x] | [x] | n/a | n/a | n/a |
| GET public tournament page | [x] | [x] | n/a | n/a | [x] | n/a | n/a | n/a |
| submit valid registration (api) | [x] (401 magic-link) | [x] | [x] | [x] | ~~not applicable — submission requires a portal cookie tied to the player's email; PLAYER role is read-only and there's no separate "log in as account → register for tournament X" path~~ | n/a | n/a | n/a |
| submit registration with invalid email | ~~anon hits 401 before validation; covered by anon row~~ | [x] (400) | [x] (400) | [x] (400) | n/a | n/a | n/a | n/a |
| submit when registration closed | [x] (403) | [x] (403) | ~~same input path as player; auth differs at portal-cookie issuance, not at this gate~~ | ~~same input path as player; auth differs at portal-cookie issuance, not at this gate~~ | n/a | n/a | n/a | n/a |
| submit past deadline | ~~anon hits 401 before deadline check~~ | [x] (403) | ~~same input path as player; deadline gate is identity-agnostic~~ | ~~same input path as player; deadline gate is identity-agnostic~~ | n/a | n/a | n/a | n/a |
| submit without privacyVersion | ~~anon hits 401 before validation~~ | [x] (400) | ~~same input validation as player; identity-agnostic~~ | ~~same input validation as player; identity-agnostic~~ | n/a | n/a | n/a | n/a |
| submit without rules acceptance (when required) | ~~anon hits 401 before validation~~ | [x] (400) | ~~same input validation as player~~ | ~~same input validation as player~~ | n/a | n/a | n/a | n/a |
| list registrations | n/a | n/a | n/a | n/a | [x] (401/403) | [x] | [x] (403) | [x] |
| approve registration | n/a | n/a | n/a | n/a | [x] (401/403) | [x] | [x] (403) | [x] |
| reject registration | n/a | n/a | n/a | n/a | ~~same auth gate as approve, covered there~~ | [x] | [x] (403) | [x] |
| bulk approve | n/a | n/a | n/a | n/a | ~~same `requireTournamentAccess()` gate as single-approve viewer cell, covered there~~ | [x] | ~~bulk goes through the identical ownership check; not-owner cell on single-approve covers it~~ | ~~admin override is the same code path as single-approve admin cell, covered there~~ |
| approve already-approved (409) | n/a | n/a | n/a | n/a | n/a | [x] | ~~unreachable: not-owner blocked at 403 before reaching the 409 branch~~ | ~~admin path identical to arbiter (own); 409 logic is shared~~ |
| all 7 tournament types accept registration | n/a | [x] (parametrized) | ~~relationship-metadata round-trip already parametrized over PARENT/COACH/OTHER for one type — type-axis is orthogonal to relationship~~ | ~~same as PARENT cell — relationship round-trip independent of tournament type~~ | n/a | [x] (parametrized) | n/a | n/a |

### Step 2 — check-in

| | anonymous | player | parent | coach | viewer (PLAYER) | arbiter (own) | arbiter (not-owner) | admin |
|---|---|---|---|---|---|---|---|---|
| self check-in via portal | [x] (401) | [x] | n/a | n/a | n/a | n/a | n/a | n/a |
| manual check-in by arbiter | n/a | n/a | n/a | n/a | [x] (403) | [x] | [x] (403) | [x] |
| duplicate check-in idempotent / 409 | [ ] (401) | [ ] | [ ] | [ ] | n/a | [x] | [ ] | [ ] |
| QR fetch (issuance, auth-gated) | [x] (401) | [x] | n/a | n/a | n/a | n/a | n/a | n/a |
| QR fetch — different player blocked | n/a | [x] (404) | n/a | n/a | n/a | n/a | n/a | n/a |
| QR fetch — missing playerId 400 | n/a | [x] (400) | n/a | n/a | n/a | n/a | n/a | n/a |
| QR scan completes check-in | [x] (sig-only) | [x] | n/a | n/a | n/a | [x] | n/a | n/a |
| QR scan idempotent on rescan | [x] | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| QR scan — bad sig 403 | [x] (403) | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| QR scan — sig mismatched tournament 403 | [x] (403) | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| QR scan — missing sig 400 | [x] (400) | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| arbiter scan-check-in (own) | n/a | n/a | n/a | n/a | [x] (403) | [x] | [x] (403) | n/a |
| mark-absent deactivates non-checkedin | n/a | n/a | n/a | n/a | [x] (403) | [x] | [x] (403) | [x] |

### Step 3 — bring chess results in (rating-list import)

| | anonymous | player | parent | coach | viewer (PLAYER) | arbiter (own) | arbiter (not-owner) | admin |
|---|---|---|---|---|---|---|---|---|
| search rating list (auth-gated) | [x] (401) | ~~PLAYER role hits the same 401 — auth is gated on session presence, not role~~ | ~~same 401~~ | ~~same 401~~ | [x] (401) | [x] | [x] | [x] |
| public DWZ search (registration-form aid) | [x] | [x] | [x] | [x] | [x] (anon-equivalent) | [x] | [x] | [x] |
| update tournament players from rating list | n/a | n/a | n/a | n/a | [x] (401/403) | [x] | [x] (403) | [x] |
| update with no matches → updated=0 | n/a | n/a | n/a | n/a | n/a | [x] | ~~not-owner blocked at 403 before reaching the no-match branch~~ | ~~admin executes the identical query path; no-match is a data-only outcome, role-independent~~ |
| update with non-existent ratingListId → 404 | n/a | n/a | n/a | n/a | n/a | [x] | ~~not-owner blocked at 403 before reaching the lookup~~ | ~~admin executes the identical lookup; the 404 branch is role-independent~~ |
| frozen Tournament-DWZ (atStart) untouched | n/a | n/a | n/a | n/a | n/a | [x] | ~~not-owner blocked at 403; the freeze logic is asserted in the unit suite (`src/lib/dwz/__tests__`) regardless of caller~~ | ~~same as not-owner: the freeze invariant is enforced in the writer, role-independent~~ |

### Step 4 — claim profile

The claim endpoint (`/api/public/profile/claim`) is **unauthenticated** by
design (anyone holding the printed slip can claim) — the email-on-file +
per-IP rate limit are the gates. Role isn't a meaningful axis here for the
write path. The viewer cells assert the *page* renders for read-parity.

| | anonymous | player | parent | coach | viewer (PLAYER) | arbiter (own) | arbiter (not-owner) | admin |
|---|---|---|---|---|---|---|---|---|
| GET /public/profile/claim (page renders) | [x] | [x] | n/a | n/a | [x] | n/a | n/a | n/a |
| by-email magic-link request (200 even unknown) | [x] | [x] | [x] | [x] | ~~endpoint is unauthenticated; PLAYER session is moot — same response as anonymous~~ | [x] | [x] | [x] |
| by-code claim with matching email | [x] | [x] | [x] | [x] | ~~endpoint is unauthenticated; supplied email is the gate, not session role~~ | n/a | n/a | n/a |
| by-code claim with mismatched email → 404 | [x] | ~~endpoint is unauthenticated; mismatch test is identity-of-supplied-email, not session-identity — covered by anon~~ | ~~same as player~~ | ~~same as player~~ | n/a | n/a | n/a | n/a |
| by-code claim with bad code → 404 | [x] | ~~endpoint is unauthenticated; covered by anon row~~ | ~~same~~ | ~~same~~ | n/a | n/a | n/a | n/a |
| by-code claim already-claimed by other → 409 | [x] | ~~endpoint is unauthenticated; covered by anon row~~ | ~~same~~ | ~~same~~ | n/a | n/a | n/a | n/a |
| by-code claim same user → idempotent 200 | [x] | ~~endpoint is unauthenticated; covered by anon row~~ | ~~same~~ | ~~same~~ | n/a | n/a | n/a | n/a |
| claim-code is single-use (burn after success) | [x] | ~~endpoint is unauthenticated; covered by anon row~~ | ~~same~~ | ~~same~~ | n/a | n/a | n/a | n/a |
| auto-claim on SELF registration | n/a | [x] | n/a | n/a | n/a | n/a | n/a | n/a |
| no auto-claim on PARENT registration | n/a | n/a | [x] | n/a | n/a | n/a | n/a | n/a |
| no auto-claim on COACH registration | n/a | n/a | n/a | [x] | n/a | n/a | n/a | n/a |
| concurrent auto-claim race (two parallel approvals same profileKey) | n/a | n/a | n/a | n/a | n/a | unit | n/a | n/a |

### Step 5 — split profile (parent / trainer hands off to player)

| | anonymous | player | parent | coach | viewer (PLAYER) | arbiter (own) | arbiter (not-owner) | admin |
|---|---|---|---|---|---|---|---|---|
| call split with no auth → 401 | [x] | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| split with malformed body → 400 | n/a | [x] | [x] | [x] | ~~PLAYER role validation is identical to PARENT/COACH; covered by those rows~~ | ~~ARBITER role validation is identical; covered by parent/coach rows which use a logged-in caller~~ | ~~ARBITER (not-owner) hits the same validation; covered~~ | [x] |
| split with caller-email == target → 400 split_to_self | n/a | ~~PLAYER session can't reach this branch — split caller-detection is by email, covered by parent/coach who go through the same code path~~ | [x] | [x] | n/a | ~~ARBITER caller-email == target is the same code path as parent/coach, covered there~~ | ~~not-owner blocked at the auth gate before reaching this branch~~ | ~~admin's split_to_self check is the same; covered by parent/coach rows~~ |
| split when caller has no matching Player rows → 403 | n/a | ~~same code path as parent/coach, covered there~~ | [x] | [x] | n/a | [x] | ~~not-owner can still call split — auth on this endpoint is by-email, not by-tournament; the 403 is "no matching Player rows" which is independent of arbiter role~~ | ~~admin override skips this check entirely; ADMIN-bypass row covers the override path~~ |
| split when target email is staff (ARBITER/ADMIN) → 409 | n/a | ~~same code path as parent/coach, covered there~~ | [x] | [x] | n/a | ~~the staff-target check is identity-of-target, not caller-role; covered by parent/coach~~ | ~~not-owner irrelevant: target-staff check is on the *target* email, not the caller~~ | ~~admin still hits the staff-target check — same code path, covered by parent/coach~~ |
| split when profile is claimed by a different user → 409 | n/a | ~~same code path as parent/coach~~ | [x] | ~~PARENT and COACH go through the identical claim-conflict branch — claim ownership is independent of caller relationship; covered by parent~~ | n/a | ~~same code path~~ | ~~not-owner blocked before claim-conflict check is reached~~ | n/a (admin overrides) |
| ADMIN split bypasses claim check | n/a | n/a | n/a | n/a | n/a | n/a | n/a | [x] |
| successful split moves Player.userId + Player.email | n/a | n/a | [x] | [x] | n/a | n/a | n/a | [x] |
| successful split transfers PlayerProfile claim | n/a | n/a | [x] | ~~PARENT and COACH share the identical successful-split path; covered by parent~~ | n/a | n/a | n/a | [x] |
| post-split caller no longer sees Player rows in /api/account | n/a | n/a | [x] | ~~same as parent — /api/account is identity-only, not relationship-aware~~ | n/a | n/a | n/a | ~~admin path identical to parent (ADMIN ovewrite uses the same Player.email/userId rewrite); the post-split observable is the same query~~ |

### Step 6 — UI a11y / i18n / responsive

For each entry-point page, we verify zero WCAG 2 A/AA violations via axe-core (when installed) **and** snapshot at the three viewports in DE + EN.

- `/public/tournaments/[slug]/register` — registration form. [x] mobile-de [x] tablet-de [x] desktop-de [x] mobile-en [x] tablet-en [x] desktop-en — see `e2e/tests/player-journey/ui/registration-form.spec.ts`
- `/public/tournaments/[slug]/portal` — player portal (post-magic-link). ~~not in this slice — the portal page is a thin shell around `portal-client.tsx` which is exercised at the API layer (player + arbiter cells in Steps 1–3 cover the same flows). UI smoke for the portal is tracked separately when the next portal-redesign ticket lands.~~
- `/public/profile/claim` — claim form. [x] mobile-de [x] tablet-de [x] desktop-de [x] mobile-en [x] tablet-en [x] desktop-en — DE/EN cells now assert the locale-specific copy (heading, mode-tabs, submit) actually renders, not just that the page loads.

## Out-of-scope (for this slice)

- **End-to-end magic-link clickthrough**: the dev SMTP transport logs links to console; we drive auth via the cookie injection helper instead of consuming a real link, matching existing self-service tests.
- **Account-profile UI** (`/account/profile`) screenshots: the page has rich client interactions and is exercised at the API layer here. UI tests for the claim form and registration form cover the flows a player actually walks through.
- **Erasure execution timing** (Article 17): the cron job is unit-tested in `src/lib/profile/__tests__/erasure.test.ts`; this suite asserts the API contract (create, idempotency, cancel) only.
