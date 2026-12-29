# Add UX help text for unexplained technical terms in tournament settings

## Context

The user reported that "Vereinsschutz" (club protection) has no explanation in the UI and asked for a broader sweep of technical chess/pairing terms that need clarification. The app is used by chess organizers, but even experienced arbiters don't recognize every FIDE term — and the enum options in several selects are cryptic (e.g. `INT_THEN_NAT_RATING`, `GAME_POINTS_1_HALF_0`). An audit of `src/components/tournament/tournament-form.tsx` + `tiebreak-config.tsx` shows 25% of fields had help text and 75% didn't; the gaps cluster on technical chess concepts.

**Pattern already in use:** inline `<p className="text-xs text-muted-foreground">{t("xxxHelp")}</p>` below the field. No Tooltip component exists in the UI library — keeping this pattern for consistency. Translation key conventions: `...Help` > `...Note` > `...Hint`. Using `...Help` going forward.

## Scope

Fix fields where a non-obvious technical term is exposed without any clarification, on the tabs the user is most likely to visit. Two tabs, one tiebreak tab — all changes additive (new translation key + one `<p>`), no logic or schema changes.

### tournament-form.tsx

**"Sonstiges" / Other tab (Paarungssteuerung section):**
| Field | Action |
|---|---|
| `clubProtection` (Vereinsschutz) | Add `clubProtectionHelp` |
| `initialColor` (Anfangsfarbe) | Add `initialColorHelp` |
| `pairingEngine` | Add `pairingEngineHelp` (engine-choice guidance); keep `javafoNote` but only show when JaVaFo is selected |
| `colorForHome` | Add `colorForHomeHelp` |
| `pairingsAccordingTo` | Add `pairingsAccordingToHelp` |
| `sortingDisplay` | Add `sortingDisplayHelp` |
| `pointsForBye` | Add `pointsForByeHelp` |

**"Allgemein" / General tab:**
| Field | Action |
|---|---|
| `timeControlType` | Add `timeControlTypeHelp` |
| `rrMode` | Add `rrModeHelp` |

### tiebreak-config.tsx

| Item | Action |
|---|---|
| Buchholz `cutBest` / `cutWorst` / `unplayedAs` params | Add inline help `<p>` under each input |
| Tiebreak type list (Available + Active panels) | Show one-line description under each tiebreak name, sourced from new `tiebreak.descriptions.<TYPE>` subobject |

### Out of scope (with reason)

- Arbiter/director role fields — free-text name fields whose labels describe the role sufficiently.
- `ratedFide` / `ratedNational` booleans — self-evident to the target audience.
- Registration / self-service tab — already well-covered.
- Categories/Prizes/Schedule tabs — data entry, no cryptic enums.
- Adding a generic `Tooltip` component — new infra; inline pattern is sufficient.

## Critical files

- `src/components/tournament/tournament-form.tsx` — add help `<p>` on 9 fields; wrap `clubProtection` in `space-y-2` so the checkbox + help align
- `src/components/tournament/tiebreak-config.tsx` — add help `<p>` under 3 Buchholz inputs; add description line under tiebreak name in Available + Active panels
- `messages/de.json` — 9 tournament help keys + 3 tiebreak help keys + `tiebreak.descriptions` (18 entries)
- `messages/en.json` — same set in English
- **Reference:** `src/lib/tiebreak/registry.ts` — canonical semantics for tiebreak types

## Verification

1. `npm run dev` → open a Swiss tournament's settings.
2. **Other tab → Paarungssteuerung**: confirm help text under `clubProtection`, `initialColor`, `pairingEngine`, `colorForHome`, `pairingsAccordingTo`, `sortingDisplay`, `pointsForBye`.
3. **General tab**: confirm help text under `timeControlType` and (for RR tournaments) `rrMode`.
4. **Tiebreaks tab**: Available panel shows name + description per tiebreak. Add a Buchholz tiebreak → three parameter inputs have help text.
5. Switch language EN ↔ DE → every string renders correctly.
6. `npm run lint` passes (no new errors from edited files).
7. `npx vitest run src/i18n src/lib/tiebreak src/lib/pairing` passes.
