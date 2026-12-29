# Plan: Printer-Friendly and Mobile-Friendly Pages

## Context
Arbiter/dashboard pages and public pages print everything (navigation, buttons, toolbars) and tables aren't mobile-optimized. The `/reports` page already has good print CSS, but all other pages lack print/mobile treatment.

## Strategy
1. Add global print styles to `globals.css` (affects all pages at once)
2. Use Tailwind `print:hidden` on interactive elements (toolbars, nav, buttons)
3. Use `overflow-x-auto` on all table containers for mobile
4. Hide less-important table columns on small screens with `hidden sm:table-cell`
5. Add `flex-wrap` to tab/button rows for mobile

---

## Changes

### 1. Global print styles — `src/app/globals.css`
Add `@media print` block at end:
- Hide `.no-print`, Toaster
- Force `body { background: white; color: black; font-size: 11pt }`
- `@page { margin: 12mm 15mm; size: A4; }`
- Table: `border-collapse`, `9pt`, borders on th/td, `#eee` header bg
- `tr { page-break-inside: avoid }`
- Links: black, no underline
- Remove border-radius and shadows

### 2. Root layout — `src/app/layout.tsx`
- Add `print:hidden` to the LanguageSwitcher wrapper div (line 54)

### 3. Public layout — `src/app/public/tournaments/[slugOrId]/layout.tsx`
- Wrap `<PublicNav>` in `<div className="print:hidden">`
- Add `print:hidden` to `<footer>`
- Add `print:max-w-none print:px-0 print:py-0` to `<main>`
- Add print-only tournament header: `<div className="hidden print:block mb-4">` with tournament name

### 4. PublicNav mobile — `src/components/public/public-nav.tsx`
- Add `flex-wrap` to `<nav className="flex gap-1">` → `flex flex-wrap gap-1`
- Reduce tab padding on small screens: `px-2 py-2 sm:px-4` (was `px-4 py-2`)

### 5. Public standings — `src/app/public/tournaments/[slugOrId]/page.tsx`
- RoundSelector: wrap in `<div className="print:hidden">`
- Table wrappers: add `overflow-x-auto` to `<div className="rounded-md border">`
- Name cells: add `whitespace-nowrap`

### 6. Public players — `src/app/public/tournaments/[slugOrId]/players/page.tsx`
- Table wrapper: add `overflow-x-auto`
- Hide on mobile: Title column (`hidden sm:table-cell`), Fed column (`hidden sm:table-cell`), Club column (`hidden md:table-cell`)

### 7. Public pairings — `src/app/public/tournaments/[slugOrId]/pairings/page.tsx`
- Round selector div: add `print:hidden`
- Table wrapper: add `overflow-x-auto`
- Player name cells: add `whitespace-nowrap`

### 8. Public crosstable — `src/app/public/tournaments/[slugOrId]/crosstable/page.tsx`
- Add `print:text-[7pt]` to table element for compact print
- Add inline `<style>` for landscape print: `@media print { @page { size: A4 landscape; } }`

### 9. Registration form mobile — `src/components/public/registration-form.tsx`
- All 4 instances of `grid grid-cols-2 gap-4` → `grid grid-cols-1 sm:grid-cols-2 gap-4` (lines 110, 139, 158, 169)

### 10. Dashboard standings — `src/app/(dashboard)/tournaments/[id]/standings/page.tsx`
- "Back to tournament" link: add `print:hidden`
- RoundSelector: wrap in `<div className="print:hidden">`
- Category tabs: wrap in `<div className="print:hidden">`
- All table wrappers: add `overflow-x-auto`
- Name cells: add `whitespace-nowrap`

### 11. Dashboard players — `src/components/tournament/player-table.tsx`
- Toolbar div: add `print:hidden`
- Actions column cells: add `print:hidden`
- Toolbar: add `flex-col sm:flex-row` and `flex-wrap` for mobile
- Table wrapper: verify has `overflow-x-auto`

### 12. Dashboard pairings — `src/components/pairing/pairings-view.tsx` + `team-pairings-view.tsx`
- Toolbar/action buttons: add `print:hidden`
- Button containers: add `flex-wrap`
- Table wrappers: add `overflow-x-auto`

### 13. Dashboard registrations — `src/components/tournament/registration-table.tsx`
- Filter tabs: add `print:hidden`
- Bulk actions: add `print:hidden`
- Actions column: add `print:hidden`
- Table wrapper: add `overflow-x-auto`
- Hide Email/Date columns on mobile: `hidden md:table-cell`

### 14. Dashboard check-in — `src/components/tournament/check-in-dashboard.tsx`
- Summary/action buttons: add `print:hidden`
- Action column: add `print:hidden`
- Table wrapper: add `overflow-x-auto`
- Hide Email column on mobile: `hidden md:table-cell`

### 15. Dashboard results — `src/components/tournament/result-submissions-table.tsx`
- Filter buttons: add `print:hidden`
- Actions column: add `print:hidden`
- Table wrapper: add `overflow-x-auto`
- Hide some columns on mobile: `hidden md:table-cell`

---

## Tests

### E2E Playwright Browser Tests — `e2e/tests/ui/print-mobile.spec.ts`

New test file using the `ui` Playwright project (Chromium browser). Uses the existing API driver fixture to create a tournament with data, publishes it, then navigates to pages in the browser for DOM assertions.

**Test setup (beforeAll):**
- Create a Swiss tournament via API driver
- Add 8 players
- Generate and complete 2 rounds
- Publish the tournament
- Store the public slug/URL

**Print tests (`test.describe("Print friendly")`):**

1. **`public standings: nav, footer, round selector hidden in print`**
   - Navigate to `/public/tournaments/{slug}`
   - `page.emulateMedia({ media: "print" })`
   - Assert PublicNav wrapper has `print:hidden` → `await expect(page.locator('[data-testid="public-nav"]')).toBeHidden()`
   - Assert footer has `print:hidden` → `await expect(page.locator('footer')).toBeHidden()`
   - Assert round selector hidden → `await expect(page.locator('[data-testid="round-selector"]')).toBeHidden()`
   - Assert standings table is still visible → `await expect(page.locator('table')).toBeVisible()`

2. **`public players: table visible, nav hidden in print`**
   - Navigate to `/public/tournaments/{slug}/players`
   - Emulate print
   - Assert nav hidden, table visible
   - Assert all columns visible in print (Title, Fed, Club NOT hidden — only hidden on mobile, not print)

3. **`public pairings: round selector hidden, table visible in print`**
   - Navigate to `/public/tournaments/{slug}/pairings`
   - Emulate print
   - Assert round selector hidden, table visible

4. **`public crosstable: prints in landscape with small font`**
   - Navigate to `/public/tournaments/{slug}/crosstable`
   - Assert `<style>` tag contains `size: A4 landscape`
   - Assert table has class containing `print:text-`

5. **`global print styles: body has correct print rules`**
   - Navigate to any public page
   - Emulate print
   - Assert `document.body` computed style: `background-color` is white, `color` is black
   - Assert table `border-collapse` is `collapse`
   - Assert `th` has `background-color: #eee` (with print-color-adjust)

6. **`language switcher hidden in print`**
   - Navigate to any page
   - Emulate print
   - Assert the fixed language switcher div is hidden

**Mobile tests (`test.describe("Mobile friendly")`):**

Use `page.setViewportSize({ width: 375, height: 667 })` (iPhone SE size).

7. **`public nav tabs wrap on mobile`**
   - Navigate to public tournament page at 375px width
   - Assert nav element has CSS `flex-wrap: wrap`
   - Assert tabs are not overflowing the viewport (nav scrollWidth <= nav clientWidth)

8. **`public standings table scrolls horizontally on mobile`**
   - Navigate to standings at 375px
   - Assert table wrapper has `overflow-x: auto` computed style
   - Assert table is wider than viewport (scrollWidth > clientWidth) for tournaments with many tiebreaks

9. **`public players: secondary columns hidden on mobile`**
   - Navigate to players at 375px
   - Assert Title column cells are not visible (hidden sm:table-cell)
   - Assert Fed column cells are not visible
   - Assert Club column cells are not visible
   - Assert Name and SNo columns ARE visible

10. **`public players: secondary columns visible on tablet`**
    - Navigate to players at 768px (md breakpoint)
    - Assert all columns visible including Club

11. **`public pairings: usable on mobile (simple 4-col table)`**
    - Navigate to pairings at 375px
    - Assert table is visible and not overflowing excessively
    - Assert player names are visible

12. **`registration form fields stack on mobile`**
    - Navigate to register page at 375px
    - Assert form grid containers use single-column layout
    - Check computed `grid-template-columns` equals `1fr` (not `1fr 1fr`)

13. **`registration form fields side-by-side on desktop`**
    - Navigate to register page at 1024px
    - Assert form grid containers use 2-column layout
    - Check computed `grid-template-columns` matches two-column pattern

14. **`public crosstable scrolls horizontally on mobile`**
    - Navigate to crosstable at 375px
    - Assert table wrapper has `overflow-x: auto`
    - Assert table scrollWidth > clientWidth

**Edge case tests:**

15. **`empty tournament: standings page shows message, no broken layout`**
    - Create tournament with no rounds completed, publish it
    - Navigate to standings at 375px → assert "No completed rounds" message is visible
    - Emulate print → assert clean output

16. **`tournament with many tiebreaks: table handles wide content`**
    - Create tournament with 5+ tiebreaks configured
    - Complete rounds, publish
    - Navigate to standings at 375px → assert horizontal scroll works
    - Emulate print → assert table still readable

17. **`team tournament: standings and pairings render correctly on mobile`**
    - Create team tournament, complete round, publish
    - Navigate to standings at 375px → assert table scrollable
    - Navigate to pairings → assert match headers and board tables display

18. **`print: dark mode does not affect print output`**
    - Navigate to public page
    - Add `.dark` class to HTML element via JS
    - Emulate print
    - Assert body background is still white, text is black

### Data-testid Attributes Needed

To make tests reliable, add `data-testid` attributes to key elements:
- `data-testid="public-nav"` on `<div className="print:hidden">` wrapping PublicNav
- `data-testid="round-selector"` on round selector wrapper divs
- `data-testid="print-header"` on print-only tournament header
- `data-testid="standings-table"` on standings table wrapper
- `data-testid="players-table"` on players table wrapper
- `data-testid="pairings-table"` on pairings table wrapper

---

## Verification
1. `npm run build` — ensure no build errors
2. `npx playwright test --project=ui e2e/tests/ui/print-mobile.spec.ts` — run the new tests
3. Manual: Open each public page in browser → Ctrl+P → verify clean print preview
4. Manual: Resize browser to ~375px width → verify all pages are usable
5. Manual: Test crosstable prints in landscape
