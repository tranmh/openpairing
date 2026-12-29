# Navigation & Layout Redesign

## Context
The app currently has no persistent navigation bar, no mobile hamburger menu, no sign-out button, no viewport spacing, and the help/language switcher are disconnected. Users cannot orient themselves within the app or easily navigate between sections. This plan introduces a consistent navigation system across all pages.

## Design Decisions (confirmed)
- **Top navbar** for all pages (dashboard + public), collapsing to hamburger on mobile
- **Horizontal tabs** for tournament sub-pages (Players, Pairings, Standings, etc.)
- **Public navbar** variant with Logo, Help, Language Switcher, Login
- **User dropdown** with name, role badge, Help, Sign Out

---

## Implementation

### Step 1: i18n keys
**Files:** `messages/en.json`, `messages/de.json`

Add `"nav"` namespace (tournaments, ratingLists, help, signOut, login, openMenu, roleAdmin, roleArbiter, roleViewer) and `"tournamentNav"` namespace (overview, players, teams, pairings, standings, reports, registrations, checkIn, settings) in both languages.

### Step 2: Navigation components (new `src/components/nav/`)

| File | Type | Purpose |
|------|------|---------|
| `nav-links.ts` | Data | Link definitions for dashboard vs public nav |
| `active-link.tsx` | Client | `<Link>` wrapper with active state via `usePathname()` |
| `user-menu.tsx` | Client | DropdownMenu: user name, role badge, Help, Sign Out |
| `mobile-nav.tsx` | Client | Hamburger -> Sheet (left) with all links, language switcher, sign out |
| `navbar.tsx` | Server | Main navbar, calls `auth()`, renders desktop links + UserMenu or Login button, plus MobileNav |
| `tournament-nav.tsx` | Client | Horizontal tabs for tournament sub-pages (pattern from `public-nav.tsx`) |

**Navbar structure:**
```
<header class="sticky top-0 z-40 border-b bg-background/95 backdrop-blur print:hidden">
  <div class="mx-auto flex h-14 max-w-7xl items-center px-4 sm:px-6 lg:px-8">
    [Hamburger md:hidden] [Logo] [Links hidden md:flex] ... [LanguageSwitcher] [UserMenu|Login]
  </div>
</header>
```

**Sign out:** Server action in `src/app/(dashboard)/actions/sign-out.ts` calling `signOut({ redirectTo: "/login" })`.

### Step 3: Dashboard layout (NEW `src/app/(dashboard)/layout.tsx`)
```tsx
<Navbar variant="dashboard" />
<div className="flex-1">{children}</div>
```
No content wrapper here — individual pages add their own `max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6` (or use a shared `ContentWrapper` component).

### Step 4: Tournament detail layout (NEW `src/app/(dashboard)/tournaments/[id]/layout.tsx`)
- Fetches minimal tournament data (name, type, status, registrationOpen, checkInEnabled)
- Renders `<TournamentNav>` full-width, then `<ContentWrapper>{children}</ContentWrapper>`

### Step 5: Update root layout (`src/app/layout.tsx`)
- Remove the floating `<div><LanguageSwitcher /></div>` — it moves into the navbar

### Step 6: Update public pages
- `src/app/page.tsx` — Add `<Navbar variant="public" />`, remove inline header with "Arbiter Login"
- `src/app/public/layout.tsx` — Add `<Navbar variant="public" />`
- `src/app/help/layout.tsx` — Replace custom header (back link + DE/EN buttons) with `<Navbar variant="public" />`
- Login page — leave as-is (centered card, no navbar)

### Step 7: Cleanup existing pages
- `tournaments/page.tsx` — Remove buried Help link, wrap content in ContentWrapper
- `rating-lists/page.tsx` — Wrap in ContentWrapper
- `tournaments/[id]/page.tsx` — Becomes "Overview" tab; card grid stays as quick-access dashboard, TournamentNav provides primary navigation above it
- Tournament sub-pages (players, pairings, etc.) — Remove redundant tournament name subtitle (layout provides it)

---

## Key reuse
- `public-nav.tsx` pattern for horizontal tabs styling
- `sheet.tsx` (shadcn) for mobile drawer
- `dropdown-menu.tsx` (shadcn) for user menu
- `language-switcher.tsx` — reused as-is, just repositioned inside navbar

## Step 8: Unit Tests

Following the project's test pattern (Vitest, source-file reading, pure logic tests):

### `src/components/nav/__tests__/nav-links.test.ts`
- All `dashboardLinks` and `publicLinks` have valid `labelKey` that exists in `messages/en.json` under `"nav"` namespace
- All `href` values start with `/`
- `dashboardLinks` includes tournaments, ratingLists, help
- `publicLinks` includes help
- No duplicate hrefs within each link set

### `src/components/nav/__tests__/tournament-nav.test.ts`
- Tab definitions produce correct paths for all tournament types
- Team tabs (teams) only included for SWISS_TEAM and RR_TEAM types
- Registration tab only included when `registrationOpen` is true
- Check-in tab only included when `checkInEnabled` is true
- All tab `labelKey` values exist in `messages/en.json` under `"tournamentNav"` namespace
- All tab paths are valid relative paths

### `src/components/nav/__tests__/navbar-integration.test.ts`
Source-file reading tests (pattern from `help-links.test.ts`):
- Dashboard layout (`src/app/(dashboard)/layout.tsx`) imports and renders Navbar with `variant="dashboard"`
- Public layout (`src/app/public/layout.tsx`) imports and renders Navbar with `variant="public"`
- Landing page (`src/app/page.tsx`) imports and renders Navbar with `variant="public"`
- Help layout (`src/app/help/layout.tsx`) imports and renders Navbar with `variant="public"`
- Root layout (`src/app/layout.tsx`) does NOT contain LanguageSwitcher (moved to navbar)
- Navbar component source contains `print:hidden` for print-friendly behavior
- Navbar source contains `auth()` call for session detection
- All pages that had Help links now either still have them or delegate to navbar

### `src/i18n/__tests__/translations.test.ts` (update existing)
- Existing i18n completeness tests will automatically catch missing `nav.*` and `tournamentNav.*` keys if we add them to both en.json and de.json

---

## Verification
1. `npm test` — all new and existing tests pass
2. `npm run build` — no build errors
3. `npm run dev` — verify:
   - Landing page shows public navbar with Logo, Help, DE|EN, Login
   - Login works, redirects to /tournaments with dashboard navbar
   - Dashboard navbar: Logo, Tournaments (active), Rating Lists, Help, DE|EN, User dropdown
   - User dropdown shows name, role badge, Help, Sign Out
   - Sign Out works
   - Navigate to a tournament → TournamentNav tabs appear (Overview, Players, Pairings, etc.)
   - Each tab highlights correctly on navigation
   - Resize to mobile → hamburger appears, sheet opens with all links
   - Help pages accessible from navbar
   - Language switcher works from navbar position
   - Print view hides navbar
4. `npm run lint` — no lint errors
