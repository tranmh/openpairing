# Web push: "your pairing is out" on the player's phone, no account needed

> **Status:** built on branch `feat/web-push` (December 2026); this is the plan of record, updated to match what was built. QA: `docs/qa/web-push.md`.

## Context

Players learn about a new round by refreshing the public page or reading the wall list. The only notification today is an email (`src/lib/notify/round-published.ts`), which needs an email address on the player row, is always German in practice, skips team tournaments and is not sent on a full regenerate.

Goal: anyone on a public tournament page taps "Notify me", picks one or more players (or a team, or the whole tournament) and gets a phone notification such as "Round 4: board 12, White, vs Müller" the moment the round is paired. **No registration, no email, no portal login.** A parent can follow two children; a coach can follow a team.

Facts the design rests on (from research):
- `src/app/sw.ts` is built by `@serwist/turbopack` and served at `/serwist/sw.js`, but no client code registered it (before this feature). Push needs it registered.
- There is no publish step: a round is public when its transaction commits. Only `Tournament.visibility` (DRAFT/PUBLISHED) and `isTestCopy` hide it.
- The email trigger `fireRoundPublished` (`src/lib/pairing/round-generation/notify.ts`) is called from every generator except `knockout-team.ts`; it is not called on full regenerate, pairing edits or round delete.
- Public pages address players by cuid (`/players/[playerId]`); names are public; erasure renames to `Anonym-<hash>`, so names are read at send time.
- iOS delivers web push only to a site added to the home screen; `manifest.ts` has `start_url: "/tournaments"`, a login-protected path.

## Customer journeys

### What everyone can expect
- **Cost and effort:** free, no account, no email, no app store. One tap on "Notify me", one browser permission prompt, pick names, done (about 20 seconds).
- **What arrives:** one notification per followed player or team each time a round is paired (a round robin: see Journey A), a few seconds after the arbiter pairs it. It shows on the lock screen even when the browser is closed. Tapping it opens the pairings page of that round.
- **What does not arrive (this version):** results, standings, round-start reminders, arbiter announcements.
- **Not guaranteed:** delivery depends on the phone (battery saver, no signal, notifications muted). The wall list and public page stay the authoritative source; a notification older than 2 hours is dropped instead of delivered late.
- **Stopping:** open "Notify me" again and remove the names, or block notifications in the browser. Follows end by themselves 14 days after the tournament finishes.
- **Per device:** a follow belongs to the phone it was made on. A second phone needs its own follow.

### Journey A — the player (individual tournament)

| When | What the player does | What happens |
|---|---|---|
| Any time after the tournament is published (ideally at check-in, via the QR code on the wall) | Opens the public tournament page, taps "Notify me", allows notifications, searches their name, saves | A confirmation notification arrives at once: "You will be notified about Anna Müller in Stadtmeisterschaft 2027". If it does not arrive, the phone is blocking it and the player knows before round 1 |
| Round is paired | Nothing | "Round 4: board 12, White, vs Müller (1850)". Tap → pairings page, round 4 |
| Player has a bye | Nothing | "Round 4: bye (no game)" / "Runde 4: spielfrei" |
| Arbiter corrects or regenerates the round | Nothing | Only if **this player's** pairing changed: the earlier notification is **replaced** (not added to): "Round 4 changed: board 9, Black, vs Schmidt". Edited out of the round: "Round 4 changed: no longer paired in this round". Unchanged pairing: nothing |
| Arbiter deletes the round | Nothing | Replaced by: "Round 4 pairings were withdrawn". Deleting a whole round-robin schedule withdraws only its current round (the one followers were told about) |
| Round robin (individual, team, WAM groups, playoff round robin) | Nothing | The schedule is written in one go, but only its first round is announced at once; each later round is announced when the round before it is completed |
| Knockout | Nothing | Wording names the bracket round: "Semi-final: board 1, White, vs …". An eliminated player simply gets no more messages |
| Player withdraws | Nothing | No more messages (not in the pairing); the follow can stay |
| Tournament ends | Nothing | Follow expires after 14 days |

### Journey B — parent or coach
Follows several players in one go (up to 20 targets per tournament per phone) and gets one notification per player per round, each naming the player: "Anna Müller — Round 4: board 12, White, vs …". Can also choose "whole tournament": one "Round 4 pairings are out" per round, sent only if no named player on that phone was paired in it.

### Journey C — team tournament
- **Following a team:** "Round 3: SK Altbach vs SC Göppingen, match 2" as soon as the team match is paired.
- **Following a player:** the same, plus "board 4, Black" once the lineup is entered. If the lineup comes later, a "changed" notification carries the board.

### Journey D — iPhone
iOS delivers notifications only to a site on the home screen. The dialog detects this and shows three steps instead of the name picker: Share → "Add to Home Screen" → open the new icon and tap "Notify me" there. Android and desktop browsers need no such step.

### Journey E — when it cannot work
| Situation | What the person sees |
|---|---|
| Browser without push (old browser, in-app browser of a messenger) | "This browser cannot show notifications. Open the page in Chrome, Firefox or Safari." |
| Notifications blocked earlier | How to re-allow them in the browser settings |
| Tournament is a draft or a test copy | No "Notify me" button; nothing is ever sent |
| Site operator has not configured push keys | No "Notify me" button |

### Journey F — the arbiter
| When | What the arbiter does | What happens |
|---|---|---|
| Once per installation (operator) | Sets three VAPID environment variables | The "Notify me" button appears on all published tournaments |
| Before round 1 | Nothing required. Recommended: announce it and hang up the tournament QR code | Players subscribe themselves |
| Pairing a round | Pairs as usual; **no extra click, no publish step** | Notifications go out within seconds of the round being saved |
| Wants to check pairings before players see them | Uses the existing pairing preview (`?preview=1`) | Nothing is sent until the round is actually created |
| Fixes a pairing, regenerates, deletes the round | Works as usual | Followers get the "changed" / "withdrawn" replacement automatically |
| Rehearsing with a test copy or a draft tournament | Works as usual | Nothing is sent |
| Restores a backup | — | Players are rewritten, so follows are lost; players must follow again (noted in the QA doc and help page) |

The arbiter sees no list of followers and cannot message them; subscriptions are anonymous by design.

## Approach

### 1. Data model (one migration, `add_push_subscriptions`)

```prisma
model PushSubscription {
  id            String   @id @default(cuid())
  endpoint      String   @unique
  p256dh        String
  auth          String
  locale        String   @default("de")
  createdAt     DateTime @default(now())
  lastSuccessAt DateTime?
  follows       PushFollow[]
}
model PushFollow {
  id             String  @id @default(cuid())
  subscriptionId String  // → PushSubscription, onDelete: Cascade
  tournamentId   String  // → Tournament, onDelete: Cascade
  playerId       String? // → Player, onDelete: Cascade
  teamId         String? // → Team, onDelete: Cascade
  createdAt      DateTime @default(now())
  @@unique([subscriptionId, tournamentId, playerId, teamId])
  @@index([tournamentId])
}
```
Both ids null = "whole tournament". The push endpoint URL is the device's credential: whoever holds it may read and change its follows. No user link, no email.

**Migration impact** (per `prisma/CLAUDE.md`): two new tables, no existing row changes; adding the foreign keys takes a brief lock on `Tournament`, `Player`, `Team` (milliseconds, no rewrite); rollback = drop both tables.

- `src/lib/backup-fields.ts`: add `PushFollow: { notCarried: "device subscriptions of the target tournament" }` (the pin test `backup-fields.test.ts` requires it).
- Restore wipes players, so follows cascade away; state this in the restore help text is not needed, but note it in `docs/qa/web-push.md`.

### 2. Server library `src/lib/push/` (pure where possible, per `src/lib/CLAUDE.md`)

- `config.ts` — reads `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`; `pushEnabled()`. Add a non-fatal warning in `src/lib/env-validation.ts` (pattern of `internalApiBaseUrlWarning`). Feature is hidden when keys are absent.
- `compose.ts` — **pure**: `composeRoundMessages(roundView, follows) → { subscriptionId, title, body, url, tag }[]`. Covers all seven types via `src/lib/tournament-types.ts` predicates (never inline type compares):
  - individual (`SWISS`, `ROUND_ROBIN`, `WAM`, `KNOCKOUT`): board, colour, opponent; bye wording when `blackPlayerId` is null; KO adds the bracket round name.
  - team (`SWISS_TEAM`, `RR_TEAM`, `KNOCKOUT_TEAM`): team follow → "Round 4: Team A vs Team B, match 3"; player follow → the same plus the player's board and colour from `BoardPairing` when the lineup is set, else the team match only.
  - tournament follow → "Round 4 pairings are out", sent only if that device got no player/team message for the round.
  - `kind`: `paired` | `changed` | `withdrawn`. `tag = t:<tournamentId>:r:<n>:<targetId>` so a repeat replaces the earlier notification on the device (this is the dedupe; no sent-marker table).
- `load-round-view.ts` — one Prisma read of the round with pairings / team pairings / boards, shaped for `compose.ts`.
- `send.ts` — `web-push` npm package (new dependency); encrypted payload `{ title, body, tag, url }`, concurrency 20, TTL 2 h, urgency high; deletes the subscription on HTTP 404/410; sets `lastSuccessAt`. Text via `getEmailTranslations(locale, "push")` (`src/lib/email/locale.ts`) using the subscription's stored locale.
- `confirm.ts` — the confirmation push after every non-empty save (`PUSH_CONFIRM_KEYS`).
- `endpoint.ts` — **endpoint host allowlist** (the server POSTs to a caller-supplied URL, so SSRF): `https:`, default port, no credentials, host `fcm.googleapis.com`, `updates.push.services.mozilla.com`, `*.push.apple.com`, `*.notify.windows.com`, plus exact hosts from `PUSH_EXTRA_ENDPOINT_HOSTS` (self-hosted push service, tests); p256dh / auth checked as 65 / 16 base64url bytes.
- `follow-store.ts` — `replaceFollows` (one transaction: upsert subscription, delete + create the tournament's set; a device left without follows loses its row) and `readFollows`.
- `change.ts` — edits and deletions (§3). `next-round.ts` — the next round of a schedule written in one go (§3).
- `notify-round.ts` — `notifyRoundPush(roundId, kind)`: returns early unless `pushEnabled()`, tournament `visibility === PUBLISHED` and not `isTestCopy`; loads follows for the tournament; compose; send.
- `follows.ts` — pure validation of a follow set (max 20 targets per device per tournament, no duplicates; ids must belong to the tournament, withdrawn ones included) returning `{ code, params }` keys.

### 3. Triggers (fire-and-forget, after commit, like the email)

- `src/lib/pairing/round-generation/notify.ts`: `fireRoundPublished` also calls `notifyRoundPush(roundId, "paired").catch(console.error)`. This covers every existing caller.
- Add the missing call in `src/lib/pairing/round-generation/knockout-team.ts`.
- `kind: "changed"` is a **diff**, sent only to affected targets (`change.ts`): the route snapshots what the round would send before its write (`snapshotRoundPush`), and after the commit `fireRoundChanged` sends `changed.*` to targets whose message differs, `changed.removed` (same tag) to targets no longer in the round, plain `paired.*` to targets new in it, nothing to unchanged ones; a whole-tournament follow gets `changed.tournament` only if a pairing changed and that device got no target message. Callers: full regenerate, keep-paired regenerate (its email stays), the pairing editor saves (`pairings`, `pairings/swap-colors`, `team-pairings`) and the round route `rounds/[roundNumber]`.
- **Schedules written in one go** (round robin, team round robin, WAM group phase, playoff round robin): `fireRoundPublishedForList(…, { schedule: true })` mails every round but pushes only the first; each result writer that completes a round calls `fireNextRoundPaired` after its commit, which pushes the next round if it is a schedule round, PAIRED and without results.
- `kind: "withdrawn"`: round DELETE, snapshotted before the delete (`snapshotRoundWithdrawal`), sent after (`fireRoundWithdrawn`). A package deletion (`allRounds`) withdraws only the current round (lowest not COMPLETED).
- The email path itself is left as is (its team/regenerate gaps are a separate fix).

### 4. Public API (anonymous, per `src/app/api/CLAUDE.md` and the `add-api-route` skill)

`src/app/api/public/tournaments/[slugOrId]/push/follows/route.ts`, both via `route()` with no guard and `resolvePublicTournamentForApi` (which already refuses DRAFT and test copies):
- `PUT` `{ subscription: { endpoint, keys: { p256dh, auth } }, locale, targets: [{ playerId } | { teamId } | { tournament: true }] }` — upserts the subscription, replaces this device's follow set for this tournament; empty `targets` unfollows. On the first follow it sends a confirmation push ("You will be notified about …"), which also proves delivery works.
- `POST …/push/follows/query` `{ endpoint }` — returns the device's current targets (so the dialog shows its state). A POST, so the endpoint (the device's credential) stays out of URLs and logs.
- Zod schemas in `src/lib/validations/push.ts`; endpoint through the `endpoint.ts` allowlist.
- Both answer 404 when push is not configured. Rate limit with `consumeRateLimit` (`src/lib/rate-limit.ts`), sized for a tournament hall where hundreds of phones share one Wi-Fi IP: PUT 600 per IP, 2000 per tournament, and (after validation) 20 per device (SHA-256 of the endpoint) per 15 min; query 2400 per IP per 15 min; 429 with `Retry-After`.
- Register both routes under `EXCLUDED_ROUTES` in `src/lib/mcp/api-catalog.ts` (completeness test).

### 5. Service worker

- `src/app/sw.ts`: add `push` (show notification from the JSON payload: title, body, tag, `data.url`, icon, badge) and `notificationclick` (focus an open tab on that URL or open it). Extend `src/app/__tests__/sw-matcher.test.ts` only if matchers change (they do not).
- Register the worker: `src/components/pwa/sw-register.tsx` mounted in `src/app/layout.tsx` using `SerwistProvider` from `@serwist/turbopack/react` with `swUrl="/serwist/sw.js"`, `reloadOnOnline={false}`, `cacheOnNavigation={false}`, `updateViaCache: "none"`. This activates caching for the first time in production, so:
  - **NetworkOnly** ahead of `defaultCache` (`src/lib/sw/network-only.ts`): `/api/**`, every page behind the login (`(dashboard)` routes, `/account`), and personal pages outside it (auth pages, `/public/email-preferences`, `/public/profile/claim`, a tournament's `portal` / `manage` / `register`). Public tournament pages keep their `NetworkFirst` rule.
  - **Cross-origin bypass**: the worker does not answer cross-origin requests (its CSP would block them; logos and the Umami script load under the page's CSP).
  - **Reduced precache** (`src/lib/sw/precache.ts`): all CSS plus `public/icons/**` (notification icon and badge) and `/offline`; JS chunks left to runtime caching.
- Notification building and click targeting are pure in `src/lib/sw/push.ts`.
- e2e (`e2e/playwright.config.ts`) blocks service workers by default; the push UI spec opts in with `serviceWorkers: "allow"`.
- `src/app/manifest.ts`: `start_url: "/"` (so a home-screen install by a player without an account does not land on the login redirect); add a monochrome badge icon under `public/icons/`.

### 6. UI (`src/components/public/push/`, conventions of `src/components/CLAUDE.md`)

- `notify-button.tsx` (client island) placed next to `PublicExportMenu` / `PublicPrintButton` in `src/app/public/tournaments/[slugOrId]/layout.tsx`, so it is on every tab. The layout passes the VAPID public key, the tournament type, and the player/team list (bounded ≤500, no pagination needed).
- `notify-dialog.tsx`: search field over players, team list for team types, "whole tournament" switch, current follows as removable chips, Save. Opening with `?follow=<playerId>` preselects; add a bell link on `players/[playerId]/page.tsx` and in the pairings/standings rows' player links only if cheap.
- `push-logic.ts` (pure): state machine → `unsupported` | `ios-needs-install` | `denied` | `ready` | `subscribed`; each state has its own explanatory copy (iOS: "Add to Home Screen, then open from there"; denied: how to re-allow).
- `push-api.ts`: `apiFetch` wrappers with injected `fetchImpl` + unit tests pinning URL/method/body.
- `use-push-follow.ts`: permission request (only on the user's tap), `pushManager.subscribe`, save.
- Toasts via `sonner`; add the new files to `COMPONENT_SOURCES` in `src/test/read-component-sources.ts`.

### 7. Housekeeping

- `src/lib/jobs/push-prune.ts` + cron in `src/instrumentation.ts` (daily 04:15 Europe/Berlin, `runJob` kind `PUSH_PRUNE`, admin alert on failure, single replica; runs whether or not push is configured): deletes follows of tournaments finished more than 14 days ago (status COMPLETED and `dateTo`, else `updatedAt`, before the cutoff — the backup purge's notion), follows of DRAFT tournaments and test copies, subscriptions left without follows, and expired rate-limit counters of the follow routes (their keys hold the IP).
- i18n: new `push` namespace (server messages) and `publicPush` (UI) in `de` + `en`, propagated to all 31 `messages/*.json`.
- Datenschutz: new section s16 in `legal.datenschutz` and in `SECTIONS` of `src/app/datenschutz/page.tsx`; `legal-pages.test.ts`. Content: stored endpoint, keys, locale and follows; rate-limit counters with the IP; recipients (push services of Google, Mozilla, Apple, Microsoft; payload encrypted to the device); retention (unfollow, push service reports the endpoint gone, 14 days after the tournament, unpublished at once); consent as basis. s6 and s8 corrected (push service as recipient; what the now-registered worker caches).
- Help: two player items under `oeffentliche-turnierseite` / `public-tournament-view` and one arbiter item under `veroeffentlichung` / `publishing` in `src/app/help/content*.ts` (parity test).
- `docs/qa/web-push.md` (format of `kiosk-mode.md`), `docs/plans/web-push-notifications.md` (this plan, finalized), deployment note: generate keys with `npx web-push generate-vapid-keys`, set the three env vars.
- CODEMAP.md: `src/lib/push/`, `src/lib/sw/`, `src/components/pwa/`, `src/components/public/push/`. `.env.example`: the three `VAPID_*` vars and `PUSH_EXTRA_ENDPOINT_HOSTS` (prod reads `.env` through the app service's `env_file`).

### Not in this plan
- Result-entered and round-start-time pushes (the data exists in `RoundSchedule`; add as new `kind`s later).
- An in-page "round is out" banner for browsers without push.
- Fixing the email path's team / regenerate gaps.

## Workflow

Work in a git worktree (CLAUDE.md), branch `feat/web-push`. `npm install web-push` changes `package-lock.json` through npm, not by hand.

**Step 0 — save the plan.** Copy this plan to `docs/plans/web-push-notifications.md` in the worktree and commit it first.

**Model split (as instructed by the user):**

| Phase | Model | How |
|---|---|---|
| Plan | Fable | This document; Fable (the main session) also writes each work-package brief |
| Write code | Opus | `Agent` with `model: "opus"`, working in the worktree, one agent per work package below |
| Review | Fable | Main session reviews each package's diff against this plan and the nearest `CLAUDE.md` files; findings recorded as a list with file, line and failure scenario |
| Fix findings | Opus, TDD | Per finding: **red** — an Opus agent writes a failing test that reproduces the finding and shows the failing run; **green** — the Opus agent makes the smallest change that passes it and shows the passing run. Fable confirms red was red for the right reason before green starts, and re-reviews after green |

**Work packages** (in order; each ends with `npm run lint` + scoped `npx vitest run`):
1. Schema + migration + `backup-fields` entry + `src/lib/push/` (`config`, `follows`, `compose`, `load-round-view`, `send`, `notify-round`) with unit tests.
2. Public API routes + Zod schemas + rate limits + MCP catalogue exclusion + API e2e.
3. Triggers in generators, regenerate, pairing edits, round delete.
4. Service worker handlers, worker registration, manifest change.
5. UI island, dialog, logic, api wrappers, hook; i18n in `de` + `en`.
6. i18n propagation to all 31 locales, Datenschutz s16, help content, QA doc, CODEMAP, prune cron.

Packages 2 and 3 depend on 1; 4 and 5 can run in parallel after 2; 6 is last. Agents working in parallel get separate file sets so they do not edit the same files.

## Verification

1. Unit (Vitest): `compose.ts` for all seven types incl. bye, KO, team with and without lineup, tournament-only follow suppression, tag stability; `follows.ts` limits; `push-logic.ts` states; `push-api.ts`; `send.ts` with an injected sender (410 deletes the subscription); `notify-round.ts` gates (DRAFT, test copy, keys absent).
2. Pin tests: `backup-fields.test.ts`, MCP catalogue completeness, i18n parity (`translations.test.ts`), help parity, `legal-pages.test.ts`, `cron-scheduling.test.ts`.
3. API e2e (`npm run test:e2e:api`): PUT/POST follows on a published tournament; 404 on DRAFT and test copy; 400 on foreign player id; 429 after the limit.
4. UI e2e (Playwright Chromium, `permissions: ["notifications"]`): open dialog, follow a player, generate a round as arbiter, assert the service worker received a push (stub the push service by pointing a test subscription at a local endpoint, or assert the server-side send call through an injected sender in test mode); axe clean at 375/768/1280, DE + EN.
5. Manual on real devices with dev VAPID keys: Android Chrome, desktop Firefox, iPhone Safari after Add to Home Screen — follow two players, pair a round, check text, tap opens `…/pairings?round=N`; regenerate → notification is replaced with "changed"; delete round → "withdrawn"; unfollow → nothing arrives.
6. `npm run lint`, `npm test`, `npm run build`; confirm dashboard pages are not served stale after the worker is registered.
