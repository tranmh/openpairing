# QA matrix — Kiosk mode

Per `CLAUDE.md` UI/UX QA harness. Tick every cell before merging changes that touch the kiosk surface.

## Setup

1. Start postgres: `docker compose up -d`
2. Migrate: `npx prisma migrate deploy`
3. Seed: `npm run seed` (creates a SWISS tournament with players + a paired round)
4. Dev server: `npm run dev`
5. Open `/public/kiosk/<slug>/setup` (slug printed by the seed script)

For every cell, build the kiosk URL via the setup form, copy it into a fresh window, and verify the visual + behaviour notes.

## Roles × viewports × locales (anonymous spectator + arbiter session sanity-check)

The kiosk page is fully public. Roles other than anonymous appear here so we can confirm a leaked session never adds chrome.

| Role         | 375px | 768px | 1280px | 1920px (TV) |
| ------------ | ----- | ----- | ------ | ----------- |
| Anonymous    | [ ]   | [ ]   | [ ]    | [ ]         |
| PLAYER       | [ ]   | [ ]   | [ ]    | [ ]         |
| ARBITER      | [ ]   | [ ]   | [ ]    | [ ]         |
| ADMIN        | [ ]   | [ ]   | [ ]    | [ ]         |
| SUPER_ADMIN  | [ ]   | [ ]   | [ ]    | [ ]         |

Repeat in DE then EN (cookie `NEXT_LOCALE=de` / `NEXT_LOCALE=en`).

## Surface checklist per device

For each cell:

- [ ] No `data-testid="public-nav"` element
- [ ] No print banner
- [ ] Background is dark; text is high-contrast (axe-core ≥ WCAG 2 AA)
- [ ] `prefers-reduced-motion` honoured (rotate animations off when set in OS)
- [ ] Tournament name + round + clock visible when `showHeader=1`
- [ ] Submit button only visible when `submit=1` AND tournament is individual

## View-specific checks (each view × each tournament type that supports it)

### Standings

- [ ] Renders empty state ("No standings yet") when no round is COMPLETED
- [ ] Tiebreak columns render in the order configured in the tournament
- [ ] WAM: one table per group, headed with completed/total count
- [ ] Grouped round-robin stage (GROUPS_TO_KO in its group phase; individual and RR_TEAM): one table per group, in group order, each under an `h3` with the group's name that names the table (`aria-labelledby`); each group ranks only its own players / teams (rank 1 per group); with `?category=` (standings.json / the snapshot) each group keeps the rows of the category, re-ranked within the group, and a group without one is left out
- [ ] Ungrouped stage of the same pipeline (the knockout, after the groups): one table as before
- [ ] League division (team table): zones with legend, deduction marks and footnotes (penalties, § 15 (6), withdrawn last, unconfirmed / held back), a legend naming the tiebreak columns, a withdrawn team's row muted; another team tournament's table unchanged

### Pairings

- [ ] Renders empty state ("No pairings yet") before the first round generation
- [ ] Round selector reflects `roundStatus` (PAIRED/IN_PROGRESS/COMPLETED)
- [ ] Bye rows display "BYE" in the result column
- [ ] Team variant: board-by-board breakdown under each team match

### Latest results

- [ ] Most recent result floats to the top within ≤ 30 s
- [ ] Individual entries: `Rx · Board y · White vs Black — score`
- [ ] Team entries: `Rx · Home vs Away — homeScore-awayScore`
- [ ] Empty state when no result is entered yet

### Crosstable

- [ ] Self-cells show `X`
- [ ] Multi-encounter cells show all encounters separated by spaces
- [ ] Hidden for WAM (per-group display is in the standings view instead)
- [ ] Grouped round-robin stage: one crosstable per group under an `h3` with the group's name; rows and columns are only that group's entrants
- [ ] Team variant uses `homeScore-awayScore` per cell

### KO bracket

- [ ] Each round column lists matches with white vs black + result
- [ ] Single elimination + double elimination both render
- [ ] BRACKET_RESET grand-final adds the GRAND_FINAL_RESET round when triggered
- [ ] KNOCKOUT_TEAM renders home team / away team names instead of player names

### Match day (league divisions only — team leagues, Phase 6 item 8)

- [ ] Offered in the setup only for a team division of a league season; a `views=matchday` URL of another tournament drops the view (only that view asked for: the default views)
- [ ] Shows the round being played: the first round not completed with a match still to play (neither decided nor postponed); a round left open only by a postponed match or awaiting the director's completion does not hold the screen; nothing open: the last completed round
- [ ] One card per match (`TEAM_MATCH_ORDER`): teams, score ("–" while held back or nothing entered), date / venue / postponed marker, the club's public remark (never the director's note)
- [ ] `leagueReleaseResults` off: a captain's result awaiting approval shows "awaiting approval", no score, no board result; on: shown and marked "unconfirmed"; an official score is marked and the played result shown beside the board's points
- [ ] Board names (title, rating, home colour) only once public: both lineups in and `leagueReleaseLineups` on, or a result public; else "lineups not public yet"; a match without boards says the lineups are not in yet
- [ ] No e-mail, birth date, identity key (FIDE id, national id, PKZ, DWZ index) or user id in `/snapshot/matchday`
- [ ] Offline binary: the view works for a division the binary holds (LAN: public)

### External URL

- [ ] Iframe loads (or fails gracefully) without breaking rotation
- [ ] `referrerpolicy="no-referrer"` on the iframe element
- [ ] Host name shown above iframe matches the URL

## Rotation + polling

- [ ] When `rotate=1`, the active view advances every `interval` seconds
- [ ] When `rotate=0`, tab strip is visible at the bottom and `aria-current="page"` follows the active tab
- [ ] On a transient fetch error, the previous snapshot stays on screen (no blank flash)
- [ ] `interval=5` plus 4 enabled views completes one full cycle in ≈ 20 s
- [ ] A snapshot variant this bundle does not know (simulate: answer `{"variant":"x"}` from the snapshot endpoint): the view shows the neutral "please reload" notice (`kiosk.reloadNeeded`, `role="status"`), the page reloads once by itself, and after a reload that did not help the notice stays (no reload loop); a known snapshot afterwards clears the marker (`sessionStorage["kiosk-reload-attempted"]`)
- [ ] **One-time deploy caveat (grouped stages, open issues A12):** kiosk tabs opened before the deploy that added `variant: "grouped"` run the old bundle, which has no guard yet — on a tournament whose stage on show is grouped their standings / crosstable view fails until the tab is reloaded. After that deploy, reload the open kiosk screens of grouped pipelines (and of grouped single-stage round robins) once; later variants are caught by the guard above

## Submit dialog (interactive station, individual tournaments only)

- [ ] Submit button hidden on team tournaments even when `submit=1`
- [ ] Tap-to-search list shows only players whose current pairing is unresolved
- [ ] Cancelling the dialog leaves the underlying rotation untouched
- [ ] Submitted result appears in `/tournaments/<id>/results` with the **Kiosk** badge
- [ ] Submission appears with `status=PENDING` until arbiter approves
- [ ] Duplicate submission for the same pairing returns 409 + a user-visible error toast
- [ ] Round-completed pairings reject submission with a user-visible error

## Tournament-type coverage matrix

| Type            | Pairings | Standings | Crosstable | KO bracket | Latest | Submit |
| --------------- | -------- | --------- | ---------- | ---------- | ------ | ------ |
| SWISS           | [ ]      | [ ]       | [ ]        | —          | [ ]    | [ ]    |
| ROUND_ROBIN     | [ ]      | [ ]       | [ ]        | —          | [ ]    | [ ]    |
| WAM             | [ ]      | [ ]       | —          | —          | [ ]    | [ ]    |
| KNOCKOUT (SE)   | [ ]      | [ ]       | —          | [ ]        | [ ]    | [ ]    |
| KNOCKOUT (DE, SINGLE_FINAL)   | [ ]      | [ ]       | —          | [ ]        | [ ]    | [ ]    |
| KNOCKOUT (DE, BRACKET_RESET) | [ ]      | [ ]       | —          | [ ]        | [ ]    | [ ]    |
| SWISS_TEAM      | [ ]      | [ ]       | —          | —          | [ ]    | n/a    |
| RR_TEAM         | [ ]      | [ ]       | [ ]        | —          | [ ]    | n/a    |
| KNOCKOUT_TEAM   | [ ]      | [ ]       | —          | [ ]        | [ ]    | n/a    |

## Automated checks (must pass)

- [ ] `npm test` — full vitest suite
- [ ] `npx playwright test --config e2e/playwright.config.ts e2e/tests/api/kiosk/` (API)
- [ ] `E2E_DRIVER=ui npx playwright test --config e2e/playwright.config.ts e2e/tests/ui/kiosk/` (UI)
- [ ] `npm run lint`
- [ ] `npm run build`

## Out of scope (documented, not blocking)

- Token-gated kiosk URL for private tournaments — deferred until visibility flag ships.
- External URL allow-list — kiosk URL trusts whoever crafted it.
- Result submission on team tournaments — board-by-board UX is a larger design effort; team kiosks remain read-only.
- SSE / push refresh — polling is the v1 freshness model.
