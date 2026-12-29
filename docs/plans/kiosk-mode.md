# Kiosk mode for tournaments

## Context

Tournament organisers want a screen they can leave running in the playing hall (TV / projector) that auto-rotates standings, pairings, latest results, crosstable, KO bracket, team standings and arbitrary external pages (sponsor slides, federation site, schedule, etc.). The same surface should double as a self-service station: a player walks up, taps their name, sees their pairing, and submits a *proposed* result that the arbiter approves in the existing dashboard. The app today has rich public read-only views (standings, pairings, crosstable, players, portal) but they're all chromed with `PublicNav`, none auto-refresh, and there is no anonymous result-submit path — the existing public results endpoint requires a magic-link portal cookie (`src/app/api/public/tournaments/[slugOrId]/results/route.ts`).

## User-confirmed decisions

- **Use case**: single surface that supports both passive display and tap-to-search self-service.
- **Views**: pairings + standings + latest results + crosstable + KO bracket + team standings/board results + arbitrary external URLs (iframe).
- **Access**: public URL by default. Token-gated access for *private* tournaments is **deferred** — the `Tournament` model has no visibility flag today, so there are no private tournaments to protect. Re-open this when visibility ships.
- **Rotation**: configurable per session via URL query params (which views, rotate vs static, interval).
- **Result entry**: yes, unauthenticated. Goes into the existing `ResultSubmission` queue with status `PENDING`; arbiter approves in the existing dashboard.
- **Config storage**: URL query params only. No DB writes for the config itself.
- **External URLs**: iframed verbatim, no allow-list.
- **Freshness**: polling, 15–30 s configurable (no SSE).

## Out of scope for v1

- Private-tournament token (no visibility concept yet).
- External-URL allow-list / sandbox hardening.
- SSE / push updates.
- Saved kiosk profiles in DB.
- Result-entry on kiosks for team tournaments — the team-result UX is more involved (board-by-board); kiosk submit is **individual-pairing only** for v1. Team standings/pairings are read-only on the kiosk. Document this in the setup screen.

## Approach

### 1. Route layout — sibling path, not nested

The existing `src/app/public/tournaments/[slugOrId]/layout.tsx` unconditionally renders `<PublicNav>` and a print banner. To get a chrome-less kiosk, put it at a **sibling path** so it bypasses that layout:

- `src/app/public/kiosk/[slugOrId]/page.tsx` — server shell, resolves tournament + initial data snapshot, renders client `<KioskShell>`.
- `src/app/public/kiosk/[slugOrId]/setup/page.tsx` — URL-builder (public, anyone can use). Renders a small form (view picker, interval, external URL list, allow-submit toggle) and shows the generated kiosk URL + a "Launch full-screen" button.
- `src/app/public/kiosk/[slugOrId]/layout.tsx` — minimal layout: `<html>` baseline + `bg-black text-white min-h-screen`, no nav.

The legacy `/public/tournaments/[slugOrId]/` URLs and their nav are untouched.

### 2. Config in URL query params

Single Zod schema in `src/lib/validations/kiosk-config.ts`:

```
views: comma-separated tokens:
  "standings" | "pairings" | "latest" | "crosstable"
  | "team-standings" | "ko-bracket"
  | "ext:<base64url(URL)>"
rotate:   "1" | "0"        (default "1")
interval: 5–600 seconds   (default 30)
locale:   "de" | "en"      (optional override; falls back to NEXT_LOCALE cookie)
title:    optional banner text   (max 80 chars)
submit:   "1" | "0"        (default "0" — opt-in to interactive result entry)
showHeader: "1" | "0"     (default "1" — tournament name + clock + round)
```

Two pure functions in `src/lib/kiosk/`:

- `parseKioskConfig(searchParams)`: URL → typed `KioskConfig`. Zod-validated; bad params fall back to defaults rather than throw — the kiosk must keep running.
- `buildKioskUrl(slugOrId, config)`: inverse, used by the setup page. Round-trippable.

Both unit-tested with edge cases (missing params, garbage values, oversize external URLs, duplicate view tokens, unknown tokens dropped, etc.).

### 3. Server data snapshot (initial render)

`page.tsx` is an async Server Component:

1. `resolvePublicTournament(slugOrId)` — reuses existing `src/lib/public/resolve-tournament.ts`.
2. Parse config from `searchParams`.
3. For each in-app view in the config, fetch the data the matching client component needs. Use the **existing libs** already invoked by the public pages — do **not** re-implement:
   - `calculateStandings()` / `calculateTeamStandings()` from `src/lib/tiebreak/`
   - Round + pairings via `db.round.findMany` / `db.pairing.findMany` (mirror `src/app/public/tournaments/[slugOrId]/pairings/page.tsx`)
   - Crosstable via `buildCrosstableMatrix()` / `buildTeamCrosstableMatrix()` from `src/lib/reports/`
   - KO bracket via `buildBracketTree()` from `src/lib/knockout/`
4. Pass `{ tournament, config, initialSnapshots }` to `<KioskShell>`.

### 4. Reusable view components — extract from existing inline JSX

The current public pages keep table JSX inline in their `page.tsx`. Extract to importable components so kiosk + existing public pages share one renderer (avoids drift; matches user pref "don't reinvent the wheel"):

- `src/components/public/views/standings-view.tsx` (individual + team variants based on `tournamentType`)
- `src/components/public/views/pairings-view.tsx` (individual + team variants)
- `src/components/public/views/crosstable-view.tsx`
- `src/components/public/views/latest-results-view.tsx` ← **new**: most-recently entered N results (sorted by `updatedAt desc`)
- `src/components/public/views/ko-bracket-view.tsx` ← **new public wrapper**, thin shell around the existing `src/components/pairing/knockout-view.tsx` (currently admin-only at `src/app/(dashboard)/tournaments/[id]/pairings/page.tsx:181`). Strip admin actions; keep the read-only bracket tree.

Refactor pass: update the existing public pages (`page.tsx`, `pairings/page.tsx`, `crosstable/page.tsx`) to import from `src/components/public/views/` instead of holding inline JSX. **Snapshot-test before + after** to prove no visual diff on the existing pages.

Two kiosk-only view components:

- `src/components/kiosk/views/external-url-view.tsx` — iframe with `referrerpolicy="no-referrer"` and `sandbox` minus `allow-scripts`-by-default (toggleable in v2 if a sponsor page needs JS). Title bar shows the host name. Logs a console warning on `X-Frame-Options` blocks, no-ops gracefully.
- `src/components/kiosk/result-submit-dialog.tsx` — tap-to-search-by-name → list active pairings for that player → "I won / drew / lost" → POST. Reuses `sonner` for feedback. Dialog `aria-modal` + focus trap.

### 5. Kiosk shell (client)

`src/components/kiosk/kiosk-shell.tsx` — client component:

- Holds `currentViewIndex`, `lastSnapshotsByView`, `now` (for clock).
- **Polling**: every `interval` seconds (regardless of rotation), refetch the data for the currently visible view via a small `GET` endpoint per view (see §6). Use `AbortController` for in-flight cancellation on view switch.
- **Rotation**: when `rotate === 1`, advance `currentViewIndex` every `interval` seconds. When `rotate === 0`, render tabs across the bottom that the user can tap.
- **Header** (when `showHeader`): tournament name • current round • clock • optional title. Hidden when fullscreen-mode toggle (long-press / `f` key) is engaged.
- **Submit button**: only when `submit === 1` and tournament is individual (`SWISS | ROUND_ROBIN | WAM | KNOCKOUT`). Opens the result-submit dialog.
- **Failure mode**: if a fetch errors, show a small toast and **keep displaying the last snapshot** — never blank-screen on transient failures.
- **Reduced-motion**: respects `prefers-reduced-motion` (no crossfade between views).

### 6. Per-view data endpoints (polling targets)

Tiny GET routes that return JSON snapshots. No new business logic — they call the same libs the page.tsx server-render already uses:

- `GET /api/public/tournaments/[slugOrId]/snapshot/standings?round=<n>`
- `GET /api/public/tournaments/[slugOrId]/snapshot/pairings?round=<n>`
- `GET /api/public/tournaments/[slugOrId]/snapshot/latest?limit=<n>` ← bounded at 50, default 20
- `GET /api/public/tournaments/[slugOrId]/snapshot/crosstable`
- `GET /api/public/tournaments/[slugOrId]/snapshot/team-standings?round=<n>`
- `GET /api/public/tournaments/[slugOrId]/snapshot/ko-bracket`

Each route: `resolvePublicTournament` → fetch → return `NextResponse.json(...)`. Cache-Control `no-store`. No auth.

### 7. Anonymous result submission

**New route**: `src/app/api/public/tournaments/[slugOrId]/kiosk/submit-result/route.ts`

- `POST` body: `{ pairingId, claimedResult: WHITE_WIN|BLACK_WIN|DRAW, playerId }` (reuses existing `resultSubmissionSchema` from `src/lib/validations/result-submission.ts`).
- **No `getPortalEmail()`** — that's the whole point. This is the divergence from the existing `/api/public/tournaments/[slugOrId]/results` route.
- **Rate-limit** with the existing `consumeRateLimit` (DB-backed, `src/lib/rate-limit.ts`): `kiosk-submit:<ip>` at 30/15min and `kiosk-submit:<tournamentId>` at 200/15min as a second guard.
- **Validation**:
  - Tournament must be individual (4 types). Reject team tournaments with i18n error.
  - `playerId` must belong to this tournament.
  - `pairingId` must reference a pairing in this tournament involving `playerId`.
  - Pairing's existing `result` must be `NOT_PLAYED` — don't allow overwriting a confirmed result via kiosk.
  - Round status must be `IN_PROGRESS` (not COMPLETED) — reject "submitting results from yesterday's round".
- **Always create `ResultSubmission` with `status: PENDING`**, regardless of `Tournament.resultEntryMode`. The kiosk has no identity to honor `DIRECT_SUBMIT` mode safely.
- **`submittedByEmail`** field is non-nullable in schema. Use sentinel `"kiosk@anonymous.local"` (RFC 6761 reserved TLD — guaranteed never to collide with a real email). Document in the model comment, deferred enhancement note: replace with `source: ResultSource` enum in a follow-up migration when we want to render a "kiosk" badge differently from a portal submission.
- **`submittedForPlayerId`** = whoever the kiosk user identified as.
- **Audit log**: `logAudit("RESULT_SUBMITTED_FROM_KIOSK", ...)` — new action, mirror the existing `RESULT_SUBMITTED` shape.
- **Response**: `{ ok: true, submissionId }` on success; `{ error, details? }` Zod shape on failure; standard i18n via `getTranslations("apiError")`.

### 8. Arbiter dashboard — surface kiosk source

Minimal change at `src/app/(dashboard)/tournaments/[id]/results/page.tsx`:

- Render a `<Badge variant="outline">Kiosk</Badge>` next to any submission where `submittedByEmail === "kiosk@anonymous.local"`.
- No schema change. (Follow-up migration adding `ResultSubmission.source` is parked.)

No new tab needed — the existing "Submissions" surface already lives at this path.

### 9. All seven tournament types

| Type            | Pairings | Standings | Crosstable | KO bracket | Latest results | Submit |
| --------------- | -------- | --------- | ---------- | ---------- | -------------- | ------ |
| SWISS           | ✓        | ✓         | ✓          | —          | ✓              | ✓      |
| ROUND_ROBIN     | ✓        | ✓         | ✓          | —          | ✓              | ✓      |
| WAM             | ✓ (grp)  | ✓ (grp)   | —          | —          | ✓              | ✓      |
| KNOCKOUT (SE + DE × SF + BR) | ✓ | ✓ | — | ✓          | ✓              | ✓      |
| SWISS_TEAM      | ✓ (tm)   | ✓ (tm)    | —          | —          | ✓ (tm)         | —      |
| RR_TEAM         | ✓ (tm)   | ✓ (tm)    | ✓ (tm)     | —          | ✓ (tm)         | —      |
| KNOCKOUT_TEAM   | ✓ (tm)   | ✓ (tm)    | —          | ✓ (tm, SE) | ✓ (tm)         | —      |

Submit is individual-only by design (see "Out of scope"). KO bracket honours both grand-final modes (`SINGLE_FINAL` and `BRACKET_RESET`) and both bracket formats (`SINGLE_ELIMINATION`, `DOUBLE_ELIMINATION`) since it reuses the existing admin bracket-tree.

### 10. i18n

New `messages/{de,en}.json` namespace `kiosk`: setup labels, view names, "Submit result" button, "Pending — awaiting arbiter approval" toast, error strings. Confirmed: server reads via `getTranslations("kiosk")`, client via `useTranslations("kiosk")`. Add i18n key-parity vitest hits.

## Files to create

- `src/app/public/kiosk/[slugOrId]/layout.tsx`
- `src/app/public/kiosk/[slugOrId]/page.tsx`
- `src/app/public/kiosk/[slugOrId]/setup/page.tsx`
- `src/app/api/public/tournaments/[slugOrId]/kiosk/submit-result/route.ts`
- `src/app/api/public/tournaments/[slugOrId]/snapshot/{standings,pairings,latest,crosstable,team-standings,ko-bracket}/route.ts` (6 files)
- `src/lib/kiosk/parse-config.ts`
- `src/lib/kiosk/url-builder.ts`
- `src/lib/validations/kiosk-config.ts`
- `src/components/kiosk/kiosk-shell.tsx`
- `src/components/kiosk/result-submit-dialog.tsx`
- `src/components/kiosk/views/external-url-view.tsx`
- `src/components/public/views/standings-view.tsx`
- `src/components/public/views/pairings-view.tsx`
- `src/components/public/views/crosstable-view.tsx`
- `src/components/public/views/latest-results-view.tsx`
- `src/components/public/views/ko-bracket-view.tsx`
- Tests: `src/lib/kiosk/__tests__/parse-config.test.ts`, `src/lib/kiosk/__tests__/url-builder.test.ts`, route tests under `src/app/api/.../__tests__/`, component tests, plus Playwright `e2e/tests/api/kiosk/*.spec.ts` and `e2e/tests/ui/kiosk/*.spec.ts`.
- `docs/qa/kiosk-mode.md` — manual matrix checklist per CLAUDE.md UI/UX QA harness rules.

## Files to modify

- `src/app/public/tournaments/[slugOrId]/page.tsx` — import extracted `<StandingsView>` instead of inline JSX.
- `src/app/public/tournaments/[slugOrId]/pairings/page.tsx` — same for `<PairingsView>`.
- `src/app/public/tournaments/[slugOrId]/crosstable/page.tsx` — same for `<CrosstableView>`.
- `src/app/(dashboard)/tournaments/[id]/results/page.tsx` — render "Kiosk" badge for sentinel-email submissions.
- `messages/de.json`, `messages/en.json` — `kiosk` namespace.

## Files reused (no edits)

- `src/lib/public/resolve-tournament.ts`
- `src/lib/tiebreak/calculator.ts`, `team-calculator.ts`
- `src/lib/reports/crosstable.ts` (build matrix), `team-crosstable.ts`
- `src/lib/knockout/bracket.ts` (build tree)
- `src/components/pairing/knockout-view.tsx` (wrapped by the new public view)
- `src/lib/validations/result-submission.ts` (`resultSubmissionSchema`)
- `src/lib/rate-limit.ts` (`consumeRateLimit`)
- `src/lib/audit.ts` (`logAudit`)

## Migration impact

**None for v1.** No Prisma migration; no production-data changes. The sentinel `submittedByEmail` value is a string write to an existing column. The parked follow-up (`ResultSubmission.source` enum) would be additive + nullable, zero downtime, but it's not in this plan.

## Verification

### Unit (Vitest)

- `parseKioskConfig` × `buildKioskUrl` round-trip property test (10 generated configs, parse(build(c)) === c).
- `parseKioskConfig` edge cases: missing params, garbage `interval`, oversized external URL (>2 KB rejected), unknown view tokens dropped, duplicate views deduped, `submit=1` ignored for team tournaments.
- Each view component snapshot per relevant tournament type fixture from `__tests__/fixtures/` (extend existing fixtures where possible).
- `submit-result` route: success path, rate-limit hit (429), wrong-tournament `playerId` (403), pairing already resolved (409), team tournament (400 + i18n key), round not IN_PROGRESS (400).

### E2E (Playwright)

UI project `e2e/tests/ui/kiosk/`:

1. Open `/public/kiosk/<slug>?views=standings,pairings,latest&interval=5&rotate=1` → assert each view appears in order, no `PublicNav` rendered, polling updates after a result is written via the arbiter API.
2. Open with `submit=1` → tap a player name → see pairing → tap "I won" → assert `ResultSubmission` appears in `/tournaments/<id>/results` with the "Kiosk" badge.
3. External URL view: `views=ext:<base64('https://example.com')>` → iframe present, `referrerpolicy=no-referrer`, falls back gracefully on `X-Frame-Options: DENY` test stub.
4. axe-core scan on the kiosk page in both modes (rotate / static, with / without submit): zero WCAG 2 A/AA violations.
5. Visual snapshots at 1280, 1920, and 3840 (typical TV) widths.

API project `e2e/tests/api/kiosk/`: matrix of the 7 tournament types — render the kiosk page, walk each snapshot endpoint, confirm 200 + schema. Submit endpoint hits its rejection cases.

### Manual matrix

Per CLAUDE.md UI/UX QA harness: `docs/qa/kiosk-mode.md` with (role × page × viewport × locale) cells:

- Roles: anonymous (the only relevant role for kiosk URL), plus PLAYER / ARBITER / ADMIN / SUPER_ADMIN as a sanity check that the kiosk shows the same chromeless display regardless of session (no leaked nav).
- Pages: setup, kiosk-rotate, kiosk-static, kiosk-with-submit, kiosk-external-only.
- Viewports: 375, 768, 1280, 1920 (TV).
- Locales: DE + EN.

### Acceptance signal for end-to-end manual test

- `npm run dev` → log in as ARBITER → create a SWISS tournament → set `resultEntryMode=ARBITER_APPROVE`, start round 1 → open `/public/kiosk/<slug>/setup` in an incognito window → build URL with all views + 10 s rotation + submit=1 → launch in second incognito window → confirm views rotate, latest-results refreshes after the arbiter enters one result, submit dialog produces a PENDING submission visible (with kiosk badge) in the arbiter dashboard.
