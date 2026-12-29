# Plan: Bilingual Help Page (DE/EN)

## Context
OpenPairing2 needs a comprehensive help section documenting all features in both German and English. Two audience groups: (1) players/parents/trainers, (2) arbiters. i18n (next-intl) is being set up separately — this page uses hardcoded bilingual content, no i18n dependency.

## Approach
Create a static `/help` route with top-level **Tabs** for language switching (Deutsch / English). Each language tab contains two audience sections rendered as Cards with anchor-linked TOC. All content in a separate `content.ts` file for cleanliness.

## New Files

### 1. `src/app/help/layout.tsx`
- Server component with `metadata` (title: "Help / Hilfe - OpenPairing2")
- Minimal wrapper: `max-w-4xl mx-auto px-4 py-8`

### 2. `src/app/help/content.ts`
- Exports `contentDe` and `contentEn` objects, each with:
  - `playerSection` — features for players/parents/trainers
  - `arbiterSection` — deep dive for arbiters
- Type: `{ id, title, icon, items: { title, content, badges? }[] }`

### 3. `src/app/help/page.tsx`
- `"use client"` (Tabs require it)
- Uses: `Tabs/TabsList/TabsTrigger/TabsContent`, `Card`, `Badge`, `Separator`
- Structure:
  ```
  Header (h1 + subtitle)
  Tabs (de / en)
    TabsContent (de)
      TOC (anchor links)
      Section: Fur Spieler, Eltern & Trainer (7 cards)
      Section: Fur Schiedsrichter (14 cards)
    TabsContent (en)
      TOC (anchor links)
      Section: For Players, Parents & Trainers (7 cards)
      Section: For Arbiters (14 cards)
  ```

## Content Outline

### Players/Parents/Trainers Section (7 topics)
1. **Public Tournament View** — Live standings, pairings, crosstable, player list via public URL
2. **Online Registration** — Self-register for open tournaments
3. **Player Portal** — Magic link access, personal schedule, results
4. **Check-In** — QR code venue check-in
5. **Result Submission** — Submit/confirm/dispute results (3 modes explained)
6. **Standings & Tiebreaks** — How rankings work, common tiebreaks explained simply
7. **Crosstable** — Reading the crosstable

### Arbiter Section (14 topics)
1. **Tournament Creation** — Types (Swiss, Round Robin, Swiss Team, RR Team, WAM), time controls, settings
2. **Player Management** — Manual add, bulk import, portal64 DSB lookup, rating list search, resort/renumber
3. **Rating Lists** — FIDE Standard/Rapid/Blitz, National import
4. **Pairing Engines** — bbpPairings (FIDE Dutch), JaVaFo
5. **Tiebreak Systems** — 25+ individual + 5 team tiebreaks, configuration
6. **Round Management** — Generate, enter results, complete/reopen, regenerate, exclusions, scheduling
7. **Result Entry Modes** — Arbiter Approve, Both Confirm, Direct Submit
8. **Team Tournaments** — Team management, board order, board pairings, team standings
9. **Categories & Prizes** — Age/Age Min/Rating categories, prize configuration
10. **Registration Management** — Approve/reject, bulk actions
11. **Publishing** — Public slug, publish toggle, visibility
12. **Reports & Exports** — Crosstable, statistics, custom layouts, Excel
13. **DWZ & TRF Export** — DeWIS XML for DSB, TRF for FIDE
14. **Backup & Utilities** — Backup, duplicate, convert type, split tournament

## UI Components Used (all existing)
- `Tabs`, `TabsList`, `TabsTrigger`, `TabsContent` — language switch
- `Card`, `CardHeader`, `CardTitle`, `CardContent` — feature topics
- `Badge` — tag features (Swiss, Team, FIDE, etc.)
- `Separator` — section dividers

## Verification
- `npm run build` passes
- Visit `/help` — both language tabs render, all anchor links scroll correctly
- Mobile responsive check at 375px width
