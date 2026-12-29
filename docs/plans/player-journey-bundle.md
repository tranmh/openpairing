# Player Journey Bundle — Profile, Badges, Live Highlights, and Journey-Completeness Gaps

> On approval, save the finalized version to `docs/plans/player-journey-bundle.md`.
>
> **Companion plan**: `docs/plans/public-arbiter-profile.md` is the in-progress arbiter-side counterpart. This player-side plan deliberately mirrors that one in URL pattern, settings page, components, OG/iCal/RSS, claim flow, and privacy posture. Read both side-by-side.

## Context

The player-facing surface in `swiss-manager` is well-built in some places (landing page with search/filter, `.ics` per tournament, magic-link portal with QR check-in, two-player result confirmation, DSB-lookup self-registration, public crosstable, PWA/offline) and missing in others. We want a single coherent player journey from "I see a tournament" to "I share my result on Instagram" — without inventing new fancy features.

The journey today has dead ends: registered players get no reminders, the portal does not show their DWZ delta or standings, no notification fires when pairings are published, no personal report exists at the end, and there is no cross-tournament identity. Three social features sit on top of that journey: a stylized public player profile, achievement badges, and a live "I just won" share card.

The journey must also handle:
- **One email registers multiple players** (parent registers two kids, coach registers five students) — threads through registration, portal, reminders, notifications, profile-claim.
- **Walk-in / arbiter-entered players with no email** — must still get the full journey via a printed QR slip bound to a one-time portal token.
- **GDPR posture upgrade** required by cross-tournament aggregation (privacy notice, right to erasure, right to data portability, photo consent, email preferences/unsubscribe).
- **DSB-specific contract loop**: rules-acceptance (Ausschreibung), Startgeld payment **documentation** (Tournelo collects fees externally; arbiter only flags "paid" in this system), withdrawal vs bye, result dispute.
- **Locale-correct emails**: a player who registers in DE must receive every reminder, pairing email and report in DE.
- **Harmonization with the in-progress arbiter-profile work** — share data model (`User` fields), settings page (`/account/profile`), URL pattern (`/public/<entity>/[slugOrId]`), privacy default (opt-in), components, OG/iCal/RSS conventions, claim flow.

Payment **collection** is explicitly out of scope (Tournelo handles); payment **status** is in.

---

## What already exists (reuse, do not duplicate)

| Area | Path | Status |
|---|---|---|
| Landing + tournament discovery | `src/app/page.tsx`, `src/components/landing/*` | Search, filter, status, sort. |
| All-tournaments iCal | `src/app/api/public/tournaments.ics/route.ts` | Linked from landing sidebar. |
| Per-tournament iCal | `src/app/api/public/tournaments/[slugOrId]/ical/route.ts` | Uses `ics` v3.12.0. |
| Self-registration | `src/components/public/registration-form.tsx`, `src/app/public/tournaments/[slugOrId]/register/(page,register-client).tsx` | Single-player form with sequential "register another" loop. No parent/contact split. |
| Email infra | `src/lib/email.ts`, `src/lib/email-templates.ts` | nodemailer. Single-locale today. |
| Magic-link tokens | `src/lib/magic-link.ts`, `src/lib/portal-auth.ts`, `MagicLinkToken` model | Tournament-scoped. Cookie `__portal_{tournamentId}` payload `{email, expires}`. |
| Portal API | `src/app/api/public/tournaments/[slugOrId]/portal/route.ts` | Returns *all* `Player` rows for `(email, tournamentId)` — multi-player half-built. |
| Portal page | `src/app/public/tournaments/[slugOrId]/portal/(page,portal-client).tsx` | No DWZ, no standings, no schedule, no fee, no rules, no switcher. |
| QR check-in | `src/lib/qr.ts`, `src/components/public/portal-check-in.tsx`, `src/app/api/public/tournaments/[slugOrId]/check-in/qr/route.ts` | Done. |
| Two-player result confirm | `src/app/api/public/tournaments/[slugOrId]/results/confirm/route.ts:87-121` | Hook point at line 94. **Verify team-bulk-submit** during impl. |
| Public crosstable | `src/app/public/tournaments/[slugOrId]/crosstable/page.tsx` | Not embedded in portal. |
| **DWZ preview (recently shipped)** | `src/lib/dwz/{formulas,calculator,loader,types}.ts` | Already on standings, admin player detail, public-spectator player page. **Not** on the magic-link portal — that's still the gap. |
| Player model | `prisma/schema.prisma:316-363` | Has `email`, `fideId`, `nationalId`, `pkz`, `dwzIndex`, `club`, `clubNumber`. **No** consent / fee / withdrawal / claim / locale fields. |
| `RoundSchedule` | `prisma/schema.prisma` | `(roundNumber, dateTime, tournamentId)`. Stored, not rendered to players. |
| `ExcludedRound` | `prisma/schema.prisma` | Bye model. No player-facing UI. |
| `PrizeConfig` | `prisma/schema.prisma` | Stored, not rendered to players. |
| Service worker | `src/app/sw.ts`, `src/app/manifest.ts` | Serwist offline cache only. No push. |
| i18n | `next-intl` v4.9.0, `messages/(de,en).json` | Default `de`, cookie-based. Email templates currently single-locale — must change. |
| **Datenschutz / Impressum** | `src/app/datenschutz/`, `src/app/impressum/` | Already exist (commit `176aa40`). **Update text, do not recreate.** |
| **In-progress arbiter profile (uncommitted)** | `src/app/(dashboard)/account/(page,profile/page).tsx`, `src/components/account/{profile-form,aliases-manager}.tsx`, `User` extended fields, `ArbiterAlias` model | Uses fields shared with the player profile. |
| Vitest co-located tests, e2e under `e2e/tests/{api,ui}` | per memory | Reuse `e2e/helpers`, `e2e/fixtures/base.ts`. |

**Tournament types in scope (all 7):** `SWISS`, `ROUND_ROBIN`, `SWISS_TEAM`, `RR_TEAM`, `WAM`, `KNOCKOUT`, `KNOCKOUT_TEAM`. Individual tournaments use `Pairing`; team tournaments use `BoardPairing`.

---

## Parallel-plan dependencies

| Plan | Status | Impact on this plan |
|---|---|---|
| `public-arbiter-profile.md` | In progress (uncommitted: `/account/profile` files, `User` fields, `ArbiterAlias` model present in working tree) | **Heavy reuse.** We share `User` branding fields, the `/account/profile` settings page (extended with a Player tab), URL pattern `/public/<entity>/[slugOrId]`, opt-in privacy posture, OG/iCal/RSS conventions, Landing components. |
| `multi-arbiter-permissions.md` | Plan only | Orthogonal. Tournament collaborators don't affect the player-side "registrant" concept. No code interaction. |
| `invite-only-registration.md` | Plan only | A1 (multi-player registration) must accept and validate `Tournament.registrationToken` when `Tournament.isInviteOnly = true`. Confirmation email subject already adjusted by that plan; don't duplicate. |
| `unofficial-dwz-preview.md` | Shipped | `src/lib/dwz/*` is the source of truth. B2 (DWZ on portal) **plumbs the existing data into `portal-client.tsx`**; it does not re-implement the math. |
| `landing-redesign-and-trf-status.md` | Phase 1 shipped, Phase 2 pending | We reuse Phase-1 components (`LandingStats`, `LandingFilterBar`, `TournamentCard`, `LandingSidebar`). We don't depend on Phase 2. |
| `bilingual-help-page.md` | Shipped | Onboarding walkthrough (B10) links to relevant help page anchors instead of redocumenting. |

---

## Target journey (what we're building toward)

```
[Discover]               Landing page, search & filter, .ics feed                              EXISTS
   ↓
[Register]               Self-register — possibly multiple players per email                   PARTIAL → expand
                         Honour invite token if Tournament.isInviteOnly                        DEPENDS on invite-only plan
                         Accept tournament rules + privacy + photo consent                    ADD
                         Choose locale (defaults to current request locale)                   ADD
   ↓
[Walk-in alternative]    Arbiter enters player at desk; system prints QR-slip with one-time
                         token so emailless players still get full portal access              ADD
   ↓
[Confirm]                Email (in registrant's locale) with .ics for round schedule,
                         portal magic link, fee status, rules version                         PARTIAL → add
   ↓
[Wait for event]         Reminders T-7d, T-1d (in registrant's locale, respect prefs)         ADD
   ↓
[First portal visit]     3-step welcome walkthrough: check-in, pairings, share                ADD
   ↓
[Bye request / Withdraw] Single-round bye (with cutoff) OR full withdrawal                    ADD
   ↓
[Arrive & check in]      QR self check-in (or arbiter scans the printed slip)                EXISTS
   ↓
[Per round] ──────────────────────────────────────────────────────
   ↓ Pairing published   Email (locale-correct, prefs-respected) — bundled per registrant     ADD
   ↓ Play game
   ↓ Submit result       Two-player confirm (individual) OR captain bulk submit (team)        EXISTS — verify team
   ↓ Highlight check     Auto-detect upset/streak/comeback → in-portal toast                  ADD
   ↓ Dispute? (optional) "Dispute this result" within window → arbiter ticket                 ADD
   ↓ See standings       Embedded standings strip on portal                                   ADD
   ↓ See live DWZ        Per-round DWZ delta strip on portal (uses existing src/lib/dwz)      ADD
[Repeat] ─────────────────────────────────────────────────────────
   ↓
[Final round complete]   Final standings, prize visibility                                    PARTIAL → render prizes
   ↓
[Personal report]        Per-player PDF (locale-correct): DWZ delta, perf rating, all games,
                         color balance, fee paid line, achievements                          ADD
   ↓
[Public profile]         Cross-tournament aggregator at /public/players/[slugOrId]           ADD — mirrors arbiter
   ↓
[Achievement badges]     Auto-awarded, displayed on profile, individually shareable          ADD
   ↓
[Identity claim]         Read-only by default; email-claim or arbiter-code unlocks editing    ADD
                         Claim creates a User (role VIEWER); /account/profile gains a Player tab
   ↓
[GDPR rights]            Right to erasure (anonymize) + data portability (JSON export)       ADD
   ↓
[Share]                  OG share cards (1200×630 + 1080×1920) for profile, badge, highlight ADD
```

---

## Scope — what's being built

### A. Pre-tournament

#### A1. Multi-player registration (one email registers multiple players)

- Add **registrant block**: `registrantName`, `registrantEmail`, `registrantRelationship` (`SELF`/`PARENT`/`COACH`/`OTHER`), `preferredLocale` (default = current request locale).
- **Add-player repeater**: each entry uses the existing player schema. Default one entry; `+` button adds more.
- Single POST carrying `{registrant, players[], rulesVersionAccepted, privacyVersionAccepted, photoConsent, registrationToken?}`.
- Persist `Player.email = registrantEmail`, `Player.preferredLocale`, `Player.registeredBy Json`.
- Honour `registrationToken` per the invite-only plan when `Tournament.isInviteOnly`.
- Confirmation email is **one** message in the registrant's locale, listing all players, with **one** `.ics`.

**Modified**: `src/components/public/registration-form.tsx`, `src/lib/validations/registration.ts`, `src/app/api/public/tournaments/[slugOrId]/register/route.ts`, `src/lib/email-templates.ts`, `prisma/schema.prisma`.

#### A2. Calendar invite + round schedule on confirmation

- Render `RoundSchedule[]` as a `.ics` attachment on `registrationReceivedEmail` and `registrationApprovedEmail`. Reuse `ics` and existing iCal builder.
- Add a **Schedule** card to the portal with round status + the player's pairing if known.

**New**: `src/components/public/portal-schedule.tsx`. **Modified**: `src/lib/email-templates.ts`, portal route + page.

#### A3. Pre-event reminders (T-7d, T-1d)

- Nightly cron at 06:00 Europe/Berlin (mirror existing `daily-summary-cron.ts`).
- Group players by registrant email, one bundled reminder per `(registrantEmail, preferredLocale)`, respect `EmailPreference[REMINDER]`.
- Idempotent via `ReminderSent (tournamentId, email, kind)`.

**New**: `src/lib/jobs/tournament-reminders.ts`, `src/app/api/cron/tournament-reminders/route.ts`. **Schema**: `ReminderSent` table.

#### A4. Player-controlled bye request

- `ExcludedRound` exists; add `status` (`AUTO`/`PENDING`/`APPROVED`/`REJECTED`), `requestedBy`, `requestedAt`, `note`.
- Cutoff via `Tournament.byeRequestCutoffHours` (default 24h before round). After cutoff → `PENDING` requires arbiter approval.
- Pairing engine ignores anything not `AUTO`/`APPROVED`.
- KNOCKOUT / KNOCKOUT_TEAM: surfaces as **Withdraw** (B7) instead.

**New**: `src/components/public/portal-byes.tsx`, `src/app/api/public/tournaments/[slugOrId]/byes/route.ts`. **Schema** updates.

#### A5. Tournament rules acknowledgment (Ausschreibung)

- Add `Tournament.rulesText` (markdown) and/or `rulesUrl`, `rulesVersion`.
- Registration form: mandatory checkbox "Ich akzeptiere die Turnierausschreibung" linked to a modal showing the text. Records `Player.acceptedRulesVersion`.
- On version bump after registration: portal shows a re-acceptance prompt before the next round.

**New**: `src/components/public/portal-rules-reaccept.tsx`. **Modified**: registration form, tournament-edit admin form, schema, translations.

#### A6. Privacy notice + photo consent at registration

- Privacy notice block at the bottom of the registration form: short summary + link to existing `/datenschutz` (do **not** create a new page). Mandatory acceptance recorded as `Player.acceptedPrivacyVersion` against `Tournament.privacyVersion` (or a global constant).
- Photo consent is **separate, optional**: "Ich erlaube, dass von mir gemachte Fotos im Rahmen der Turnierberichterstattung veröffentlicht werden." Persists to `Player.photoConsent`.
- **Update content** of `src/app/datenschutz/page.tsx` to mention cross-tournament profile aggregation, achievement badges, highlights, and the right-to-erasure flow (D4). Bump `privacyVersion` accordingly.

**Modified**: `src/components/public/registration-form.tsx`, `src/app/datenschutz/page.tsx` (content), schema, translations. **Not new**: `/public/privacy`.

### B. During tournament

#### B1. Portal multi-player switcher

- Replace implicit "first player" with a **player tab strip**: `[Anna] [Ben] [Charlie]`. Single-player case: no strip.
- Persist active player in URL hash `#p=<playerId>`.

**New**: `src/components/public/portal-player-switcher.tsx`. **Modified**: `portal-client.tsx`.

#### B2. Live DWZ delta on portal (plumb existing data)

- Use **already-shipped** `loadPlayerDwzHistory(tournamentId, playerId)` from `src/lib/dwz/loader.ts` (no math reinvented).
- Surface a strip on the portal: `DWZ 1612 → 1626 (+14, vorläufig, 2 Runden offen)`. Tooltip explains provisional vs final.
- Per-round history table behind expand toggle. Link to the existing public-spectator player chart for the dense view.

**New**: `src/components/public/portal-dwz-strip.tsx`. **Modified**: portal route (include `dwz` payload).

#### B3. Standings on portal

- Embed crosstable as a collapsed strip with the active player's row highlighted; link to full crosstable.
- Factor read-side of crosstable page into reusable `<CrosstableTable readonly highlight={playerId}/>`.

#### B4. Pairing-published email notification

- Hook `Round.status → PUBLISHED`. Bundle one email per `(registrantEmail, preferredLocale)`, respect `EmailPreference[PAIRING_PUBLISHED]`.
- Idempotent via `(roundId, registrantEmail)`.

**New**: `src/lib/notify/round-published.ts`.

#### B5. Live "I just won" highlight detection

**Hook point**: `src/app/api/public/tournaments/[slugOrId]/results/confirm/route.ts:94` inside the existing transaction.

**Pure detector** `detectHighlights(pairing, playerHistory) → Highlight[]`:
- `GIANT_SLAYER` (≥ +150 DWZ), `UPSET_GIANT_SLAYER` (≥ +300)
- `STREAK_3` / `STREAK_5`
- `COMEBACK` (won after losing prior round)
- `CLUB_DERBY` (same `clubNumber`)
- `PERFECT_HALF` (undefeated through half the rounds)
- `BOARD_HERO` (team — only player on the team to win this round)

Same code path for `Pairing` and `BoardPairing`. **Team-captain bulk submission**: detector iterates `BoardPairing[]` inside the captain transaction; up to N highlights fire.

**Delivery**: persist `Highlight (playerId, type, payload Json, createdAt, dismissedAt)`. Portal API returns unread highlights; `portal-client.tsx` shows a `sonner` toast with `[Share]/[Dismiss]`. `[Share]` opens share sheet pointing at `/api/og/highlight/[id]` (1200×630 + 1080×1920 OG variants via `@vercel/og`).

**New**: `src/lib/highlights/detect.ts` + tests, `src/app/api/og/highlight/[id]/route.tsx`, `src/components/public/portal-highlight-toast.tsx`. **Schema**: `Highlight` model. **Modified**: confirm route. **Dependency**: add `@vercel/og`.

#### B6. Walk-in / arbiter-entered portal access via QR slip

- Extend `MagicLinkToken.scope` enum with `WALK_IN_PORTAL`: token bound to a single `playerId` instead of `(email, tournamentId)`.
- Arbiter generates a per-player slip:
  - QR → `/public/tournaments/[id]/portal/access?t=<rawToken>`
  - Backup 6-digit `Player.claimCode` (also doubles as profile-claim code in D3)
  - Player name, board, tournament name
- Endpoint validates token; sets cookie variant `__portal_{tournamentId}` payload `{playerId, expires}`. Portal logic accepts either `{email}` or `{playerId}`.
- Switcher (B1) hidden for walk-in tokens. All journey steps that require email gracefully degrade.

**New**: `src/app/public/tournaments/[slugOrId]/portal/access/page.tsx`, `src/lib/print/walkin-slip.tsx`, `src/app/api/admin/tournaments/[id]/walkin-slips.pdf/route.ts`. **Modified**: `src/lib/magic-link.ts` (scope), `src/lib/portal-auth.ts` (cookie variant), portal route resolver.

#### B7. Withdrawal from tournament

- Distinct from bye. Player-facing portal action with confirmation modal. Sets `Player.withdrawnAt`, `withdrawnReason`. Pairing engine treats as unpairable from `withdrawnAt` onwards.
- Remaining-round results = forfeit-loss (existing forfeit handling).
- KNOCKOUT / KO_TEAM: bracket awards opposing slot (existing forfeit semantics).
- Crosstable shows "withdrew after round N".

**New**: `src/components/public/portal-withdraw.tsx`, `src/app/api/public/tournaments/[slugOrId]/withdraw/route.ts`. **Modified**: schema, pairing-engine read paths (verify `withdrawnAt`).

#### B8. Result dispute / correction

- Within `Tournament.disputeWindowMinutes` (default 60) after confirmation, both players see "Dispute this result" on the portal.
- Creates `ResultDispute (pairingId? | boardPairingId?, raisedByPlayerId, claimedResult, reason, status, ...)`.
- Arbiter dashboard surfaces pending disputes. Resolution overwrites the result via the same code path as confirmation; recomputes `Round.status`.
- Locked once dispute window closes AND `Round.status = COMPLETED`.
- Dispute resolution that flips a result also dismisses any prior `Highlight` row for the affected player.

**New**: `src/components/public/portal-result-dispute.tsx`, `src/app/api/public/tournaments/[slugOrId]/disputes/route.ts`, `src/app/(dashboard)/tournaments/[id]/disputes/page.tsx`. **Schema**: `ResultDispute` model. **Modified**: confirm transaction.

#### B9. Startgeld payment-status documentation (Tournelo collects, we record)

- New `Player.entryFeeStatus` enum (`WAIVED`/`PAID`/`UNPAID`) default `UNPAID`.
- New `Tournament.entryFeeAmount Decimal?` and `Tournament.defaultFeeStatus` enum.
- Arbiter UI: per-player toggle "Startgeld bezahlt" + bulk "Alle als bezahlt markieren". Pairing engine does **not** gate.
- Portal: "Startgeld: 25 € — bezahlt ✓" / "noch zu zahlen — bitte am Turniertisch begleichen".
- Personal report (C1) carries a "Startgeld" line.

**New**: `src/components/public/portal-fee-status.tsx`. **Modified**: existing arbiter players-table component, schema, translations.

#### B10. First-time onboarding walkthrough

- Detect first portal visit (`Player.firstPortalVisitAt IS NULL` or cookie).
- 3-step modal walkthrough, skippable, locale-correct, links to relevant `bilingual-help-page` anchors. Persistent dismissal in cookie; once per tournament.

**New**: `src/components/public/portal-onboarding.tsx`. **Modified**: schema (`Player.firstPortalVisitAt`), translations.

### C. End of tournament

#### C1. Personal tournament report (per-player PDF)

- Server-rendered PDF at `/api/public/tournaments/[slugOrId]/players/[playerId]/report.pdf` (token-gated by portal cookie — accepts both email and walk-in cookies).
- Locale: registrant's `preferredLocale`.
- Content: cover (player, club, placement, score, perf rating), per-round table (round, opponent + DWZ, color, result, DWZ delta, cumulative DWZ), summary (Buchholz/SoS, color balance, Rp), achievements earned this tournament, **Startgeld line**.
- Team tournaments: extra line "Team: <Name> finished <place>".
- Library: `@react-pdf/renderer`.
- Auto-emailed to registrant on `Tournament.status → COMPLETED` (one email per registrant, attached PDF per player). Walk-ins (no email): downloadable from portal only.

**New**: `src/lib/reports/player-report.tsx`, `src/app/api/public/tournaments/[slugOrId]/players/[playerId]/report.pdf/route.ts`, `src/lib/notify/tournament-completed.ts`. **Dependency**: `@react-pdf/renderer`.

> **Status (2026-12-13, review fixes 2026-12-14): the completion mail shipped; the PDF attachment did not.**
> - The mail (`src/lib/notify/tournament-completed.ts`) is sent by the daily reminder cron (`runTournamentCompletedMails` in `src/lib/jobs/tournament-reminders.ts`): published, real tournaments in COMPLETED whose `Tournament.completedAt` lies between 7 days and 2 hours ago (grace for result corrections; migration `20261213140000_tournament_completed_at`). `completedAt` is stamped by the writers of COMPLETED (status sync, settings PUT, `completeDecidedBracketStage`, manual setStatus) and cleared when the status leaves COMPLETED (round deletion, reset, type conversion, reopen). Imports (backup, TRF / SWT, SWT update), restores and copies never set it (and clear a stale one; every status write writes it, ESLint `tournament-status/completed-at-with-status`), and tournaments finished before the column existed hold NULL: the cron never mails them; the button can.
> - The arbiter can send it at once: "Send reports now" on the overview (`POST /api/tournaments/[id]/notify-completed`, audited as `TOURNAMENT_COMPLETED_MAIL_SENT` with `{ sent, skipped, failed }`); 409 before completion, for a test copy and for an unpublished tournament (the button is disabled with the reason). The cron's sends are audited like the reminders (`SYSTEM_REMINDER_SENT`, `meta.kind: "TOURNAMENT_COMPLETED"`, a hash of the address).
> - Once per (tournament, normalized email), claim then send: the `ReminderSent` row (kind `TOURNAMENT_COMPLETED`, migration `20261213120000_reminder_kind_tournament_completed`) is created first — a unique violation means another run or the button has it, skipped — and deleted again when the transport refuses the mail (`sendEmail` answers `{ ok }`). A failed address is retried by the button at any time, by the cron only while the tournament is in its window. The reminder job uses the same claim-then-send order.
> - Recipients: active players and withdrawn players with at least one game (white with an opponent, black, or a board game of a team tournament), grouped by normalized email (trim, lower case) with the group's most frequent locale (a tie: the default locale); opt-out `TOURNAMENT_COMPLETED` (compared case-insensitively).
> - The mail carries no login. It links to the tournament's portal page, where the recipient requests a sign-in link; email portal tokens stay redeemable for a COMPLETED tournament. The portal of a COMPLETED tournament refuses its mutations (withdraw, byes, check-in, accepting the rules, registration: 409 `apiError.tournamentFinished*`) and shows a "Personal report" card per player of the email that the mail goes to, a withdrawn player who played included (their own row is listed too). The report route answers only for a COMPLETED tournament (409 `REPORT_NOT_YET_AVAILABLE`) with `cache-control: private, no-store`, authorized by the portal cookie. Every portal route compares the cookie's email with `Player.email` case-insensitively.
> - The report is still the HTML fallback of `player-report.tsx` (no `@react-pdf/renderer`, no new dependency). It lists the player's own badges of the tournament (translated, real-identity profiles only) and escapes every name.
> - Deferred: a real PDF attachment; a per-tournament opt-out (only the global `TOURNAMENT_COMPLETED` preference exists). Open (`docs/plans/open-issues-after-refactoring.md`): a tournament finished through portal result submissions does not reach COMPLETED by itself (A24); OPERATIONS collaborators can press the button (A25).

#### C2. Prize visibility on portal

- Render `PrizeConfig` rows as a **Prize structure** card. Post-completion mark the player's earned place.

**New**: `src/components/public/portal-prizes.tsx`.

### D. Post-tournament — cross-tournament identity (mirrors arbiter profile)

#### D1. Stylized public player profile (read-only by default; mirrors arbiter)

**URL**: `/public/players/[slugOrId]` — exact mirror of `/public/arbiters/[slugOrId]`.

**Resolver** (mirror `src/lib/public/resolve-arbiter.ts`): new `src/lib/public/resolve-player-profile.ts` with priority:
1. `PlayerProfile.publicSlug = X` AND `consent = OPT_IN` → claimed profile
2. `PlayerProfile.profileKey = X` (e.g. `fide-12345678`, `dsb-12345-67`, `email-<sha256>`) AND `consent = OPT_IN` → claimed profile by canonical key
3. `PlayerProfile.profileKey = X` AND `consent = NONE` AND tournaments-with-this-key has `≥1 Player.profileConsent = OPT_IN` → **stub** (mirrors arbiter unclaimed-stub semantics)
4. else → 404

**`PlayerProfile` model** (new — mirrors `ArbiterAlias`):

```
model PlayerProfile {
  id              String    @id @default(cuid())
  profileKey      String    @unique  // 'fide-12345678' | 'dsb-12345-67' | 'email-<sha256>'
  publicSlug      String?   @unique
  displayName     String?
  bio             String?
  consent         ProfileConsent @default(NONE)  // NONE | OPT_IN | OPT_OUT — profile-level default
  claimedByUserId String?
  claimedByUser   User?     @relation(fields: [claimedByUserId], references: [id], onDelete: SetNull)
  claimedAt       DateTime?
  createdAt       DateTime  @default(now())
  updatedAt       DateTime  @updatedAt
  @@index([claimedByUserId])
}
```

**Branding**: when `claimedByUserId` is set, the profile inherits `User.bio`, `User.avatarUrl`, `User.bannerUrl`, `User.accentColor`, `User.socialLinks` (the same fields the arbiter plan added). A User who is **both** an arbiter and a player gets a unified visual identity across both profile pages — by design. Phase 2 may add per-profile overrides if users ask.

**Aggregation**: query all `Player` rows whose derived key matches `profileKey`, pulling results from both `Pairing` and `BoardPairing`. Same union pattern as `getArbiterTournamentIds` (`src/lib/arbiter/aggregate.ts`); new `src/lib/profile/aggregate.ts` mirrors it.

**Privacy posture (opt-in, GDPR-aligned, mirrors arbiter)**:
- `PlayerProfile.consent` defaults to `NONE` (= not visible).
- `Player.profileConsent` is a per-tournament override (`NONE` inherits, `OPT_IN`/`OPT_OUT` overrides).
- Tournaments where `Player.profileConsent = OPT_OUT` are excluded from the profile.
- Tournaments where `Player.profileConsent = OPT_IN` (or `NONE` and `Tournament.profileVisibilityDefault = INCLUDE`) are included, **but only** when the parent `PlayerProfile.consent = OPT_IN` (or stub for unclaimed-but-flagged profiles).
- Walk-in players: arbiter captures verbal consent and ticks `Player.profileConsent = OPT_IN` at the desk. Profile remains a stub until somebody claims it.

**Page sections** (mirror arbiter structure where reasonable):
1. Header — banner, generated avatar (initials + club color in v1; `User.avatarUrl` if claimed and provided), name, club chip, federation, "playing since {year}", QR / iCal / RSS / share icons
2. Bio + social row (claimed only) — `User.bio`, `User.socialLinks`
3. Stats tiles — tournaments played, total games, win-rate, avg. opponent rating, Rp average, federations encountered. Reuse `LandingStats` style
4. Tournament grid — `LandingFilterBar` + `TournamentCard`. **Paginated** (50/page per pagination rule for cross-tournament aggregators)
5. DWZ progression chart — career DWZ over time (uses existing DWZ data; chart from `src/components/dwz/dwz-history-chart.tsx`)
6. Achievement badges wall (D2)
7. Recent highlights feed (B5 highlights opted to public)
8. Head-to-head shortcuts — "vs <PlayerName>" links
9. Stub-state banner (unclaimed only) — "Ist das dein Profil? Anmelden und Profil beanspruchen." → CTA to `/profile/claim?key=<profileKey>`

Stub pages: omit sections 2 (no bio), 6 (no badges), 7 (no highlights — those require consent to share). `<meta name="robots" content="noindex,follow">` on stubs (matches arbiter convention). Claimed profiles get default `index,follow`.

**OG image**: `src/app/public/players/[slugOrId]/opengraph-image.tsx` (mirror arbiter convention — Next.js auto-generates OG meta from this file).

**Files**:
- `src/app/public/players/[slugOrId]/page.tsx`
- `src/app/public/players/[slugOrId]/layout.tsx`
- `src/app/public/players/[slugOrId]/loading.tsx`
- `src/app/public/players/[slugOrId]/not-found.tsx`
- `src/app/public/players/[slugOrId]/opengraph-image.tsx`
- `src/lib/public/resolve-player-profile.ts` (mirror `resolve-arbiter`)
- `src/lib/profile/aggregate.ts` (mirror `arbiter/aggregate`)
- `src/lib/profile/highlights.ts` (mirror `arbiter/highlights`)
- `src/lib/profile/key.ts` — derived-key + `normalizePlayerName` (parallel to `normalizeArbiterName`)
- `src/components/profile/{header,stats,grid,dwz-chart,badges-wall,highlights-feed,head-to-head,stub-banner,qr-widget}.tsx`
- `src/app/api/public/players/[slugOrId]/{tournaments,stats,activity,tournaments.ics,tournaments.rss}/route.ts` (mirror arbiter API surface exactly)
- Schema: `PlayerProfile`, `ProfileConsent` enum, `Player.profileConsent` enum

#### D2. Achievement badges

**Pure detector** `detectBadges(profileKey) → Badge[]` over the consenting set. Same architecture as B5.

**Catalog**:
- Per-tournament: `Perfect Score`, `Comeback Kid`, `Giant Slayer`, `Marathon Game`, `Club Champion`, `DWZ Norm`, `No Forfeits`, `Color Balanced`
- Cumulative: `Iron Player` (10/25/50), `Centurion` (100 games), `Rivalry Won`, `Streak`, `Team Carrier`

Persisted to `AchievementBadge (profileKey, type, awardedAt, payload Json)`. Recomputed on tournament completion (incremental) and on profile visit (best-effort cache refresh > 24h). Each badge has its OG card at `/api/og/badge/[id]`.

**New**: `src/lib/badges/{catalog,detect}.ts` + tests, `src/app/api/og/badge/[id]/route.tsx`. **Schema**: `AchievementBadge`.

> **Status (2026-12-13, review fixes 2026-12-14): six badge types shipped.**
> - Shipped (`BADGE_CATALOG[type].shipped`): PERFECT_SCORE, NO_FORFEITS (per tournament, payload `{ tournamentId }`, revocable) and IRON_PLAYER_10/25/50, CENTURION (cumulative, payload `{}`, never revoked). Every number comes from the catalogue (`threshold`; `MIN_GAMES_PER_TOURNAMENT_BADGE` = 5 for both per-tournament badges) and reaches the translated description as `{count}` (ICU plural in all 31 bundles).
>   - A per-tournament badge needs a finished entry: tournament COMPLETED, player not withdrawn, not a moved-out row.
>   - PERFECT_SCORE: at least 5 games over the board, every one won, no forfeited game, and every COMPLETED round of the tournament played over the board (`roundsPlayed === roundsHeld` of the aggregate): a bye, an absence (a team reserve who sat out rounds) or a forfeit either way disqualifies.
>   - NO_FORFEITS: at least 5 games over the board and no forfeited game — no loss by forfeit, no double forfeit, no forfeit scored as a draw. A forfeit win (the opponent did not show) does not count against it.
>   - IRON_PLAYER_10/25/50: that many COMPLETED tournaments with at least one game over the board (moved-out rows not counted). CENTURION: 100 games over the board in COMPLETED tournaments.
> - Writer `src/lib/badges/award.ts`: aggregate (`aggregateTournaments`, board games of team tournaments included) → detect → one transaction that first re-reads the profile `FOR SHARE` (still claimed, still a real-identity key) and then writes (`createMany` with `skipDuplicates` on the `(profileId, type, payload)` key; per-tournament badges of aggregated tournaments no longer earned are deleted). Claimed profiles keyed by a real identity only (`isBadgeEligibleKey`: `fide-`, `dsb-`, `nat-`; never `email-`, which one address shared by a family would merge); no profile row is ever created.
> - Triggers: fire-and-forget after a tournament reaches COMPLETED (`fireTournamentCompleted`, `src/lib/tournament-completed-hooks.ts`: `syncTournamentStatus` on `db`, the settings PUT after its transaction, `completeDecidedBracketStage`, the manual setStatus) and after a profile claim (magic link and claim code). Imports fire nothing: a backup, TRF or SWT import or an SWT update that ends in COMPLETED (`syncTournamentStatus(…, { imported: true })`) gets its badges only from the backfill or the next claim of a profile. No write on a page visit (the "best-effort refresh on profile visit" above was not built). A reopen fires nothing; the next completion reconciles.
> - Display: the badge wall on the public player page (claimed, real-identity profiles; translated `badges.<TYPE>.title|description`, the tournament linked), the personal report, the share image `/api/og/badge/[id]` (German; 404 for an unshipped type, an unclaimed profile, an `email-` key or consent other than OPT_IN; cached like the sibling OG cards).
> - Backfill for profiles claimed earlier: `npx tsx scripts/backfill-badges.ts [--dry-run]` (skips `email-` keys).
> - Deferred: the nine other types (COMEBACK_KID, GIANT_SLAYER, MARATHON_GAME, CLUB_CHAMPION, DWZ_NORM, COLOR_BALANCED, RIVALRY_WON, STREAK, TEAM_CARRIER) — in the enum and the catalogue, `shipped: false`, detected and shown nowhere. Badges for people known only by an email address need a per-person identity (open issue A23).

#### D3. Identity claim — three modes

| Mode | Trigger | Coverage |
|---|---|---|
| **Read-only stub** | Default for everyone | 100% — works for emailless walk-ins, kids |
| **Email-based claim** | Profile → "Claim this profile" → enter `(fideId OR nationalId) + birthYear` → if a `Player` row matches and has an email, send `MagicLinkToken (scope = PROFILE_CLAIM)` to that email | Players with an email recorded somewhere |
| **Arbiter claim code** | Player visits `/profile/claim` with the printed 6-digit code (same `Player.claimCode` as the walk-in slip) | Anyone whose tournament prints startlists with codes — including walk-ins |

**On successful claim**:
1. If no `User` exists for the claimant's email: create one with `role = VIEWER`, `name` populated from the matched `Player.name`. Mirrors how arbiter claims a profile (the arbiter is already a User; here we may need to create one).
2. Set `PlayerProfile.claimedByUserId = user.id`, `claimedAt = now()`, `consent = OPT_IN`.
3. Issue a session cookie via the standard NextAuth path.
4. Redirect to `/account/profile` — the **same page** as the arbiter settings, now showing both an **Arbiter** tab (if the User has profile-enabled = true) and a **Player** tab (always shown when at least one `PlayerProfile.claimedByUserId = user.id`).

**Multi-profile per User**: a parent who claims profiles for two kids has two `PlayerProfile` rows linked to the same User. The Player tab in `/account/profile` lists all of them with switching. Each profile row lets the user toggle `consent`, set `publicSlug`, set `displayName`, and (phase 2) override branding per profile.

**Schema additions** (consolidates with the original ProfileClaim concept):
- `MagicLinkToken.scope` enum (`TOURNAMENT_PORTAL` | `PROFILE_CLAIM` | `WALK_IN_PORTAL`)
- `MagicLinkToken.playerId String?` (set when scope = `WALK_IN_PORTAL`)
- `MagicLinkToken.profileKey String?` (set when scope = `PROFILE_CLAIM`)
- `Player.claimCode String?`
- `PlayerProfile` model (above)

**Files**:
- `src/app/public/profile/claim/page.tsx`
- `src/app/api/public/profile/claim/route.ts`
- Extend `/account/profile`: add a Player tab — `src/components/account/player-profiles-tab.tsx`
- `src/lib/magic-link.ts` — scopes
- Schema updates

#### D4. GDPR — right to erasure (Article 17)

- Action visible only when claimed: "Profil löschen / Daten anonymisieren" on `/account/profile` Player tab.
- Behavior: anonymize all `Player` rows tied to `profileKey` — replace `name` with "Anonym {short hash}", null `email`, `nationalId`, `pkz`, `dwzIndex` cleared from PII view (kept in tournament records as raw bytes for crosstable integrity per legitimate-interest carve-out, with a documented retention policy in `/datenschutz`).
- Drop `Highlight`, `AchievementBadge`, `PlayerProfile` rows for that key.
- Soft-delete with **7-day grace period** + cancel-link in confirmation email. Cron executes pending erasures.

**New**: `src/app/api/public/profile/[key]/erase/route.ts`, `src/lib/jobs/profile-erasure-cron.ts`, `src/app/api/cron/profile-erasure/route.ts`. **Schema**: `ProfileErasureRequest`.

#### D5. GDPR — right to data portability (Article 20)

- "Daten exportieren" action on the claimed Player tab → JSON download with everything tied to the profile key (profile, consents, tournaments, pairings, board pairings, highlights, badges, disputes, transactional-email log).
- HMAC-signed for provenance.

**New**: `src/app/api/public/profile/[key]/export/route.ts`, `src/lib/profile/export.ts` + tests.

---

## Cross-cutting concerns

### Multi-player-per-email

| Step | Behavior |
|---|---|
| Registration | Single submission, multiple `players[]`, registrant block separate, locale captured. Honour invite token. |
| Confirmation email | One message in registrant locale, single `.ics`. |
| Reminders / pairing-published / completed | Bundled per `(registrantEmail, preferredLocale)`, prefs respected. |
| Magic link | Issued to registrant email, tournament-scoped. |
| Walk-in slip | Per player; no email needed. |
| Portal | Player switcher when ≥2 players linked. |
| Bye / Withdraw / Dispute / Highlights / Reports | Per player. |
| Profile claim | Email-claim presents a chooser — one email may claim multiple `PlayerProfile` rows. The same `User` ends up linked to all of them. |

### Locale on outbound email

- `Player.preferredLocale` captured at registration (default to current request locale).
- Bundled-email group key includes locale; rare locale-mismatch within a registrant splits bundles.
- `getTranslations({locale: player.preferredLocale})` from `next-intl` server.
- Preferences page lets the registrant change locale.

### Email preferences and one-click unsubscribe

- `EmailPreference (email, kind, optedOut)` unique `(email, kind)`. Kinds: `REMINDER`, `PAIRING_PUBLISHED`, `TOURNAMENT_COMPLETED`, `PROFILE_CLAIM`, `ALL`.
- Every outbound email's footer carries one-click unsubscribe → `/public/email-preferences?token=<signed>`. No login.
- Notify functions check prefs before sending. Magic-link / claim tokens are transactional and bypass.

**New**: `src/lib/email/preferences.ts`, `src/app/public/email-preferences/page.tsx`. **Schema**: `EmailPreference`.

### Team captain workflow — explicit Phase-1 verification

Before claiming team-tournament coverage:
1. Locate the team-result code path during implementation (likely `src/app/api/public/tournaments/[slugOrId]/team-results/` or similar).
2. Document whether captains bulk-confirm or each player individually confirms.
3. If bulk: highlight detector + dispute window apply per `BoardPairing` row inside the captain's transaction.
4. If individual: identical to non-team flow.

Verification result documented in the Phase-1 PR description.

### Tournament-type matrix (all 7 in scope)

| Feature | SWISS | RR | WAM | KO | SWISS_TEAM | RR_TEAM | KO_TEAM |
|---|---|---|---|---|---|---|---|
| Multi-player registration | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Calendar / schedule / reminders | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Bye request | ✓ | ✓ | ✓ | n/a→Withdraw | ✓ | ✓ | n/a→Withdraw |
| Withdrawal | ✓ | ✓ | ✓ | ✓ (forfeit bracket) | ✓ | ✓ | ✓ |
| Walk-in slip | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Rules / privacy / photo / fee status | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Onboarding walkthrough | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Portal switcher | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Live DWZ | ✓ | ✓ | ✓ | ✓ | ✓ (boards) | ✓ (boards) | ✓ (boards) |
| Standings strip | ✓ | ✓ | ✓ | ✓ (bracket) | ✓ | ✓ | ✓ (bracket) |
| Pairing-published email | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Highlights | ✓ | ✓ | ✓ | ✓ | + `BOARD_HERO` | + `BOARD_HERO` | + `BOARD_HERO` |
| Result dispute | ✓ | ✓ | ✓ | ✓ | ✓ (per board) | ✓ | ✓ |
| Personal report | ✓ | ✓ | ✓ | ✓ | + team line | + team line | + team line |
| Profile / Badges | merges Pairing + BoardPairing across all 7; team-only `Team Carrier` | | | | | | |
| GDPR erasure / export | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |

**Justified exclusion**: KNOCKOUT and KO_TEAM lack half-point bye semantic; A4 surfaces as B7 Withdraw.

---

## Data model — migrations

Single migration `add_player_journey_bundle`.

**Reuse already-present (from arbiter-profile work)**: `User.bio`, `User.avatarUrl`, `User.bannerUrl`, `User.accentColor`, `User.socialLinks`, `User.publicSlug`, `User.profileEnabled`. **Do not re-add.**

**Tournament adds**:
- `profileVisibilityDefault` enum (`INCLUDE`, `EXCLUDE`) default `INCLUDE`
- `byeRequestCutoffHours Int @default(24)`
- `disputeWindowMinutes Int @default(60)`
- `rulesText String?`, `rulesUrl String?`, `rulesVersion String?`
- `entryFeeAmount Decimal?`, `defaultFeeStatus FeeStatus @default(UNPAID)`
- `privacyVersion String @default("1.0")`

**Player adds**:
- `registeredBy Json?`
- `preferredLocale String @default("de")`
- `profileConsent ProfileConsent @default(NONE)` — per-tournament override
- `claimCode String?`
- `entryFeeStatus FeeStatus @default(UNPAID)`
- `withdrawnAt DateTime?`, `withdrawnReason String?`
- `acceptedRulesVersion String?`, `acceptedPrivacyVersion String?`
- `photoConsent Boolean @default(false)`
- `firstPortalVisitAt DateTime?`

**ExcludedRound adds**: `status`, `requestedBy`, `requestedAt`, `note`.

**MagicLinkToken adds**: `scope` enum, `playerId`, `profileKey`.

**New tables**:
- `PlayerProfile` (above)
- `ReminderSent (id, tournamentId, email, kind, sentAt)` unique `(tournamentId, email, kind)`
- `Highlight (id, playerId, type, payload Json, createdAt, dismissedAt)`
- `AchievementBadge (id, profileKey, type, awardedAt, payload Json)` unique `(profileKey, type, payload->>'tournamentId')` for per-tournament; `(profileKey, type)` for cumulative
- `EmailPreference (id, email, kind, optedOut, updatedAt)` unique `(email, kind)`
- `ResultDispute (id, pairingId?, boardPairingId?, raisedByPlayerId, claimedResult, reason, status, createdAt, resolvedAt, resolvedByUserId, resolution)`
- `ProfileErasureRequest (id, profileKey, requestedAt, executeAt, executedAt?, cancelledAt?, signature)`

**Enums**: `ProfileConsent (NONE, OPT_IN, OPT_OUT)`, `FeeStatus (WAIVED, PAID, UNPAID)`, `MagicLinkScope (TOURNAMENT_PORTAL, PROFILE_CLAIM, WALK_IN_PORTAL)`, `ExcludedRoundStatus`, `RegisteredByRelationship`, `EmailPreferenceKind`, `DisputeStatus`.

All new tables get `@@index` on access-pattern columns.

---

## i18n

New namespaces in `messages/(de,en).json`:
- `registration.bulk.*`, `registration.rules.*`, `registration.privacy.*`, `registration.photoConsent.*`
- `portal.{schedule,dwz,prizes,byes,switcher,feeStatus,withdraw,dispute,onboarding,rulesReaccept}.*`
- `email.{reminder,pairingPublished,tournamentCompleted,preferences,unsubscribe}.*`
- `highlights.*` (per type — title, description, share-caption)
- `badges.*` (per type — title, description, criteria, share-caption)
- `playerProfile.*` (mirrors `arbiterProfile.*`)
- `playerProfile.claim.*`, `playerProfile.erase.*`, `playerProfile.export.*`
- `walkin.slip.*`

Email templates accept `locale` param; default `de`. DSB terminology in DE preserved.

---

## Testing strategy (TDD per project memory)

Tests first, implementation second.

### Unit (Vitest)
- `src/lib/highlights/__tests__/detect.test.ts` — table-driven, ~30 cases per type, boundary conditions, team `BOARD_HERO`, individual + team paths.
- `src/lib/badges/__tests__/detect.test.ts` — every catalog entry, per-tournament + cumulative.
- `src/lib/profile/__tests__/{aggregate,key,export}.test.ts` — derived-key precedence, cross-tournament aggregation, Pairing+BoardPairing union, consent filter.
- `src/lib/public/__tests__/resolve-player-profile.test.ts` — resolution priority, stub vs claimed.
- `src/lib/reports/__tests__/player-report.test.tsx` — React-PDF doc; numbers + locale strings asserted.
- `src/lib/jobs/__tests__/{tournament-reminders,profile-erasure-cron}.test.ts`.
- `src/lib/notify/__tests__/{round-published,tournament-completed}.test.ts`.
- `src/lib/email/__tests__/preferences.test.ts`.
- `src/lib/highlights/__tests__/dispute-revoke.test.ts`.

### Real-world fixtures (per memory)
Add to `e2e/fixtures/real-trf/`:
- One real DSB Swiss individual TRF
- One real SWISS_TEAM TRF
- One real ROUND_ROBIN TRF

### E2E (Playwright, `e2e/tests/{api,ui}`)
- `e2e/tests/api/registration-bulk.test.ts` — multi-player; rules+privacy+photo persisted; reminder bundles; respects invite-token plan.
- `e2e/tests/api/walkin-slip.test.ts` — slip generated; QR scanned; portal session bound to playerId.
- `e2e/tests/api/highlights-confirm.test.ts` — upset → highlight + portal toast payload.
- `e2e/tests/api/dispute-flow.test.ts` — dispute → arbiter resolves → result + highlight revoked.
- `e2e/tests/api/withdrawal-flow.test.ts` — withdraw mid-event; remaining rounds forfeit.
- `e2e/tests/api/profile-aggregation.test.ts` — same FIDE-ID across tournaments; consent filter.
- `e2e/tests/api/profile-stub-vs-claimed.test.ts` — unclaimed renders as stub; claimed adds bio/social/badges.
- `e2e/tests/api/profile-claim-creates-user.test.ts` — email claim creates VIEWER User; `/account/profile` shows Player tab.
- `e2e/tests/api/profile-claim-arbiter-code.test.ts` — claim via printed code; covers walk-in path.
- `e2e/tests/api/profile-erasure.test.ts` — request → 7-day grace → cron → 404; cancel reverses.
- `e2e/tests/api/profile-export.test.ts` — JSON shape + signature verifies.
- `e2e/tests/api/email-preferences.test.ts` — unsubscribe link toggles; cron skips opted-out.
- `e2e/tests/api/locale-on-email.test.ts` — DE registrant gets DE; EN gets EN.
- `e2e/tests/api/fee-status.test.ts` — arbiter mark paid; portal reflects.
- `e2e/tests/api/rules-reaccept.test.ts` — bump version; portal forces re-acceptance.
- `e2e/tests/ui/portal-multi-player.test.ts` — switcher; URL hash persistence.
- `e2e/tests/ui/portal-onboarding.test.ts` — walkthrough on first visit, dismissed thereafter.
- `e2e/tests/ui/portal-highlight-toast.test.ts` — toast + share sheet.
- `e2e/tests/ui/portal-withdraw-confirmation.test.ts`.
- `e2e/tests/ui/profile-page-claimed.test.ts` — full sections render; OG meta present.
- `e2e/tests/ui/profile-page-stub.test.ts` — stub layout; claim CTA visible; `noindex` meta.
- `e2e/tests/ui/account-profile-player-tab.test.ts` — Player tab appears post-claim alongside Arbiter tab.
- `e2e/tests/ui/personal-report.test.ts` — PDF text via pdf-parse.
- `e2e/tests/ui/walkin-slip-print.test.ts` — print preview.

### UI/UX QA matrix (role × page × viewport × locale × auth)

| Page | Roles | Viewports | Locales | Auth |
|---|---|---|---|---|
| Registration (bulk + rules + privacy + photo) | anon | 360, 768, 1280, 1920 | de, en | n/a |
| Portal (switcher / DWZ / standings / prizes / fee / byes / withdraw / dispute / onboarding / rules-reaccept) | registrant 1/2/5 players + walk-in | 360, 768, 1280 | de, en | email cookie + walk-in cookie |
| Highlight toast | registrant | 360, 768 | de, en | email cookie |
| Walk-in slip print | n/a (PDF) | A4, Letter | de, en | n/a |
| Personal report PDF | n/a (PDF) | n/a | de, en | n/a |
| Email-preferences unsubscribe | anon (token) | 360, 768, 1280 | de, en | signed token |
| Public player profile (claimed + stub) | anon | 360, 768, 1280, 1920 | de, en | none + claimed |
| Profile claim (email + arbiter code) | claimant | 360, 768, 1280 | de, en | n/a |
| `/account/profile` with Arbiter+Player tabs | claimant who is also arbiter | 1280, 1920 | de, en | session |
| Arbiter dispute dashboard | ADMIN, ARBITER | 1280, 1920 | de, en | session |
| Walk-in slip batch print | ADMIN, ARBITER | 1280 | de, en | session |
| `/datenschutz` (updated content) | anon | 360, 768, 1280 | de, en | n/a |

Plus:
- **axe-core** scan on every new public page; zero serious/critical.
- **Playwright snapshots** at four viewports for new pages; goldens committed.
- **Sceptical heuristic sweep**: keyboard-only nav, focus, contrast, screen-reader landmarks, error/empty copy, share sheet on iOS/Android, PDF in screen-reader, print legibility, 404 vs stub vs claimed-profile distinction.
- **OG card snapshots** for highlight, badge, profile cards at both aspect ratios.

### Pagination scope
- Profile tournament grid paginates at 50 (cross-tournament — external pool).
- Portal lists do not paginate.
- Arbiter dispute dashboard paginates at 50.

---

## Phase breakdown

| Phase | Contents | Why ordered here |
|---|---|---|
| **0 — Schema** | All migrations in one file | Unblocks everything |
| **1 — Journey-essential** | A1 (multi-player + locale + invite-token honour), A2 (.ics + schedule), A3 (reminders), A5 (rules), A6 (privacy/photo, **update existing /datenschutz**), B1 (switcher), B2 (DWZ on portal), B3 (standings), B4 (pairing-published email), B9 (fee status), B10 (onboarding), C2 (prize) + cross-cutting (locale on email, prefs/unsubscribe) + **team-captain verification** | Closes the journey for already-registered email-having players over existing data |
| **2 — Highlights & dispute & walk-in** | B5 (highlights + toast + OG), B6 (walk-in slip), B7 (withdraw), B8 (dispute) | Builds on switcher + confirm hook; walk-in unlocks the journey for emailless players |
| **3 — End-of-event** | C1 (personal report), A4 (bye request) | Self-contained |
| **4 — Identity & social** | D1 (profile + stub), D2 (badges), D3 (claim → User → /account/profile Player tab) | Mirrors arbiter pattern; depends on phases 1-3 data shape stable |
| **5 — GDPR rights** | D4 (erasure + 7-day cron), D5 (export) | Required before profile is widely advertised |

**Suggested merge sequence with arbiter-profile plan**: arbiter Phase 1 lands first (it owns `User` field migration and `/account/profile` scaffolding); player Phase 0 then layers on top without re-migrating those fields. If both phases land in the same release, fold the migrations into a single file with explicit ordering.

---

## Files to be modified or created

**Modified**:
- `src/components/public/registration-form.tsx`
- `src/lib/validations/registration.ts`
- `src/app/api/public/tournaments/[slugOrId]/register/route.ts`
- `src/lib/email-templates.ts`, `src/lib/email.ts` (locale-aware)
- `src/app/public/tournaments/[slugOrId]/portal/(page,portal-client).tsx`
- `src/app/api/public/tournaments/[slugOrId]/portal/route.ts`
- `src/app/api/public/tournaments/[slugOrId]/results/confirm/route.ts`
- `src/lib/magic-link.ts`, `src/lib/portal-auth.ts`
- `src/app/datenschutz/page.tsx` — content update
- `src/app/(dashboard)/account/profile/page.tsx` — add Player tab
- `src/components/account/profile-form.tsx` — co-exist with new player-profiles-tab
- Pairing-engine read paths (verify `withdrawnAt` honored): `src/lib/pairing/*`
- Existing tournament-edit admin form (rules text/url/version, fee amount/default, profile visibility default)
- Existing arbiter players-table (fee-status toggle, bulk-mark-paid)
- `prisma/schema.prisma`
- `messages/de.json`, `messages/en.json`
- `package.json` — `@vercel/og`, `@react-pdf/renderer`

**New**:
- Portal components: `portal-{player-switcher,schedule,dwz-strip,prizes,byes,withdraw,result-dispute,fee-status,onboarding,rules-reaccept,highlight-toast}.tsx`
- Profile (mirror arbiter): `src/components/profile/{header,stats,grid,dwz-chart,badges-wall,highlights-feed,head-to-head,stub-banner,qr-widget}.tsx`
- Account: `src/components/account/player-profiles-tab.tsx`
- Lib: `src/lib/{highlights/detect,badges/{catalog,detect},profile/{aggregate,key,export,highlights},public/resolve-player-profile,email/preferences,jobs/{tournament-reminders,profile-erasure-cron},notify/{round-published,tournament-completed},reports/player-report,print/walkin-slip}.ts(x)` + co-located tests
- Cron routes: `src/app/api/cron/{tournament-reminders,profile-erasure}/route.ts`
- OG routes: `src/app/api/og/{highlight/[id],badge/[id]}/route.tsx`
- Public pages: `src/app/public/players/[slugOrId]/{page,layout,loading,not-found,opengraph-image}.tsx`, `src/app/public/profile/claim/page.tsx`, `src/app/public/profile/[key]/erase/page.tsx`, `src/app/public/email-preferences/page.tsx`, `src/app/public/tournaments/[slugOrId]/portal/access/page.tsx`, `src/app/public/tournaments/[slugOrId]/preferences/page.tsx`
- Public APIs: `src/app/api/public/players/[slugOrId]/{tournaments,stats,activity,tournaments.ics,tournaments.rss}/route.ts` — mirror arbiter API surface
- Action APIs: `src/app/api/public/tournaments/[slugOrId]/{byes,withdraw,disputes}/route.ts`, `src/app/api/public/tournaments/[slugOrId]/players/[playerId]/report.pdf/route.ts`, `src/app/api/admin/tournaments/[id]/walkin-slips.pdf/route.ts`, `src/app/api/public/profile/{claim,[key]/erase,[key]/export}/route.ts`
- Dashboard: `src/app/(dashboard)/tournaments/[id]/disputes/page.tsx`
- E2E + fixtures per the test list above

---

## Verification plan

1. `npx prisma migrate dev --name add_player_journey_bundle` — clean migrate; rollback dry-run on a copy of prod-shape db.
2. `npm run lint && npm test` — full unit suite green.
3. `npm run test:e2e:api` and `npm run test:e2e:ui` — full E2E green.
4. **Manual journey** in `de` then `en`, with five personas:
   - **Solo player**: self-registers (rules + privacy + photo), reminders received, DWZ + standings on portal, `Giant Slayer` highlight in round 3, downloads personal report (with fee line), visits public profile, claims via email, exercises export and erasure.
   - **Parent of two**: bulk-registers two children, bundled confirmation + .ics, switches between players in portal, gets pairing-published emails listing both, both kids' highlights, two PDFs on completion, claims both profiles via email (chooser), `/account/profile` shows two Player tabs.
   - **Walk-in (no email)**: arbiter prints slip with QR + claim code, player scans, full portal access, withdraws after round 4, gets personal report from portal, later claims profile via printed code (creates a User account).
   - **Captain (team event)**: bulk-submits 4 board results; each board's player gets their own highlight (`BOARD_HERO` for the deciding board).
   - **Disputer**: confirms a result, disputes within window, arbiter resolves to opposite outcome, prior highlight revoked, personal report reflects corrected result.
5. **Cross-plan compatibility**: with arbiter-profile work merged, an ADMIN who is both arbiter and player sees both `/public/arbiters/<slug>` and `/public/players/<slug>` rendering with shared `User` branding, and a single `/account/profile` page with both tabs.
6. axe-core: zero serious/critical on every new public page.
7. Playwright visual snapshots match goldens at 360 / 768 / 1280 / 1920 in `de` and `en`.
8. OG check: profile / highlight / badge URLs unfurl correctly in WhatsApp + Slack + LinkedIn; `noindex,follow` present on stubs.
9. Team-captain verification: documented finding in Phase-1 PR description.
10. Locale spot-check: register a player in DE, fire reminder cron, confirm DE; same for EN; switch via preferences page.
11. Email-preferences kill-switch: opt-out `REMINDER` → cron skips; opt-out `ALL` → no non-transactional sent; transactional still sent.
12. GDPR erasure dry-run: request → 7-day grace → cancel via email link → nothing anonymized; second run → grace elapses → cron runs → profile 404s; raw tournament data still intact for crosstable.
13. **Datenschutz update** spot-check: text mentions cross-tournament profile aggregation, badges, highlights, erasure flow; `privacyVersion` bumped; existing accepted versions still valid (re-accept prompt only on change post-registration).

---

## Open questions answered along the way (recorded for traceability)

- **Identity**: derived key (`fide-/dsb-/email-`) → `PlayerProfile.profileKey`. URL `/public/players/[slugOrId]` mirrors arbiter. Stub vs claimed mirrors arbiter aliases.
- **Privacy default**: opt-in via `PlayerProfile.consent` + per-tournament `Player.profileConsent` override. Walk-ins: arbiter captures verbal consent at the desk.
- **Photo upload**: deferred to phase 2; v1 uses generated avatar (initials + club color). `Player.photoConsent` captured now to avoid backfill.
- **Highlight delivery**: in-portal `sonner` toast in v1; web push deferred (no VAPID work).
- **Multi-player-per-email**: registrant block + portal switcher + bundled emails + per-player claim resolution. Email-claim presents profile chooser.
- **Walk-in players**: QR slip + `WALK_IN_PORTAL` magic-link scope; `claimCode` doubles as profile-claim code.
- **Startgeld**: status documented (`Player.entryFeeStatus`); collection still external (Tournelo).
- **Withdrawal vs bye**: separate semantics.
- **Result dispute**: configurable window (default 60 min) post-confirmation; arbiter dashboard resolves; revokes downstream highlights.
- **Locale**: per-registrant `preferredLocale`, used for every outbound email.
- **Email preferences**: per-kind `EmailPreference` with one-click unsubscribe; transactional bypasses.
- **GDPR**: erasure (Article 17) with 7-day grace; portability (Article 20) signed JSON.
- **Team captain**: Phase-1 verification step before claiming team coverage.
- **Tournament rules**: versioned acceptance + re-acceptance prompt on bump.
- **Harmonization with arbiter plan**: claim creates User; `/account/profile` gains Player tab; URL/iCal/RSS/OG conventions and components reused; `User` branding fields shared (no per-profile branding in v1).
- **Privacy notice page**: link to existing `/datenschutz` (do not create new); update its text.
