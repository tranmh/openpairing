# QA matrix — Web push ("Notify me")

Per `CLAUDE.md` UI/UX QA harness. Tick every cell before merging changes that touch push follows, the round triggers, the service worker or the "Notify me" dialog. Plan of record: `docs/plans/web-push-notifications.md`.

## Setup

1. Start postgres: `docker compose up -d`
2. Migrate: `npx prisma migrate deploy`
3. Seed: `npm run seed`
4. Generate VAPID keys once: `npx web-push generate-vapid-keys`; put them in `.env` as `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` (e.g. `mailto:you@example.com`). All three or none: a partial set logs a startup warning and keeps push off.
5. Dev server: `npm run dev` (the worker is registered in dev too). Real devices need HTTPS: use a tunnel or a staging host; `localhost` is a secure context on the desktop only.
6. Open a published tournament's public page `/public/tournaments/<slug>`, and in a second window the arbiter dashboard of the same tournament.

Without the VAPID keys the "Notify me" button must be absent and both follow routes answer 404.

## Roles × viewports × locales

The surface is public. Signed-in roles appear to confirm a session neither adds nor hides anything.

| Role         | 375px | 768px | 1280px |
| ------------ | ----- | ----- | ------ |
| Anonymous    | [ ]   | [ ]   | [ ]    |
| PLAYER       | [ ]   | [ ]   | [ ]    |
| ARBITER      | [ ]   | [ ]   | [ ]    |
| ADMIN        | [ ]   | [ ]   | [ ]    |
| SUPER_ADMIN  | [ ]   | [ ]   | [ ]    |

Repeat in DE then EN (cookie `NEXT_LOCALE=de` / `NEXT_LOCALE=en`). The notification language is the one stored with the subscription at save time: switch the locale, save again, and the next notification follows.

## Surface checklist per cell

### Button and dialog

- [ ] "Notify me" sits next to the export / print buttons on every public tab (standings, pairings, players, …)
- [ ] Absent on a DRAFT tournament and a test copy (the page itself is 404 there)
- [ ] Bell link on `players/<playerId>` opens the dialog with that player preselected (`?follow=<playerId>`)
- [ ] Search by name and starting number; team tournaments also list teams
- [ ] "Whole tournament" switch, its hint text visible
- [ ] Chips for the current selection, each removable; counter "n of 20"; the 21st pick is refused with the limit text
- [ ] Reopening the dialog shows the saved state (query route)
- [ ] "Stop all notifications" empties the set and toasts
- [ ] States: unsupported browser (e.g. a messenger's in-app browser), iOS outside the home screen (three steps), permission denied (re-allow instructions), service worker failed to start (reload hint)
- [ ] Keyboard only: open, search, pick, save, close; focus returns to the button
- [ ] axe-core clean (WCAG 2 AA) in every state above

### Notifications (one device following two players and the whole tournament)

- [ ] Saving sends one confirmation at once: "You will be notified about …"
- [ ] Pair a round: one notification per followed player, naming the player, with board, colour, opponent; tap opens `…/pairings?round=N`
- [ ] A bye reads "bye (no game)" / "spielfrei"
- [ ] The whole-tournament notification arrives only when none of the followed players is in the round
- [ ] Regenerate or edit the round: only affected targets get "changed", and it replaces the earlier notification (same tag); an unchanged target gets nothing
- [ ] A player edited out of the round gets "no longer paired in this round"
- [ ] Delete the round: "pairings were withdrawn"; deleting a whole round-robin schedule withdraws only its current round
- [ ] Pairing preview (`?preview=1`) sends nothing
- [ ] DRAFT tournament and test copy: pairing a round sends nothing
- [ ] Round robin / team round robin / WAM groups: creating the schedule sends round 1 only; completing round N sends round N+1
- [ ] Unfollow, then pair a round: nothing arrives

## Tournament-type coverage matrix

| Type                          | Paired | Bye | Changed | Withdrawn | Next round on completion |
| ----------------------------- | ------ | --- | ------- | --------- | ------------------------ |
| SWISS                         | [ ]    | [ ] | [ ]     | [ ]       | —                        |
| ROUND_ROBIN                   | [ ]    | [ ] | [ ]     | [ ]       | [ ]                      |
| WAM                           | [ ]    | [ ] | [ ]     | [ ]       | [ ]                      |
| KNOCKOUT (SE)                 | [ ]    | [ ] | [ ]     | [ ]       | —                        |
| KNOCKOUT (DE, SINGLE_FINAL)   | [ ]    | [ ] | [ ]     | [ ]       | —                        |
| KNOCKOUT (DE, BRACKET_RESET)  | [ ]    | [ ] | [ ]     | [ ]       | —                        |
| SWISS_TEAM (team + player follow, with and without lineup) | [ ] | [ ] | [ ] | [ ] | —        |
| RR_TEAM                       | [ ]    | [ ] | [ ]     | [ ]       | [ ]                      |
| KNOCKOUT_TEAM                 | [ ]    | [ ] | [ ]     | [ ]       | —                        |

Knockout wording names the bracket round ("Semi-final: …").

## Real devices (dev VAPID keys, HTTPS host)

- [ ] **Android Chrome**: follow two players, lock the phone, pair a round — both notifications on the lock screen; tap opens the round; regenerate → replaced with "changed"; delete → "withdrawn"
- [ ] **Desktop Firefox**: same flow with the browser in the background; block notifications in the site settings → the dialog shows the denied state
- [ ] **iPhone Safari (iOS 16.4+)**: in Safari the dialog shows the three "Add to Home Screen" steps; after adding, open the home-screen icon, follow, pair a round — notification arrives; tap opens the round in the home-screen app
- [ ] Fresh subscription answered 410: a 404 / 410 never deletes a subscription younger than `PUSH_GONE_GRACE_MS` (10 min; FCM answered 410 to ~3 of 13 pushes sent within ~200 ms of subscribing, then delivered 3–6 s later) — the confirmation is retried after 3, 6 and 12 s, round pushes count it as failed; follow right after allowing notifications → the confirmation still arrives and the row is kept
- [ ] Battery saver / muted notifications: confirmation does not appear, the save toast's hint explains why
- [ ] Service worker side effects: dashboard pages and `/api` are never served stale (NetworkOnly), public tournament pages still load offline after one visit, cross-origin images (tournament logos) and the Umami script still load

## Backup restore loses follows

Restoring a backup rewrites the tournament's players and teams, so every follow of that tournament cascades away (`PushFollow` is not carried by backups). After a restore, followers get nothing until they follow again. Check: follow a player, restore a backup, pair a round — nothing arrives; the dialog shows an empty selection.

## Housekeeping

- [ ] `PUSH_PRUNE` runs nightly at 04:15 Europe/Berlin and appears in `/admin/jobs` with its counts
- [ ] Follows of a tournament COMPLETED more than 14 days ago (by `dateTo`, else `updatedAt`) are deleted; so are follows of DRAFT tournaments and test copies; subscriptions left without a follow are deleted

## Automated checks (must pass)

- [ ] `npm test` — full vitest suite (incl. `src/lib/push`, `src/lib/sw`, `src/lib/jobs/__tests__/push-prune.test.ts`, `src/components/public/push`)
- [ ] `npx playwright test --config e2e/playwright.config.ts e2e/tests/api/push/` (API)
- [ ] `E2E_DRIVER=ui npx playwright test --config e2e/playwright.config.ts e2e/tests/ui/push/` (UI; service workers are blocked in e2e by default, the push spec opts in with `serviceWorkers: "allow"`)
- [ ] `npm run lint`
- [ ] `npm run build`

## Out of scope (documented, not blocking)

- Result-entered and round-start-time notifications.
- An in-page "round is out" banner for browsers without push.
- The email path's gaps (team tournaments, regenerate).
