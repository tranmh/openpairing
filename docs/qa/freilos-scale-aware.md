# QA matrix — Scale-aware Freilos (bye) points hint

Tracks manual verification for the scale-aware bye-points hint added to the
tournament create/edit form. The bug: the `Freilos` field (`pointsForBye` /
`pointsForRequestedBye`) is a 0–1 bucket (full / half / zero bye) stored as a
`GameResult`, but the standings points scale with the `Partiepunkte`
(`pairingsAccordingTo`) system — so a full bye is worth **3** under 3/1/0 even
though the field shows `1`. The fix shows the **effective awarded points**
beneath each field, reactive to the scoring system and tournament type.

Helper: `effectiveByePoints()` in `src/lib/pairing/converter.ts`.
UI: `byeHint()` in `src/components/tournament/tournament-form.tsx`.

## Surface

- **S1** Tournament edit form → **Sonstiges / Other** tab → **Rated / Points**
  section → effective-points hint under `Punkte für Freilos` and
  `Punkte für angemeldetes Freilos`.

## Roles

The tournament create/edit form is reachable only by manage-capable roles
(`canManageTournaments`). Other roles are excluded with reason:

- **ARBITER-own** — owner of the tournament. ✅ in scope
- **ADMIN** — ✅ in scope
- **SUPER_ADMIN** — ✅ in scope
- **ARBITER-other** — non-owner: blocked by `requireTournamentAccess` (403 /
  redirect). Excluded — cannot reach the form.
- **PLAYER / PLAYER-claimed / anonymous (VIEWER)** — no tournament-management
  capability; dashboard route redirects. Excluded — cannot reach the form.

## Viewports

- 375 px (mobile) — the `bg-grid-3` Rated/Points row reflows; confirm the hint
  wraps under its input and does not overflow.
- 768 px (tablet)
- 1280 px (desktop)

## Locales

- `de` (default) — numbers render with comma decimals (`0,5`).
- `en` — numbers render with point decimals (`0.5`).

## Behaviour matrix

The hint depends on `(tournament type × pairingsAccordingTo × bye value)`.

### Individual types (SWISS, ROUND_ROBIN, WAM)

Hint = `byeEffectivePoints` → `effectiveByePoints(value, pairingsAccordingTo)`.

| pairingsAccordingTo | bye value | Expected hint points |
|---------------------|-----------|----------------------|
| GAME_POINTS_1_HALF_0 | 1.0 | 1 |
| GAME_POINTS_1_HALF_0 | 0.5 | 0,5 / 0.5 |
| GAME_POINTS_1_HALF_0 | 0   | 0 |
| MATCH_POINTS_2_1_0   | 1.0 | 2 |
| MATCH_POINTS_2_1_0   | 0.5 | 1 |
| GAME_POINTS_3_1_0    | 1.0 | 3 |
| GAME_POINTS_3_1_0    | 0.5 | 1 |
| GAME_POINTS_3_1_0    | 0   | 0 |

This is the reported case: 3/1/0 + full Freilos → **3 points** (matches the
"Muster, Max gets 3" observation), and the hint now explains it.

### Team types (SWISS_TEAM, RR_TEAM)

`pointsForBye` field hint = `byeEffectiveTeamPoints` → `value × boardCount`
board points (team match points for a bye come from the separate
`matchPointsForBye` setting, not on this form; see
`src/lib/tiebreak/team-context.ts`). The `pointsForRequestedBye` field shows no
effective-points hint (requested byes are not separately team-scored).

| boardCount | bye value | Expected board-points hint |
|------------|-----------|----------------------------|
| 4 | 1.0 | 4 |
| 4 | 0.5 | 2 |
| 8 | 1.0 | 8 |

### Knockout types (KNOCKOUT, KNOCKOUT_TEAM)

No effective-points hint on either field — knockout byes are advancement, not
scored points. Confirm the hint is **absent** and the static help text remains.

## Checklist (per role × viewport × locale)

For each manage-capable role, at 375 / 768 / 1280 px, in `de` and `en`:

- [ ] Individual + 3/1/0 + full bye → hint reads "…3 Punkte…" / "…3 points…".
- [ ] Switching `Paarung nach` between 1/½/0 ↔ 2/1/0 ↔ 3/1/0 updates the hint
      live (no save/reload needed).
- [ ] Editing the bye value (1 → 0.5 → 0) updates the hint live.
- [ ] Team type shows board-scaled hint on `Punkte für Freilos`; none on the
      requested-bye field.
- [ ] Knockout type shows no effective-points hint on either field.
- [ ] Empty / non-numeric bye field → no hint rendered (no `NaN`).
- [ ] Mobile (375 px): hint wraps cleanly under the input, no horizontal scroll.

## a11y

- [ ] Hint is wrapped in `aria-live="polite"` so screen readers announce the
      updated effective points when the scoring system or value changes.
- [ ] `@axe-core/playwright`: zero WCAG 2 A/AA violations on the Other tab with
      the hint visible.
- [ ] Contrast: hint uses `--bg-accent` (`#2e5a3a`) on the form background —
      confirm ≥ 4.5:1 (dark green on light field; passes).

## i18n

- [ ] `byeEffectivePoints` and `byeEffectiveTeamPoints` present in both
      `messages/de.json` and `messages/en.json` (key-parity vitest green).
- [ ] ICU `{points, number}` renders locale-correct decimals (de `0,5`, en `0.5`).
