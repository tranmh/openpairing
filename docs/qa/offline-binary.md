# QA checklist — OpenPairing Offline (docs/plans/offline-single-binary.md)

Grows phase by phase. Before the first real event the whole list is run by hand on the Windows binary (plan, "Quality gate" 8).

## Phase 1 — Offline badge and switched-off features

Change under test:

- `OfflineBadge` (`src/components/offline/offline-badge.tsx`) in the dashboard header (`navbar.tsx`, `variant === "dashboard"`), decided on the server: present only with `OPENPAIRING_PROFILE=offline`, absent from every hosted page and from the public header.
- Switched-off features answer the explained 409 `OFFLINE_UNAVAILABLE` (`offlineProfile.featureUnavailable`); the admin job triggers show it as their error toast (explained, not hidden).

Automated coverage: `src/components/offline/__tests__/offline-badge.test.tsx` (render with and without the profile), `src/i18n/__tests__/translations.test.ts` (key parity, 31 locales), `src/lib/offline/__tests__/unavailable-route.test.ts`, the offline production smoke of Phase 1 (badge in the first HTML of `/tournaments`, refusal translated to DE).

### Matrix (offline profile; the badge needs a signed-in dashboard page)

- [x] ADMIN (local owner), `/tournaments`, DE, 1280 px: badge in the server HTML, hint as `title` and screen-reader text (production smoke, curl)
- [ ] ADMIN, `/tournaments`, EN / `ar` (RTL) / `zh`, 375 / 768 / 1280 px: screenshots
- [ ] ARBITER (LAN account), `/tournaments`, DE + EN, 375 / 768 / 1280 px
- [ ] PLAYER (LAN account), dashboard, DE + EN, 375 / 768 / 1280 px
- [ ] anonymous, public pages: no badge (public header)
- [ ] axe: zero WCAG 2 A/AA violations on `/tournaments` with the badge
- [ ] contrast: white text / white 70 % border on `.bg-top` (`--bg-dark`) ≥ 4.5:1 — measure
- [x] header row: the badge takes no width (zero-width anchor); `no-horizontal-overflow.spec.ts` "site header stays on one line" for ARBITER and ADMIN in the offline profile fails only the `/help` cells (el, hy, tr) that fail in the default profile too; PLAYER / SUPER_ADMIN cells not re-run after the fix
- [ ] admin job triggers (DB backup, DWZ sync, FIDE sync): the toast shows the explained refusal in DE + EN

## Phase 2 — The binary (launcher)

Where things are: `<home>` = `%LOCALAPPDATA%\OpenPairing` (Windows) / `${XDG_DATA_HOME:-~/.local/share}/openpairing` (Linux), `OPENPAIRING_HOME` overrides. The data directory (`<home>/data`, or `--data-dir`) holds the database, images, backups, **the logs (`<data dir>/logs/launcher.log`, `server.log`, rotated at 5 MB, 5 kept)**, the temporary files (`<data dir>/tmp`) and the lock — one set per data directory.

Automated coverage: `./e2e/run.sh --driver binary` and `--target win-x64` (see the plan, "Phase 2 result"; the Windows test VM: `scripts/offline/winvm/README.md`, on a new PC `./scripts/bootstrap-deploy.sh` sets it up — `--check` lists what is missing); unit tests in `offline/__tests__/`, `src/lib/offline/__tests__/`, `scripts/offline/__tests__/`.

By hand on the Windows binary (double click, real user profile):

- [ ] first start: the window says the first start takes longer and shows the unpack percentage on one line; then the browser opens, signed in
- [ ] the window is German on a German Windows (regional format Deutsch), English otherwise; `--lang en` / `--lang de` override
- [ ] close the browser tab, double-click the file again: the browser opens signed in (a new one-time link), the second window closes by itself
- [ ] in the first window press Enter: a new browser tab opens signed in
- [ ] two data directories (`--data-dir`) at once: both run, each with its own logs
- [ ] close the window (X): the next start opens without recovery messages in `server.log`
- [ ] SmartScreen on the downloaded (unsigned) file: "More info → Run anyway" as described on the download page
- [ ] `--help` names the licence folder; `licenses/THIRD-PARTY.txt` credits "JaVaFo — rrweb.org/javafo"

## Phase 2c — Demo data (load / remove)

Change under test:

- `DemoDataPanel` (`src/components/offline/demo-data-panel.tsx` + `demo-data-panel-client.tsx`) on `/tournaments`, rendered only in the offline profile and only for the owner (admin tier): on an empty list the card "See it in action — load demo tournaments" (what, removable, duration), progress while a job runs, then the discreet line "Demo data loaded — remove"; a failed or cut-off run shows a line with role `alert` and "Remove demo data". A changed demo tournament → a confirmation dialog naming it.
- Route `GET` / `POST` / `DELETE /api/offline/demo-data` (404 outside the profile).

Automated coverage: `src/components/offline/__tests__/demo-data-*.test.ts(x)` (views, requests, server wrapper null outside the profile), `src/lib/offline/__tests__/demo-data-route.test.ts`, `src/lib/offline/demo-data/__tests__/*` (PGlite: seed, routes, removal, kill mid-seed, lock order), `e2e/tests/ui/offline-demo-data/demo-data.spec.ts` (`--driver ui --profile offline`: card + axe, load, one tournament per type opens, remove + axe on the loaded line), the binary smoke on both targets.

### Matrix (offline profile)

- [x] ADMIN (local owner), `/tournaments`, EN, 1280 px: card, progress, loaded line, remove (e2e, axe zero violations on card and loaded line)
- [ ] ADMIN, `/tournaments`, DE / `ar` (RTL: list bullets and button icon mirror — `ps-5`, `me-2`) / `zh`, 375 / 768 / 1280 px: screenshots of card, progress, loaded line
- [ ] ADMIN with own tournaments and no demo data: no card, no line
- [ ] ARBITER / PLAYER (LAN accounts), `/tournaments`: nothing of the panel
- [ ] hosted profile, `/tournaments`, every role: the page as before (no panel; the server wrapper returns null synchronously — unit test)
- [ ] the changed-tournament dialog: names each changed tournament, Cancel keeps everything, "Remove anyway" removes them; keyboard (Tab / Escape), focus returns
- [ ] reduced motion: no spinner animation, no progress transition
- [ ] close the program during the load, start again: the line says it was cut off; "Remove demo data" cleans up; the card is back

## Phase 2b — `/download` (the offline binaries on the hosted site)

Change under test:

- Public page `/download` (`src/app/download/page.tsx` → `src/components/offline/download-page.tsx`, view decision `src/lib/offline/downloads/view.ts`): hosted with a manifest → the two downloads (Windows first) with version, release date, size, copyable SHA-256, the SHA256SUMS link, start instructions (the SmartScreen line only while the Windows file is unsigned), where the data lives, requirements, licences (AGPL source, bbpPairings, "JaVaFo — rrweb.org/javafo"), help link; hosted without a manifest → "Not available yet" (`role="status"`); offline profile → the running version, nothing to download.
- Footer link "Offline version" on every page (`footerLinks`), a card on `/help`, `/download` in the sitemap.
- The files themselves are Caddy's (`/downloads/*`), not the app's.

Automated coverage: `src/lib/offline/downloads/__tests__/*` (schema, parse, sizes, dates, signed flag, reader incl. missing / malformed / oversized / cache, view), `src/components/offline/__tests__/download-page.test.tsx` (EN / DE / AR render from the real bundles), `src/app/download/__tests__/page.test.ts`, `offline/__tests__/server-env-version.test.ts`, `e2e/tests/ui/offline-download/download.spec.ts` (default profile with `OFFLINE_DOWNLOADS_DIR` + offline profile), `e2e/tests/binary/download-page.spec.ts` (the real binary shows its version), `scripts/__tests__/caddy-downloads.test.sh` (headers, ranges, 404, no listing, release switch under a running Caddy), `scripts/__tests__/deploy-offline-downloads.test.sh` (deploy steps 0c / 7a against a stand-in server, dry run).

Screenshots of the e2e run: `test-results/qa-offline-download/{de,en,ar,zh}-{375,768,1280}.png`, `offline-profile.png`.

### Matrix

- [x] anonymous, `/download` without a manifest, EN, 1280 px: "Not available yet", no links, axe zero violations (e2e)
- [x] anonymous, `/download` with the manifest, DE / EN / `ar` (RTL, `dir="rtl"`) / `zh`, 375 / 768 / 1280 px: both cards, no horizontal page overflow, axe zero violations (e2e; screenshots)
- [x] footer link on a public page, help card → `/download` (e2e)
- [x] offline profile, `/download`, EN: running version, no download link, axe zero violations (e2e); the real binary names its version (binary spec, both targets)
- [ ] signed-in roles (PLAYER, ARBITER, ADMIN, SUPER_ADMIN), `/download` and the footer link from a dashboard page: same page, dashboard footer shows the link (the page does not read the session)
- [ ] `ar` 375 px by eye: the commands and paths inside sentences stay left-to-right (Unicode isolates), the checksum blocks and version `dir="ltr"`
- [ ] the copy buttons: copied toast, keyboard (Tab, Enter), focus visible
- [ ] a real download through Cloudflare after the first deploy: `.exe` and Linux file save as attachments with their names, a resumed download (`curl -C -`) completes, `sha256sum -c SHA256SUMS` passes, `manifest.json` not cached
- [ ] Windows: the downloaded `.exe` (with its download mark) shows SmartScreen → "More info" → "Run anyway" exactly as the page says

## Phase 3a — Checkout lock, banner, Release, the sync switch (hosted server)

Change under test:

- Admin → System: "Offline sync" switch (`offline-sync-toggle`, `offline-sync-use-default`), SUPER_ADMIN only, default off; off = every `…/offline/*` route answers 404.
- A checked-out tournament: banner on every dashboard page of it (`checkout-banner`, role `note`: who, device, since, last push or "no push yet"); "Release" (`checkout-release`) for the owner / an admin / the holder, a confirm dialog explaining that the laptop's later work cannot be pushed any more, a required reason (`checkout-release-reason`, `checkout-release-confirm`).
- Every arbiter write answers the explained 409 `TOURNAMENT_CHECKED_OUT` (not overridable; workaround "Open the tournament (check in or release)") through the existing `BlockedActionDialog`.
- Public portal: result submission / confirmation / dispute, kiosk result, self check-in, bye requests, withdraw, accept rules answer 409 with "This tournament is run on site …"; registration, sign-in link, push follows keep working.

Automated coverage: `src/lib/offline/__tests__/{checkout-guard,push-plan,sync-columns,sync-payload,sync-migration,global-omit,checkout-routes,sync-state-size}.test.ts`, `src/components/offline/__tests__/{checkout-api,checkout-banner}.test.ts(x)`, `dom/checkout-release.dom.test.tsx`, ui `e2e/tests/ui/offline-sync/checkout-banner.spec.ts`, integration `checkout-coverage.integration.test.ts`, `global-omit.integration.test.ts`, integration (`RUN_INTEGRATION=1`, throwaway PostgreSQL) `push.integration.test.ts`, `sync-roundtrip.integration.test.ts`, `checkout-routes.integration.test.ts` (every mutating tournament route on a checked-out tournament), e2e api `e2e/tests/api/offline-sync/checkout-push.spec.ts`; i18n parity (31 locales).

### Matrix

- [x] API: checkout → edits of every family refused (settings, add player, generate, results, pairing edit, round delete, convert, restore, delete, move into, withdraw) → registration works → portal result refused → push → public pairings show the pushed round → check-in → edits work (e2e)
- [x] API: stale revision, break-glass then the old laptop's push refused `CHECKOUT_RELEASED`, a foreign (read-only) arbiter cannot check out, setting off → 404 (e2e)
- [x] OWNER, a checked-out tournament, overview / players / pairings / standings / settings (`/edit`): the banner once per page with holder, device, since, "No upload yet" and Release (ui spec)
- [x] OWNER, overview, DE + EN + `ar` (RTL), 375 / 768 / 1280 px: banner readable, no horizontal page overflow, axe zero WCAG 2 A/AA violations on the banner; screenshots `test-results/qa-offline-sync/banner-<locale>-<width>.png` (ui spec)
- [ ] `zh` spot check by hand (not in the spec; the banner text wraps with `overflow-wrap: anywhere`)
- [ ] COLLABORATOR (FULL), same pages: banner without "Release" unless they hold the checkout (component test covers `canRelease: false`; by hand in the browser)
- [x] ADMIN, Admin → System: the open checkouts (tournament link, holder, device, since, last upload) with Release; release with a reason removes the row (ui spec)
- [x] Release dialog: explains the consequence, confirm disabled until a reason is typed, releases, the banner is gone, editing works again (ui spec); a refused release keeps the dialog and the reason (DOM test)
- [ ] Release dialog by hand: Escape / Cancel keep the lock, focus returns to the button
- [x] ARBITER (read-only, foreign tournament): banner visible, no "Release", axe zero violations (ui spec)
- [x] a blocked action from the UI ("Next Round"): the `BlockedActionDialog` shows the block's reason (holder / device / since), the "Open the tournament" workaround, no accept button, axe zero violations; no round written (ui spec)
- [ ] the same for "enter a result" and "save settings" by hand (the api spec proves their 409)
- [x] anonymous public page of a checked-out tournament: no banner; PLAYER registration through the portal form works (ui spec)
- [x] PLAYER on the portal: "I won" shows the "run on site right now with the offline app" text (ui spec); check-in / bye request by hand
- [x] SUPER_ADMIN, Admin → System: the switch turns off — a tournament without a checkout has no sync route (404), the checked-out one keeps its status route; turns on again (ui spec)
- [ ] "use default" returns to the environment value (by hand)

## Phase 3b — "Offline & Sync" in the binary (`/sync`), the sync chip, events, rating lists

Change under test:

- Offline profile only: the page `/sync` "Offline & Sync" (nav "More" → "Offline & Sync", local owner): connection card (`sync-connection-card`; server address, personal API token, "Connected as …", check connection, disconnect, update hint), "Take offline" (`sync-take-offline`; tabs Tournaments / Events, search, pagination, row state `data-state`), "On this computer" (`sync-local-list`, rows `sync-local-row` with `data-status`, actions `data-action` = push / retryPush / checkin / upload / uploadAsNew / fetchStatus / forget, confirmations for check in / upload as new / unlink), the demo-data panel (Phase 2c, reused), rating lists (`sync-rating-lists`: remote list, progress, on this computer, remove).
- The sync chip (`local-sync-chip`, role `status`) on every dashboard page of a tournament taken offline: state, last upload, link to `/sync`.
- Hosted profile: `/sync` and `/api/offline/local/*` answer 404; no nav entry.
- The local rules (409 with an explanation): delete / restore of a linked tournament, a move across sync units, attach / detach in a linked event.

Automated coverage: `src/lib/offline/__tests__/{sync,sync-client,sync-connection,sync-transfer,local-sync-rules,local-routes}.test.ts`, `src/components/offline/__tests__/{sync-api,sync-logic}.test.ts`, `src/lib/offline/__tests__/binary-sync.integration.test.ts` (two real databases through the real client), e2e `e2e/tests/sync/sync.spec.ts` (`./e2e/run.sh --driver sync`), `e2e/tests/ui/offline-sync/sync-page.spec.ts` (both profiles), `e2e/tests/binary/sync.spec.ts` (the real binary, Linux).

### Matrix

- [x] Local owner (ADMIN), `/sync` before a connection: connection form with the default server, empty lists, rating-list card; en / de / ar (RTL `dir`), 375 / 768 / 1280 px without horizontal overflow, axe zero WCAG 2 A/AA violations on `main`; screenshots `test-results/qa-offline-sync-page/` (ui spec, offline profile)
- [x] a wrong token is refused with an explanation, nothing stored (ui spec)
- [x] nav "More" → "Offline & Sync" opens `/sync` (ui spec)
- [x] hosted: `/sync` 404, the four local routes 404, no nav link (ui spec, default profile)
- [x] connected as the token's user; axe on `main`; 375 / 768 / 1280 without overflow; screenshots `…/qa-offline-sync-binary/offline-page-connected-*.png` (sync spec, en)
- [x] take offline from the list (search, row state "On this computer"); online writes refused 409 `TOURNAMENT_CHECKED_OUT` (sync spec)
- [x] the chip on the tournament page of a tournament taken offline (sync spec, screenshot `chip-en.png`)
- [x] "Upload now", the public page online shows the rounds; a registration made online arrives, is approved offline; "Check in" (confirmed) → online editable, standings equal (sync spec)
- [x] tournament created offline → "Upload to openpairing.org" → online with the same id, checked out (sync spec)
- [x] released online → row "Released online" with the explanation, axe on the list, "Upload as a new tournament" (confirmed) (sync spec, screenshot `released-en.png`)
- [x] an event: Events tab, take offline, both tournaments locked online, upload, check in, standings equal (sync spec)
- [x] rating list: download with the job, "On this computer", axe on the card, offline player search finds the list (sync spec); a 200 000-row list through the real importer while the app answers (sync spec 6, measurement)
- [ ] `zh` spot check by hand
- [ ] the chip in de / ar and at 375 px by hand (the chip wraps: `flex-wrap`)
- [ ] keyboard only: tabs, search, the row actions, the confirmation dialogs (Escape keeps the state, focus returns) by hand
- [ ] the local rules' 409s as they appear in the existing views (delete tournament, restore, move dialog) by hand — the api level is unit-tested (`local-sync-rules.test.ts`), the guard seam by the offline api e2e run

## Phase 3c — Statistics: the hello, the download counter, the admin card; finding 79

Change under test:

- Binary (offline profile): the daily hello (`src/lib/offline/hello.ts`); the card "Count this installation and check for updates" on `/sync` (`sync-hello`, switch `sync-hello-toggle`, state `sync-hello-state`); the first-start notice beside the demo data (`hello-notice`, "Got it" `hello-notice-ok`); "Update available" (`hello-update`, role `status`, dismissed per version); `--no-hello` / `OPENPAIRING_HELLO=off`.
- Hosted: `POST /api/offline/hello`, `GET /download/file/<name>` (counted 302), the sync routes' counting, Admin → System card "Offline version" (`offline-stats-card`, switch `offline-stats-toggle`, `offline-stats-empty` / `offline-stats-totals`, tables, chart `offline-stats-chart`, CSV `offline-stats-csv`), privacy page sections 17 / 18.
- Finding 79: a failed rating-list download stays on the card (`sync-rating-failed`, role `alert`, "failed at N of M"), Resume (`sync-rating-resume`) / Start over or Try again (`sync-rating-retry`).

Automated coverage: `src/lib/offline/__tests__/{hello,stats,request-abort-guard,rating-download-faults}.test.ts`, `stats.integration.test.ts` (PostgreSQL: concurrency, once a day, cap, erasure, prune), `src/app/api/offline/hello/__tests__/route.test.ts`, `src/app/download/file/[name]/__tests__/route.test.ts`, `src/app/api/offline/stats/daily.csv/__tests__/route.test.ts`, `offline/__tests__/launcher-hello.test.ts`, DOM + axe `src/components/offline/__tests__/dom/{hello,rating-lists-failed}.dom.test.tsx`; e2e `tests/api/offline-stats/stats.spec.ts` (both profiles), `tests/ui/offline-stats/offline-stats.spec.ts` (both profiles), `tests/binary/hello.spec.ts` (sync pass, Linux and Windows).

### Matrix

- [x] hello off (page switch, `--no-hello`, env): not one connection to a counting local server (unit + binary spec)
- [x] hello on, black-holed server: start not delayed, one connection, no retry within the back-off (unit + binary spec)
- [x] hello on, hosted server: one row (version, system), a restart says nothing more the same day (binary spec)
- [x] no test run can reach the production default (guard test; `vitest.config.ts`, every e2e runner)
- [x] hello route: 400 / 413 / 429 / 204 (off), same answer for known and unknown ids, the new-installation cap (unit, api e2e)
- [x] download counter: counted 302 + no-store; resume / robot redirected, not counted; unknown name / traversal / absolute URL → 404 without `Location` (unit, api e2e)
- [x] sync call with the installation headers counted once; without them nothing (unit, api e2e)
- [x] admin card: en / de / ar (RTL), 375 / 768 / 1280 without overflow, axe, the switch stored and shown after a reload (ui spec); screenshots `test-results/qa-offline-stats/admin-card-*.png`
- [x] `/sync` hello card and the first-start notice: axe, three widths, switch off survives a reload, "Got it" for good (ui spec, offline profile); screenshots `…/qa-offline-stats/{notice,sync-hello}-*.png`
- [x] update hint: version, http(s) link only, dismissed per version (DOM test, unit)
- [x] rating-list failure box: axe, Resume / Start over / Try again (DOM test); cut points resume and verify (fault tests); `--driver sync` 10 × green, 0 uncaught exceptions
- [ ] the admin card with real data of several days and versions, by eye (the chart's bar widths, the table's sticky header)
- [ ] the hello card and notice in `zh` / `ja`, by hand
- [ ] keyboard only: the hello switch, "Got it", "Dismiss" (focus stays sensible after the element disappears), by hand

## Phase 4 — The venue network (LAN), a second arbiter, access slips, portal login by slip

Automated: `e2e/tests/ui/access-slips/access-slips.spec.ts` (both profiles), `e2e/tests/api/access-slips/access-slips.spec.ts` (both profiles), `e2e/tests/binary/lan.spec.ts` (the LAN pass of `--driver binary`, Linux and Windows), unit `src/lib/offline/__tests__/lan-*.test.ts`, `src/lib/access-slips/__tests__/`, integration `slip-lifecycle.integration.test.ts` (PostgreSQL and PGlite). Screenshots and the sample PDF under `test-results/qa-access-slips/`.

### Matrix

- [x] access-slips page (ARBITER, owner of the tournament): en / de / ar (RTL), 375 / 1280 without overflow, axe on `main` (ui spec, both profiles)
- [x] print: 12 players → 2 A4 sheets of 10 cells, dashed cut lines, the list hidden, a 2-page A4 PDF (ui spec, `slips-en.pdf`)
- [x] hosted: no "switch on other devices" notice; offline with the LAN off: the notice with a link to Offline & Sync (ui spec)
- [x] a read-only (foreign) arbiter: the access-slips page is Next's 404 (status 200 with the 404 marker: `notFound()` after the layout started streaming; no slip content), the walk-in route 403 (binary LAN sweep, 87d); the players tab without the link — by hand
- [x] portal sign-in page (anonymous, phone width 375): a wrong code explained (`role="alert"`), axe on the page; en and ar
- [x] scanned link `…/portal/access#code=…`: signed in, the code gone from the address bar and the history entry, the player's name, "Sign out"; claim / withdraw / byes / photo / highlights hidden (ui spec, api spec)
- [x] LAN card on `/sync` (offline, local owner): off by default, switch → restart notice, arbiter switch with the plain-http warning, back to off; en / de / ar, 375 / 1280, axe
- [x] all seven types: slips issued (team types: one per team member) and a sign-in shows exactly that player (api spec, both profiles)
- [x] result submit by slip: SWISS, ROUND_ROBIN, KNOCKOUT (api spec); check-in; another player's check-in refused; arbiter routes 401
- [x] re-issue ends the earlier slip and its sessions at once; revoke; "revoke all"; audit entry without a code (api + integration)
- [x] brute force: the 11th attempt in a minute from one address 429 with `Retry-After` (api spec, both profiles; integration: the lockout and the per-tournament cap)
- [x] binary `--lan`: the console lists the address (and on Windows the firewall steps); the LAN address answers; owner routes / owner session / API token / foreign Host / cross-origin POST refused from another device; a phone context: kiosk, slip sign-in, result submit; no service worker in the insecure context (binary LAN pass)
- [x] walk-in link `…/portal/access?t=<token>` (findings 80 / 85): opened in a browser → the clean portal URL with the player's name, no token in the address bar, `Referrer-Policy: no-referrer`, second use explained (`walk-in-invalid`), rate-limited like the slip login (ui + api spec `access-slips/walk-in-link.spec.ts`, both profiles)
- [x] the stored LAN port busy at the next start (finding 87c): console warning, card `sync-lan-port-moved`, slips page `slip-address-changed` + per row `slip-printed-elsewhere`, "print again" re-issues (new codes; a stored code is only a hash) (binary LAN sweep, Linux; Windows through `--port`); screenshot `test-results/qa-access-slips/slips-address-changed-*.png`
- [x] from another device: an ARBITER signs in (switch on) and reaches its tournament; the local owner (ADMIN) refused by password and its loopback cookie dropped; dashboard pages → sign-in, `/sync` / `/admin/**` / `/account/tokens` 403; online play (SSE, move, chat, settle) over the LAN address; every loopback-only / admin-only route refused (GET + every mutating method) (binary LAN sweep, finding 87 / 88)
- [x] Windows: the exe's file properties say OpenPairing (ProductName / FileDescription / CompanyName), the firewall dialog and the block rules Windows adds carry "OpenPairing" (binary LAN pass, Windows; finding 84)
- [ ] the firewall texts of the 29 translated locales read by a native speaker (Windows' own labels used where known; else the English label in quotes)
- [ ] **by hand: a phone on the same Wi-Fi** (see below)
- [ ] the slips printed on paper by a real printer (A4, "fit to page" off), cut along the lines, the QR scanned from paper in poor light
- [ ] the LAN card and the slip sheet in `zh` / `ja`, by eye
- [ ] keyboard only: the access-slips page (select players, issue, revoke), the LAN card switches

### Manual checklist: a phone on the same Wi-Fi

1. Laptop and phone on the same Wi-Fi (not a guest network with "client isolation": then devices cannot see each other at all — try a phone hotspot of the arbiter's own as the venue network).
2. Start the binary, open Offline & Sync, switch on "Allow other devices on this network", close the console window and start again (or start with `--lan`). Windows: it asks "Do you want to allow public and private networks to access this app?" for OpenPairing — answer **Allow** (may ask for an administrator's password). If "Cancel" was clicked (or the question never came), Windows has added block rules: run the two `netsh` lines the console prints (delete every rule of this program, add the allow rule) in a console opened with "Run as administrator".
3. The console and the card show the address (`http://192.168.x.y:3000`) and a QR code. Scan it with the phone: the start page opens.
4. On the laptop: a tournament with a public link, players tab → "Access slips" → "Slips for everyone" → Print (A4). Scan one slip with the phone: the portal opens with that player's name; the address bar shows no code.
5. Pair a round; on the phone enter the result (if self-service entry is on) — it appears on the laptop.
6. On the phone open `http://<address>:3000/tournaments` and `/sync`: a sign-in page / "only on the computer that runs OpenPairing".
7. Re-issue that player's slip on the laptop: the phone's next tap ends in the sign-in form.
8. The kiosk URL on a second device (TV / tablet) shows pairings and standings.
9. Optional: switch on "arbiter sign-in from other devices", sign in on a tablet with a second ARBITER account the owner made under Admin → Users and added as collaborator; switch it off again: the tablet is signed out at its next request.

## Phase 5 — Hardening: backups, restore, export everything, full disk, update, the user guide

Automated: unit `src/lib/offline/__tests__/backups*.test.ts` (real PGlite; a real SIGKILL at each restore step and mid-backup), `disk-guard.test.ts`, `export-everything.test.ts`, `src/components/offline/__tests__/dom/backups.dom.test.tsx`, `src/app/help/offline/__tests__/offline-guide.test.tsx` (the exit-code table = the launcher's), `offline/__tests__/launcher-race-90.test.ts`; binary e2e `e2e/tests/binary/hardening.spec.ts` (backups, restore through the page, kill -9 during generation / results / demo data, read-only data directory, full disk on a 400 MB tmpfs), `update.spec.ts` (Phase 2 and Phase 3a data → this build; the old build refuses newer data), `export-everything.spec.ts` (sync pass: binary → hosted import); the shadow run `e2e/tests/sync/shadow.spec.ts` (`--driver sync`).

### Matrix

- [x] Offline & Sync → Backups: list (newest first, kind, size), "Restore …" asks first and names what is lost, the pending notice with "Cancel", disk use, "Download everything as a zip" (DOM test; binary e2e)
- [x] restore carried out at the next start: the console says "restored", the later data gone, a `pre-restore` backup listed (binary e2e, both targets)
- [x] a write while the disk is almost full: 507 with the text "almost full … free space"; pages, standings and exports still served; saving works again after freeing space, no restart (binary e2e, Linux tmpfs)
- [x] `/help/offline`: DE and EN, every launcher exit code with cause and action, "JaVaFo — rrweb.org/javafo"; other locales: the English guide with a note
- [ ] the Backups card in `ar` (RTL) and at 375 px, by eye
- [ ] the help page `/help/offline` at 375 px and in `ar`, by eye

### Before the first real event (by hand, on the real machines)

1. **Club evening on Windows with the cable out:** download the .exe on openpairing.org with a browser (so it carries the download mark), start it by double click: SmartScreen "Windows protected your PC" → "More info" → "Run anyway" (until the file is signed). Unpack progress shows; the browser opens signed in.
2. Pull the network cable / switch off Wi-Fi. Load the demo data, look around, remove it. Create the evening's tournament (or take it offline the day before), pair every round with the real players, enter results, print pairings and standings on the club's printer.
3. **Phone on Wi-Fi** (the "phone on the same Wi-Fi" list above): switch on "Allow other devices", restart, answer the **firewall dialog "Allow"** with private and public ticked; the phone scans the console's QR code; **printed slips**: print, cut, one player signs in from a slip and enters a result.
4. Close the window mid-evening and start again: the data is there, a backup is listed for the start after the change.
5. Next day, online: Offline & Sync → Upload, then Check in; the tournament on openpairing.org shows every round; the public page equals the laptop's.
6. "Download everything as a zip"; import one tournament file on openpairing.org ("Import backup") into a test account: same standings.
7. Restore an older backup once (then restore the `pre-restore` one back): both starts say what they did.
8. Note the start time after the first unpack and after a reboot, the RAM shown in the Task Manager after the evening, and anything the console printed in red.
