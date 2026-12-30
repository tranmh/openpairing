# Overhaul of the public site

The site owner's brief in five phases: correctness (1), layout and home page (2), texts and
translations (3), accessibility and metadata (4), security (5). Pairing, tiebreaks and the DWZ
calculation are not touched; no migration, no new dependency, no changed public address.

Decisions of the owner: address the reader as "Sie" everywhere; full names stay public, minors
included; the "Top players" list goes; legal texts are approved before they are built in.

## Phase 1: correctness

### When is a tournament "live"?

`src/lib/public/live-status.ts` (pure rule), `src/lib/public/load-live.ts` (query). Live is a
tournament with status IN_PROGRESS that

- is played today: today (Europe/Berlin) lies in its period, and the period is at most 14 days
  (`LIVE_PERIOD_MAX_DAYS`), or
- had a result entered or changed in the last 48 hours. A bye does not count, the pairing sets it.

A club championship over months therefore stays "running" and is live only around its results.
Home page hero, live ticker, cards, map, event page and tournament header all ask this rule.
Without a live tournament the hero shows the next one to start, else the one finished last, else a
running one, each with its own label.

The hero and the tournament header name the paired round (the first one still being played: a round
robin pairs all its rounds at once) apart from the number of completed rounds.

A running tournament whose end date is past is marked for the arbiter (`isOverdueTournament`: list
and overview). Nothing is finished automatically.

### Dates and numbers

`src/lib/locale-format.ts`, through `useFormat()` (`src/i18n/use-format.ts`) or `getFormat()`
(`src/i18n/get-format.ts`). It takes the language the reader chose, never the browser's or the
server's. A plain day (`day`, `dayRange`, `month`) is read in UTC, as it is stored; a moment
(`date`, `dateTime`, `time`) is shown in Europe/Berlin by the server and in the browser's zone in
the browser. Fixed formats stay in `date-format.ts`: Excel, the DWZ export and the English FIDE
forms IT1 / IT3.

### Source code address

`src/lib/source-url.ts`; the texts take it as `{source}`.

### Legal texts

Drafted, waiting for the owner's approval.

## Phase 2: layout and home page

One font family (figures included), nothing cut off at 360 to 1440 px. The home page has an
introduction (`landing-intro`), grouped activity (`lib/landing/group-activity.ts`), highlights only
when there are some, and no "top players".

## Phase 3: texts

- German addresses the reader as "Sie" everywhere. Plurals come from ICU messages (`count.*`).
- Labels carry no colon of their own; the place that shows them adds it.
- The help is split by reader: `/help`, `/help/arbiter`, `/help/admin`, `/help/dev`; old anchors
  lead to the new page.
- Tiebreak names and report tables are translated (`TiebreakLabel`). The FIDE forms stay English.
- Untranslated strings per language: `docs/qa/untranslated-strings.md`. No language but German
  and English has been checked by a reader; marking them needs the owner's consent.

## Phase 4: accessibility and metadata

One `<main>` and one heading order per page, AA contrast, visible keyboard focus, controls of at
least 24 px, reduced motion respected. Description, canonical address, share image
(`public/og-image.png`) and structured data (`lib/public/tournament-jsonld.ts`). There is no
`hreflang`: the language is a cookie, so the languages have no addresses of their own.

## Phase 5: security

- **A page guards itself.** Next renders a page beside its layouts. Where only the layout redirected,
  the page's data still reached the visitor: any signed-in account could read a draft's players and
  the e-mail addresses on `/admin/users`. Every page of these areas now calls its guard from
  `src/lib/page-guards/` before its first read; `src/app/(dashboard)/__tests__/page-guards.test.ts`
  tries each of them. Titles of dashboard pages come from `lib/metadata/dashboard-meta.ts`, which
  names a tournament only to those who may open it.
- Limits per internet address on "forgot password", "reset password" and the sign-in link
  (`lib/address-limit.ts`).
- A file route answers a body that is no form with 400 (`readForm`), not with an alerting 500.
- Open: `exceljs` has no fixed version of its dependencies; the backup import has no size limit of
  its own; Caddy overwrites
  `x-forwarded-for` with its direct peer, so a visitor cannot forge it, but behind Cloudflare's proxy
  the limits count per Cloudflare server until `trusted_proxies` is set.
