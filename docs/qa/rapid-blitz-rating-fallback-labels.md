# QA — Rapid/Blitz rating-fallback labels

Copy-level fix (arbiter report): a Rapid tournament's sorting labels read
"Int. Rapid-Elo dann Nat. Wertung", implying the DWZ is used when the Rapid
Elo is missing. The actual (intended, FIDE-practice) chain is **Rapid-/Blitz-Elo
→ Standard-Elo → DWZ** (`src/lib/rating-lists/fide-fallback.ts` +
`src/lib/player-sorting.ts`). Behavior is unchanged; labels/help/hints now
spell out the Standard-Elo step.

Automated gates: `npm run lint`, `npm test`
(`src/i18n/__tests__/sorting-display-fide-type-labels.test.ts` pins the new
wording and the presence of `tournament.rapidBlitzRatingChainHint` in all 31
locales).

## Test matrix

Verify at 375 / 768 / 1280 px, locales DE + EN (spot-check `ar` for RTL and
`zh`; the other locales carry the derived chain hint by key parity).

| Role × Page | Tournament edit → "Sonstiges" tab | New-tournament wizard | Public players page `/public/tournaments/[slug]/players` |
| --- | --- | --- | --- |
| Anonymous | [ ] redirect → `/login` | [ ] redirect → `/login` | [ ] header tooltip visible |
| PLAYER | [ ] no access | [ ] no access | [ ] header tooltip visible |
| ARBITER (own) | [ ] labels + hint | [ ] labels + hint | [ ] header tooltip visible |
| ARBITER (foreign, read-only) | [ ] labels render read-only | n/a | [ ] header tooltip visible |
| ADMIN / SUPER_ADMIN | [ ] labels + hint | [ ] labels + hint | [ ] header tooltip visible |

## Content checks

- [ ] Rapid tournament, sorting dropdown: "Int. dann Nat." option reads
      **"Int. Rapid-Elo, dann Standard-Elo, dann Nat. Wertung"** (DE) /
      "Int. Rapid Elo, then Standard Elo, then Nat. rating" (EN).
- [ ] Blitz tournament: same with Blitz-Elo.
- [ ] Standard tournament: options unchanged ("Int. Standard-Elo dann Nat. Wertung").
- [ ] "Internationale …", "Nur internationale …" and "Wertungsmaximum …"
      options carry "(sonst Standard-Elo)" / "(else Standard Elo)" for Rapid/Blitz.
- [ ] Rapid/Blitz + int-first sorting selected: chain hint
      (`rapidBlitzRatingChainHint`) shows below the select — form **and** wizard.
- [ ] Rapid/Blitz + national-first sorting: the recommendation hint
      (`rapidBlitzSortingHint`) still shows instead (regression check).
- [ ] Standard time control: no hint below the select.
- [ ] `sortingDisplayHelp` tooltip mentions the Rapid/Blitz → Standard-Elo fallback.
- [ ] Public players page of a Rapid tournament: hovering the
      "Wtg Int (Rapid)" column header shows the fallback-chain tooltip;
      Standard/non-FIDE tournaments have no tooltip there.

## Accessibility

- [ ] Hint `<small>` keeps `aria-live="polite"` and AA contrast (accent on background).
- [ ] Header tooltip is a `title` attribute on the `<th>` (same pattern as the
      rating-preview column) — no keyboard trap, no axe A/AA violations on the
      players page.

## i18n

- [ ] `npx vitest run src/i18n` — parity + label pins pass (31 locales).
- [ ] `rapidBlitzRatingChainHint` is each locale's own chain sentence derived
      from its `rapidBlitzSortingHint` (no `{option}` placeholder).
- [ ] All 31 locales spell the fallback in the `sortingDisplay.*` labels:
      `de`/`en` in words ("…, dann Standard-Elo, …" / "…, then Standard
      Elo, …"), the other 29 with the locale's own Standard term spliced
      into the Rapid/Blitz branches ("Rapide → Standard"), and their
      `sortingDisplayHelp` extended with the locale's chain sentence.
