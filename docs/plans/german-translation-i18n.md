# Plan: Translate OpenPairing2 UI to German with Language Switching

## Context
The app is currently English-only. The user wants full German translation with the ability to switch between German and English. Default language is German.

## Approach: `next-intl` with cookie-based locale (no URL prefix)
- No `[locale]` route restructuring — locale stored in a cookie
- URLs stay clean (`/tournaments`, not `/de/tournaments`)
- Language switcher in the UI (e.g., header/navbar)
- Default locale: `de`
- Both `messages/de.json` and `messages/en.json`

### Setup architecture:
- `src/i18n/request.ts` — reads locale from cookie, defaults to `de`
- `src/i18n/routing.ts` — defines locales and default
- `src/middleware.ts` — next-intl middleware (sets locale cookie)
- `messages/de.json` — German translations
- `messages/en.json` — English translations (current strings)
- `NextIntlClientProvider` wraps root layout
- Language switcher component sets the cookie and reloads

## Execution Order

### Step 0: Setup next-intl infrastructure (~6 files)
- `npm install next-intl`
- Create `src/i18n/config.ts` — locale list, default locale
- Create `src/i18n/request.ts` — server-side locale resolution (cookie-based)
- Create `src/middleware.ts` — next-intl middleware (no URL prefix)
- Update `next.config.ts` — add `createNextIntlPlugin` wrapper
- Update `src/app/layout.tsx` — wrap with `NextIntlClientProvider`, dynamic `lang` attribute

### Step 1: Create translation files
- `messages/en.json` — English (extract current strings)
- `messages/de.json` — German translations
- Namespaced by feature area (common, auth, tournament, player, pairing, standings, reports, teams, registration, checkIn, email, validation, errors, tiebreak, ratingList, public)

### Step 2: Language switcher component
- Create `src/components/language-switcher.tsx` — dropdown/toggle for DE/EN
- Sets a cookie (`NEXT_LOCALE`) and triggers page reload
- Add to dashboard layout and public layout

### Step 3: Migrate shared constants (~8 files)
For lib files used in non-React contexts (API routes, pure functions), translate directly to German and create parallel English constants, or use `getTranslations()` where feasible:
- `src/lib/tiebreak/types.ts` — TIEBREAK_LABELS
- `src/lib/reports/format.ts` — REPORT_TYPES
- `src/lib/reports/column-defaults.ts` — column labels
- `src/lib/rating-lists/constants.ts` — RATING_LIST_TYPE_LABELS
- `src/lib/parsers/csv-parser.ts` — PLAYER_FIELD_LABELS
- `src/lib/pairing/preflight-validation.ts` — SORTING_DISPLAY_LABELS

**Strategy**: Move these label maps into the translation JSON files where possible. For places that need them outside React (server actions, API routes), use `getTranslations()` from next-intl.

### Step 4: Validation schemas (~7 files)
Zod messages need to be locale-aware. Options:
- (a) Use `getTranslations()` at validation time — cleanest
- (b) Return error codes and translate on the client — most robust
Recommend (b): validation schemas return message keys, client displays translated text.

### Step 5: Email templates (~2 files)
Use `getTranslations()` server-side in email template functions:
- `src/lib/email-templates.ts` — 5 HTML templates
- API routes with email subjects
- Email language follows the app locale (from cookie or user preference)

### Step 6–10: Components (same batches as before)
Replace hardcoded strings with `useTranslations(namespace)`:
- **Step 6**: Tournament components (~20 files)
- **Step 7**: Pairing components (~5 files)
- **Step 8**: Public components (~5 files)
- **Step 9**: Report components (~21 files)
- **Step 10**: Rating list components (~4 files)

### Step 11: Pages (~22 files)
Server components use `await getTranslations(namespace)`:
- Auth pages, dashboard pages, public pages

### Step 12: API Routes (~50 files)
For API error messages, use `getTranslations()` server-side or return error codes that the client translates. Recommend: translate on the server using `getTranslations()` since toasts display these directly.

## Chess Terminology
| English | German |
|---------|--------|
| Tournament | Turnier |
| Round | Runde |
| Pairing | Paarung |
| Standings | Rangliste |
| Player | Spieler |
| Rating | Wertung |
| Tiebreak | Feinwertung |
| Swiss System | Schweizer System |
| Round Robin | Rundenturnier |
| Bye | Freilos |
| Forfeit | Kampflos |
| Draw | Remis |
| Board | Brett |
| Arbiter | Schiedsrichter |
| Chief Arbiter | Hauptschiedsrichter |
| Federation | Verband |
| Club | Verein |
| Team | Mannschaft |
| Crosstable | Kreuztabelle |
| Time Control | Bedenkzeit |
| Check-in | Check-in |

## Verification
1. `npm run build` — no compile errors
2. `npm run lint` — no issues
3. `npm test` — update test assertions if needed
4. `npm run dev` — verify both DE and EN on key pages
5. Test language switcher — verify cookie persistence across page loads
