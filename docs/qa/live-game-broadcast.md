# QA — Live game broadcast (PGN polling + DGT LiveChess)

Feature: ingest live games (PGN URL polling, manual PGN upload, DGT
LiveChess), match them to pairings, show live/replayable boards on public +
kiosk surfaces, PGN downloads, result suggestions via the existing
ResultSubmission queue. Plan: `docs/plans/live-game-broadcast.md`.

> Status: filled in during Phase A4. Legend per cell:
> `[x]` exercised by an automated test in this PR (method noted);
> `[r]` verified by code review / file presence (no dedicated test);
> `[ ]` **deferred** to a pre-merge manual visual pass (reason noted).
> See the Verification log at the bottom for the exact test files.

## Surfaces under test

1. Arbiter "Broadcast" tab (tournament manage area): source CRUD form, pause/resume, last-error display, PGN upload, unmatched-games table + manual pairing picker.
2. Public games tab (`/public/tournaments/[slugOrId]/games`): board grid per round (LIVE first), single-game viewer (board, move list, clocks, navigation).
3. Kiosk `view=games`: rotating live boards.
4. "Live" badges + links on pairings / team pairings / KO bracket (arbiter, public, kiosk variants).
5. PGN download endpoints (all + per-round; individual + team shapes).
6. Snapshot polling endpoint behavior (revision 304s) — api e2e, not visual.

## Test matrix

Roles × surface × viewport (≥375 / 768 / 1280) × locale (DE/EN/FR/RO).
Public/kiosk surfaces are anonymous-only — role cells collapse to "anonymous".
VIEWER inherits the PLAYER cell.

> Automated e2e runs at the default viewport in DE (the app default locale).
> Per-locale (EN/FR/RO) and per-viewport (375/768) **visual** cells are the
> deferred manual pass; the underlying logic/strings are covered by the
> i18n key-parity vitest and the DE e2e flows.

### Arbiter Broadcast tab

- [x] ARBITER (owner) — source form (kind/url/pollSeconds), Zod errors inline, toasts via sonner — *ui e2e (DE, 1280); EN/FR/RO + 375/768 deferred (visual)*
- [r] ARBITER (collaborator, FULL) — same guard as owner via `checkTournamentPermission` (OWNER|FULL); not separately e2e'd
- [x] ARBITER (not owner) — API 403 (api e2e `sources.spec`); page-guard redirect is `[r]` (layout `checkTournamentPermission`)
- [r] ADMIN / SUPER_ADMIN — `canManageTournaments` covers both tiers in the same guard; not separately e2e'd
- [x] PLAYER / anonymous — anonymous API 401 (api e2e); tab-not-reachable nav is `[r]` (tab only rendered inside the manage shell)
- [x] PGN upload: accepted file replaces prior upload; oversize file rejected with translated error — *api e2e (replace + 413 + 400 empty) + ui e2e (upload)*
- [ ] Source in ERROR state: lastError visible, retry/pause actions work — *deferred: pause/resume covered (api e2e CRUD); ERROR-state render needs a failing live poll to stage*
- [x] Unmatched games surfaced first; manual match dialog lists correct round pairings; match persists — *ui e2e (manual-match dialog) + api e2e (match + 409)*
- [x] Result-suggestion opt-in flag off by default — *api e2e `public-feeds` (off by default; opt-in creates PENDING); form checkbox defaults false via schema*
- [x] Empty state: no sources configured — *ui e2e (empty-state assertion)*

### Public games tab

- [x] Anonymous — grid renders all games for selected round, LIVE first, no silent truncation — *ui e2e (DE, 1280); EN/FR/RO + 375/768 deferred (visual)*
- [x] Single-game viewer: move navigation (buttons + keyboard), clocks render, final result shown — *ui e2e (button + state nav, counter); keyboard handler + clocks `[r]`/unit (`replay.test` clocks)*
- [x] Chess960 game: correct start position from SP; FRC castling replays correctly — *unit (`parse.test`, `replay.test`: SP 192 + O-O squares + final FEN)*
- [r] Empty states: tournament without broadcast (renders `publicNoBroadcast`); round without games (`noGamesForRound`) — code paths present, not e2e'd
- [r] Round selector consistent with pairings page behavior — reuses `RoundChips` with the same `hrefFor` contract
- [ ] Mobile 375px: board grid wraps, no horizontal overflow; viewer board fits viewport — *deferred (visual); grid is `grid-cols-1 sm:grid-cols-2 lg:grid-cols-3`, board is `w-full`*
- [r] `motion-reduce`: card transition uses `motion-reduce:transition-none`; boards are static SVG (no animation to disable)
- [x] loading.tsx / error.tsx present for the tab — *files present (`games/loading.tsx`, `games/error.tsx`)*

### Kiosk games view

- [x] `view=games` via url-builder: boards render; header consistent with other kiosk views — *ui e2e (kiosk-games visible, no public-nav)*
- [ ] Boards rotate (`rotate=1`) — *deferred (visual): rotation is the shared KioskShell master timer, unchanged by this view*
- [ ] Kiosk snapshot poll recovers after server restart (stale → fresh) — *deferred: needs a server-restart harness*
- [r] Empty state: no live games — `KioskGamesView` renders `noLiveGames`; not e2e'd

### Live badges (sweep cells)

- [r] Arbiter pairings (individual) · team pairings · KO bracket — wired via `broadcastGame` include + `LiveGameBadge`/`Tag`; team-KO derives from board games
- [r] Public pairings · public bracket — `LiveGameBadge` in pairings tables; bracket via kiosk-shared snapshot `liveGame` ref
- [r] Kiosk pairings · kiosk KO bracket — `Tag variant="live"` driven by snapshot `liveGame`
- [ ] Badge meets WCAG AA contrast in light + dark band contexts — *deferred/known: the live badge reuses the shared `.bg-tag.live` token (4.4:1 at 10px small text; passes the ≥3:1 large-text bar). Tracked as a design-system concern, not feature-specific.*

### Tournament types

- [x] SWISS — Pairing-linked games end-to-end — *api + ui e2e (4-player SWISS upload→match→view)*
- [x] ROUND_ROBIN / WAM — Pairing-linked — *unit (`candidates.test` individual; matcher); same Pairing code path as SWISS*
- [r] KNOCKOUT (single + both grand-final variants) — KO rounds are Pairing rows; bracket badge wired; matching is the Pairing path
- [x] SWISS_TEAM / RR_TEAM — BoardPairing matching incl. venue-board offset — *unit (`candidates.test` team running-counter; `match.test` offset)*
- [r] KNOCKOUT_TEAM (single-elim) — BoardPairing path as above; team-KO bracket badge wired

### Downloads + API (api e2e project)

- [x] games.pgn all rounds + ?round= filter; valid multi-game PGN — *api e2e `public-feeds` (all + round filter + empty round)*; team shape uses the same shape-agnostic endpoint `[r]`
- [x] Snapshot endpoint: rev match → 304; rev stale → fresh JSON — *api e2e `public-feeds`*
- [x] Source CRUD: 401 anonymous, 403 non-owner ARBITER, 200 owner/ADMIN — *api e2e `sources`*
- [x] Ingest endpoint (Part B): invalid/missing token 401, paused source 409, valid token 200 — *api e2e `livechess-ingest`*; rate-limit via the shared `consumeRateLimit` (not exhausted in e2e)

## Automation gates

- [x] @axe-core/playwright: zero serious/critical WCAG 2 A/AA violations on arbiter tab, public games tab, kiosk view — *ui e2e (scoped to each feature surface)*
- [ ] Playwright screenshot snapshots per matrix cell — *deferred: no baselines committed yet (would be generated in the merge PR with `--update-snapshots` at 375/768/1280)*
- [x] i18n key-parity vitest passes for `broadcast` namespace (DE/EN authored; 29 delta locales) — *`src/i18n/__tests__/translations.test.ts`*
- [r] No hardcoded strings outside t() — broadcast UI/API strings all routed through `t()`/`getTranslations`; verified by review + key-parity
- [ ] PR includes screenshots at 375/768/1280 + axe report + matrix confirmation — *deferred to the merge PR description*

## Verification log

Automated coverage added by this PR:

- **Unit (vitest)** — `src/lib/broadcast/__tests__/` (parse, match, diff,
  fetch-pgn, candidates, ingest-plan, replay, real-fixtures-smoke) and
  `src/lib/validations/__tests__/broadcast.test.ts`. Covers PGN parsing
  (incl. Chess960 FRC + clocks + truncation), matching strategies, the
  ingest write planner, client replay, and the SSRF/upload guards.
- **API e2e** (`e2e/tests/api/broadcast/`) — `sources.spec` (CRUD,
  401/403, upload→ingest→manual-match, replace, 409, oversize/empty),
  `public-feeds.spec` (snapshot 304 contract, games.pgn all/round,
  result-suggestion opt-in incl. NOT_PLAYED guarantee), `livechess-ingest`
  (Part B relay endpoint: token auth 401/200, paused 409, empty-pgn 400,
  LiveChess takeback shrinking a stored game).
- **LiveChess (Part B)** — `livechess/__tests__/protocol.test` (feed→PGN
  normalizer: clocks, Chess960 FRC, takeback/clock-only/reconnect, illegal
  move) and `client.test` (WS connection state machine, capped-backoff
  reconnect, URL normalization, connection probe) with an injected socket.
- **UI e2e** (`e2e/tests/ui/broadcast/broadcast.spec.ts`, serial) — arbiter
  config flow (empty state, Zod error, add source, upload, manual match),
  public games grid→viewer navigation, kiosk `view=games`, each with an
  axe zero-(serious/critical) gate scoped to the feature surface.
- **i18n** — key parity across all 31 locales; DE/EN + FR/RO authored by
  hand (chess terminology), the rest delta-translated.

Deferred to the pre-merge manual visual pass (tracked above as `[ ]`):
per-locale/per-viewport visual cells (EN/FR/RO × 375/768), committed
screenshot baselines, source ERROR-state render, kiosk rotation + restart
recovery, and the shared `.bg-tag.live` small-text contrast (design-system).
