# Sitewide page-title refactor — descriptive `<title>` everywhere

## Context

Every page in OpenPairing2 currently renders `<title>OpenPairing2</title>`. The root layout (`src/app/layout.tsx`) hardcodes `title: "OpenPairing2"` and only three routes override it: help, public player profile, public arbiter profile. Tournament, event, kiosk, dashboard, auth, account, and admin surfaces are all indistinguishable in the browser tab — a real problem for users juggling multiple tournaments (e.g. `https://openpairing.org/public/tournaments/gp-blitz-open-2026`).

This change gives every page a descriptive `<title>` while keeping `OpenPairing2` as a trailing brand suffix.

## Title format

```
<page section> · <qualifiers> — <tournament name> — <event name> — OpenPairing2
```

Examples:

- `Pairings · Round 5 — GP Blitz Open 2026 — OpenPairing2`
- `Standings · Round 7 · U18 — DWZ Sommerturnier — Sommer-Cup 2026 — OpenPairing2`
- `Players — GP Blitz Open 2026 — OpenPairing2`
- `Sommer-Cup 2026 — OpenPairing2`            (event hub)
- `My tournaments — OpenPairing2`              (dashboard list)
- `Sign in — OpenPairing2`                     (auth)
- `OpenPairing2`                               (landing, offline, 404 default)

Rules:

- **Specific → broad → brand**. Tab-friendly: the page label is the first thing the user sees.
- **Separators**: `·` between page + qualifiers (round, category). `—` (em-dash) between the larger structural levels (page-block, tournament, event, brand).
- **Brand suffix** is appended automatically by Next.js via `metadata.title.template = "%s — OpenPairing2"`. Pages only emit the LHS.
- **Locale**: page section names and qualifier templates (`Round {n}`) are localized via `next-intl`. Tournament/event/category names render as-is.
- **Event prefix is conditional**: included only when `tournament.event` is non-null.
- **Missing qualifier ⇒ omitted**, never blank. If `?round` is absent, no `· Round …` is added.

## Implementation

### 1. Worktree

Per CLAUDE.md, start in a fresh worktree:

```bash
git worktree add .claude/worktrees/page-titles -b feat/page-titles
```

All edits happen in that worktree.

### 2. Root template — `src/app/layout.tsx`

Replace the literal title with a template + default so unset routes still render `OpenPairing2`:

```ts
title: {
  template: "%s — OpenPairing2",
  default: "OpenPairing2",
},
```

Leave `apple.title`, `description`, `metadataBase` etc. untouched.

### 3. Title builder — new `src/lib/metadata/page-title.ts`

A pure function that composes the LHS of the template. Pages call this, then return `{ title: result }`.

```ts
export type TitleParts = {
  page?: string;            // "Pairings", "Standings"…
  qualifiers?: string[];    // ["Round 5", "U18"]
  contexts?: string[];      // ["DWZ Sommerturnier", "Sommer-Cup 2026"]
};

export function buildPageTitle(parts: TitleParts): string {
  // page + " · " + qualifiers join, then " — " join with contexts,
  // dropping any empty/whitespace-only segment.
}
```

Edge cases the unit tests must cover:
- All three buckets present
- No qualifiers, no contexts (just `page`) ⇒ returns `page`
- Only contexts (no page) ⇒ event/tournament-root style: `"Sommer-Cup 2026"`
- Empty / whitespace strings filtered out
- Long names not truncated (browsers handle that)
- Bidi-safe (no LTR/RTL marks injected)

### 4. i18n keys — `messages/{de,en}.json`

Add a `pageTitle` namespace. Section labels for every route surveyed in Phase-1 exploration:

```jsonc
"pageTitle": {
  // Tournament sub-pages
  "pairings": "Pairings" / "Paarungen",
  "standings": "Standings" / "Tabelle",
  "results": "Results" / "Ergebnisse",
  "players": "Players" / "Spieler",
  "teams": "Teams" / "Mannschaften",
  "reports": "Reports" / "Berichte",
  "disputes": "Disputes" / "Einsprüche",
  "activity": "Activity" / "Aktivität",
  "checkIn": "Check-in" / "Check-in",
  "registrations": "Registrations" / "Anmeldungen",
  "backups": "Backups" / "Backups",
  "edit": "Settings" / "Einstellungen",
  "crosstable": "Crosstable" / "Kreuztabelle",
  "bracket": "Bracket" / "KO-Baum",
  "register": "Register" / "Anmelden",
  "portal": "Player portal" / "Spielerportal",
  "manage": "Manage" / "Verwaltung",
  // Kiosk
  "kiosk": "Kiosk" / "Kiosk",
  "kioskSetup": "Kiosk setup" / "Kiosk-Konfiguration",
  // Events
  "events": "Events" / "Events",
  "eventNew": "New event" / "Neues Event",
  "eventEdit": "Edit event" / "Event bearbeiten",
  // Dashboard
  "myTournaments": "My tournaments" / "Meine Turniere",
  "newTournament": "New tournament" / "Neues Turnier",
  "ratingLists": "Rating lists" / "Wertungslisten",
  // Account / admin
  "account": "Account" / "Konto",
  "profile": "Profile" / "Profil",
  "changePassword": "Change password" / "Passwort ändern",
  "admin": "Admin" / "Admin",
  "adminUsers": "Users" / "Benutzer",
  "adminJobs": "Jobs" / "Jobs",
  "adminSystem": "System" / "System",
  // Auth
  "signIn": "Sign in" / "Anmelden",
  "signUp": "Sign up" / "Registrieren",
  "forgotPassword": "Forgot password" / "Passwort vergessen",
  "resetPassword": "Reset password" / "Passwort zurücksetzen",
  // Public profiles
  "playerProfile": "Player profile" / "Spielerprofil",
  "arbiterProfile": "Arbiter profile" / "Schiedsrichter-Profil",
  "claimProfile": "Claim profile" / "Profil beanspruchen",
  // Static
  "help": "Help" / "Hilfe",
  "impressum": "Impressum" / "Impressum",
  "datenschutz": "Privacy" / "Datenschutz",
  "archive": "Archive" / "Archiv",
  "emailPreferences": "Email preferences" / "E-Mail-Einstellungen",
  // Qualifier templates
  "round": "Round {n}" / "Runde {n}",
}
```

The existing i18n-key-parity vitest (required by CLAUDE.md) automatically guards DE/EN coverage. If that test doesn't yet exist for the `pageTitle` namespace, extend it.

### 5. Add `generateMetadata` per route

The pattern repeats; describing it once rather than enumerating ~40 files:

**Pattern A — top-level static route** (login, account, help, archive, admin, etc.)

```ts
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("pageTitle");
  return { title: buildPageTitle({ page: t("signIn") }) };
}
```

**Pattern B — dashboard tournament sub-route** (`(dashboard)/tournaments/[id]/pairings/page.tsx`, etc.)

```ts
export async function generateMetadata(
  { params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ round?: string; category?: string }> },
): Promise<Metadata> {
  const { id } = await params;
  const sp = await searchParams;
  const t = await getTranslations("pageTitle");

  const tournament = await getTournamentForMetadata(id);   // cached via React.cache
  if (!tournament) return {};                              // 404 → root default fires

  const qualifiers: string[] = [];
  if (sp.round) qualifiers.push(t("round", { n: sp.round }));
  if (sp.category) {
    const cat = tournament.categories?.find((c) => c.id === sp.category);
    if (cat) qualifiers.push(cat.name);
  }

  const contexts = [tournament.name, tournament.event?.name].filter(Boolean) as string[];

  return { title: buildPageTitle({ page: t("pairings"), qualifiers, contexts }) };
}
```

**Pattern C — public tournament sub-route** — identical to B but resolves `[slugOrId]` via the existing public resolver (`resolvePublicTournament` / `loadChromeData`, already `React.cache`-wrapped per Phase-1 findings). Reuse it; do not introduce a parallel fetcher.

**Pattern D — public event hub** (`public/events/[eventSlug]/page.tsx`)

```ts
const event = await getEventBySlug(slug);
return { title: buildPageTitle({ contexts: [event.name] }) };
```

**Pattern E — kiosk** (`public/kiosk/[slugOrId]/page.tsx`) — kiosk is full-screen but tab title still matters when the operator switches windows. Use the tournament name only (no `Kiosk` prefix; the visual layout is unmistakable in-page):

```ts
return { title: buildPageTitle({ contexts: [tournament.name, tournament.event?.name].filter(Boolean) }) };
```

Setup sub-page uses Pattern B with `page: t("kioskSetup")`.

**Pattern F — public player/arbiter profile** — already have `generateMetadata`; rewrite to call `buildPageTitle({ page: t("playerProfile"), contexts: [displayName] })` so they pick up the `— OpenPairing2` suffix from the template automatically (today they hand-roll the suffix).

### 6. Fetcher caching

If the public tournament resolver (`resolvePublicTournament`) and the equivalent dashboard fetcher are not already `React.cache`-wrapped, wrap them — calling them from both `generateMetadata` and the page body must not double-query. Verify by adding a temporary `console.count` in dev, or by checking the existing call sites; do not add a new caching layer if one exists.

### 7. Files modified — summary

- `src/app/layout.tsx` — switch to `title.template` / `title.default`
- `src/lib/metadata/page-title.ts` — new builder + unit tests at `src/lib/metadata/__tests__/page-title.test.ts`
- `messages/de.json`, `messages/en.json` — new `pageTitle` namespace
- `src/app/**/page.tsx` — add `generateMetadata` to every route surveyed (see Phase-1 inventory in this conversation; ~40 files, all following Patterns A–F above)
- `src/app/public/players/[slugOrId]/page.tsx`, `src/app/public/arbiters/[slugOrId]/page.tsx`, `src/app/help/layout.tsx` — strip the hand-rolled ` — OpenPairing2` suffix (the template handles it now)

### 8. Tests

- **Unit (vitest)**: `page-title.test.ts` covers the edge cases listed in §3.
- **i18n parity**: extend the existing parity test to include the `pageTitle` namespace; assert every DE key has an EN counterpart and vice versa.
- **E2E (Playwright, api project, no browser needed)**: one spec `e2e/tests/api/page-titles.spec.ts` that hits a representative slice and asserts the `<title>` content from the HTML response:
  - `/` → `OpenPairing2`
  - `/login` → `Sign in — OpenPairing2` (and `Anmelden — OpenPairing2` with `NEXT_LOCALE=de` cookie)
  - `/public/tournaments/<slug>` → `<tournament name> — OpenPairing2`
  - `/public/tournaments/<slug>/pairings?round=3` → `Pairings · Round 3 — <name> — OpenPairing2`
  - `/public/tournaments/<slug>/standings?round=5&category=<id>` → `Standings · Round 5 · <category name> — <name> — OpenPairing2`
  - `/public/events/<slug>` → `<event name> — OpenPairing2`
  - `/public/kiosk/<slug>` → `<name> — OpenPairing2`
  - `/account/profile` (authed) → `Profile — OpenPairing2`

### 9. Out of scope (explicitly)

- **Per-board titles**: board numbers are not in the URL — they're cells in the pairings table. No `/board/[n]` route exists, so no per-board title work.
- **OpenGraph / Twitter metadata**: not touched. (Worth a follow-up but a different concern.)
- **`apple.title`**: stays as `OpenPairing2` — the iOS home-screen label should be the brand, not whatever page was last open.

## Verification

1. `npm run lint && npm run build` — no metadata-API or type errors.
2. `npx vitest run src/lib/metadata` — title builder unit + i18n parity green.
3. `npm run test:e2e:api` — Playwright title spec green (no browser needed).
4. Manual smoke (per CLAUDE.md UI/UX QA — but for tab titles a tiny matrix suffices): open Chrome with locale=DE and locale=EN, visit one tournament page from each family (overview / pairings / standings / players / public-event / kiosk / login / account) and confirm the tab title. Screenshot one DE tab + one EN tab for the PR.
