# Unofficial DWZ — live per-round rating preview

## Context

Players entering DSB-rated events care intensely about how their DWZ moves. The official DWZ is only published weeks later when the DSB evaluates the tournament. The user wants every player to see — live, after every round — how their DWZ has shifted since round 1, faithful enough to the DSB *Wertungsordnung* to be trusted as a preview but clearly labelled "inoffiziell" so it's never confused with the official figure.

The codebase already has the inputs we need: `Player.ratingNational` (DWZ), `Player.dwzIndex` (number of evaluations N — imported from the `INDEX` column of `spieler.csv` in `src/lib/rating-lists/dwz-parser.ts:82`), `Player.birthDate`, and a per-round result iteration pattern in `src/lib/tiebreak/context.ts:29`. There's a generic ELO performance calculator in `src/lib/tiebreak/performance.ts` but no DWZ-specific delta logic and no `kFactor` use anywhere.

Decisions confirmed with the user:
- Surfaces: standings column, player detail page (round-by-round history), public spectator view with **per-player chart**.
- Fidelity: full DSB Wertungsordnung (E-coefficient with age-based J, youth acceleration, senior braking, forfeit exclusion, performance-rating bootstrap for unrated players).
- Always show the column when ≥1 player has a DWZ; show "—" for the rest.
- (Excel/PDF export was *not* selected this round — out of scope.)

---

## Architecture

### New module: `src/lib/dwz/`

```
src/lib/dwz/
  formulas.ts         # pure math: expectedScore, J, E0, accelerated/braked E, deltaR, performanceRating
  calculator.ts       # orchestrator: per-tournament, per-player, per-round snapshots
  types.ts            # DwzSnapshot, DwzHistoryRow, DwzCalcInput
  __tests__/
    formulas.test.ts
    calculator.test.ts
    fixtures/         # real DSB worked examples (see Verification)
```

Pure-function design mirrors `src/lib/tiebreak/` so it slots into the same pipeline.

### DSB formulas (Wertungsordnung §B)

```
We_i  = 1 / (1 + 10^((R_opp − R_player) / 200))                 # /200, not /400
W     = Σ score over evaluable games (forfeits/byes excluded)
We    = Σ We_i over the same games
n     = number of evaluable games this tournament
J     =  5  if age ≤ 20
        10  if 21 ≤ age ≤ 25
        15  if age ≥ 26
E0    = (R / 1000)^4 + J
E     = E0 with adjustments:
        • youth acceleration: age ≤ 20 ∧ R < 1300 ∧ W > We  →  E = max(5, E0 − N_old)
        • senior braking:     age ≥ 26 ∧ W < We             →  E = min(150, E0 + (We − W))
        • clamps: 5 ≤ E ≤ 150 (adults), 5 ≤ E ≤ 30 (≤20)
ΔR    = (800 / (E + n)) × (W − We)
R_new = round(R + ΔR)
N_new = N_old + n
```

For unrated players (`ratingNational = 0` or `dwzIndex = 0|null`):
- Compute **performance rating** R_p such that We(R_p) = W (binary search over [400, 2400], 10⁻³ tolerance).
- Show R_p as the new DWZ and Δ as `R_p − 0` (label "Erst-DWZ", first DWZ).
- If n < 5, show "—" with tooltip ("DSB requires ≥5 games to assign a first DWZ").

### Data flow per player, per round K

```
loadContext(tournamentId, upToRound=K)        # already exists in tiebreak/context.ts
  └─ for each player p:
       games = playerOpponents[p].filter(rounds 1..K, exclude forfeits/byes)
       snapshot = computeDwzAfter(player=p, games, opponents)
```

Snapshots for K = 1..currentCompletedRound build `DwzHistoryRow[]` for the chart.

### Schema

**No migration needed.** All inputs already exist on `Player`. We compute on the fly; no caching in DB (cheap — O(rounds × players) and runs only when the standings page loads).

### Integration points (file paths)

| Surface | File | Change |
|---|---|---|
| Standings calc | `src/lib/tiebreak/calculator.ts` | After existing tiebreak pass, attach `dwz?: DwzSnapshot` to each `StandingsRow` (call `src/lib/dwz/calculator.ts`). |
| Standings UI | `src/components/reports/standings-report.tsx` | New column key `dwzPreview` → renders `1750 → 1768 (+18)` with `(inoffiziell)` info-tooltip. |
| Standings types | `src/lib/tiebreak/types.ts` | Extend `StandingsRow` with `dwz?: DwzSnapshot`. |
| Public view | `src/app/public/tournaments/[slugOrId]/page.tsx` | Standings table inherits the column automatically. |
| Per-player chart (public) | `src/app/public/tournaments/[slugOrId]/players/[playerId]/page.tsx` (new) | Linked from each name in standings + `players/page.tsx`. |
| Per-player chart (dashboard) | `src/app/(dashboard)/tournaments/[id]/players/[playerId]/page.tsx` (new) | Same component, gated by `requireTournamentAccess()`. |
| Player chart component | `src/components/player/dwz-history-chart.tsx` (new) | Recharts line chart: x = round, y = DWZ; tooltip = ΔR per round. |
| API for chart | `src/app/api/tournaments/[id]/players/[playerId]/dwz-history/route.ts` (new) | Returns `DwzHistoryRow[]` (1..currentRound). |
| i18n | `src/i18n/messages/de.json`, `en.json` | "Inoffizielle DWZ" / "Unofficial DWZ", tooltip caveat, "Erst-DWZ" / "First DWZ", "Rundenverlauf" / "Round-by-round". |
| Help page | `src/app/help/content.ts` | Add "Wie wird die inoffizielle DWZ berechnet?" entry referencing DSB Wertungsordnung. |

### Tournament-type coverage (per scope-all-7-types rule)

| Type | Plays through? | How |
|---|---|---|
| SWISS, ROUND_ROBIN | ✅ | `playerOpponents` map already populated. |
| SWISS_TEAM, RR_TEAM | ✅ | `BoardPairing` rows expose per-player results; reuse the same map by switching context source to `team-context.ts`. Each board player gets an individual DWZ snapshot — DSB evaluates team events at the individual board level. |
| Forfeit / bye / not-played | excluded from W, We, n | per Wertungsordnung §B.1 |

For team events, the standings list shown today is a *team* table; we'll surface per-player DWZ on the **board listing / players page**, not the team standings, so as not to conflate metrics.

### Chart library

No chart lib is pinned today. Add **recharts** (~30 KB gz, already in the shadcn/ui ecosystem). One simple `<LineChart>` with round on x, DWZ on y, single line per player. Reused by both dashboard and public views.

---

## Implementation steps (TDD)

1. **Fixtures.** Pull 3–5 worked DSB examples (DeWIS public turnier evaluations — pick a recent past tournament where official ΔR is published per player). Commit JSONs under `src/lib/dwz/__tests__/fixtures/`. Each fixture has player rating/index/birthdate, list of (opponent rating, score, isForfeit), and the DSB-published R_new.
2. **Red — `formulas.test.ts`.** Tests for `expectedScore`, `developmentCoefficient` (each J branch + youth acc + senior brake + clamps), `deltaR`, `performanceRating`. Cover: forfeit exclusion, all-zero score, perfect score, unrated player, age boundaries (20/21, 25/26), R = 1299 vs 1300.
3. **Green — `formulas.ts`.** Implement the pure functions. No I/O.
4. **Red — `calculator.test.ts`.** Use the real-tournament fixtures: assert per-round snapshots match published DSB results (within ±1 due to rounding policy — DSB rounds half-to-even).
5. **Green — `calculator.ts`.** `computeDwzHistory(playerId, ctx) → DwzHistoryRow[]` and `computeDwzSnapshot(playerId, ctx, K) → DwzSnapshot`.
6. **Wire into standings.** Extend `StandingsRow`, populate from calculator, add UI column with i18n + tooltip.
7. **Per-player route + chart.** API returning history, recharts line chart, link from standings rows. Add to public + dashboard.
8. **Public view.** Inherit standings column; verify chart route is publicly accessible by `slugOrId`.
9. **Help page entry.** Short explainer + DSB link.
10. **Manual smoke test.** Create a 5-round Swiss with mixed-DWZ players, enter results, watch column + chart update each round.

---

## UX details

- Column header: **"DWZ-Vorschau"** (DE) / **"DWZ preview"** (EN). Header info-icon tooltip: "Inoffiziell. Endgültige DWZ wird durch die DSB-Auswertung bestimmt."
- Cell format: `{R_old} → {R_new} ({±ΔR})`. Color: green if ΔR > 0, red if < 0, gray if 0 / "—".
- Chart: line for the player with overlay-shaded zone for "below starting DWZ"; markers per round; tooltip shows opponent + result + ΔR for that round.
- Mobile: column collapses to a chip showing only ΔR; full breakdown in player detail page.

---

## Edge cases & risks

- **Rounding policy.** DSB uses commercial rounding for the published R_new but stores fractional internal values. Our preview rounds at the end of the tournament to match published values. Snapshots mid-tournament use unrounded math to avoid drift.
- **Half-point byes.** Wertungsordnung §B.1 excludes byes from evaluation; some clubs treat scheduled rest games differently — we follow DSB strictly.
- **Players using FIDE rating only.** `ratingNational = 0`, `dwzIndex = null`. We bootstrap with performance rating; fewer than 5 games → "—".
- **Live DWZ index drift.** N grows during the tournament. We store `n_so_far` in the snapshot so the next round's E uses the correct denominator.
- **Tournament has TPN-only players.** Same as unrated path.
- **Mid-round result corrections.** Snapshots are computed on read, so corrections automatically propagate — no cache invalidation.

---

## Verification

Pre-merge:
- `npx vitest run src/lib/dwz` — all unit + fixture tests green.
- `npx vitest run src/lib/tiebreak` — existing tiebreak tests still pass (no regression from `StandingsRow` extension).
- `npm run lint && npm run build`.
- Manual: seed a real DSB tournament (TRF + result list), confirm the per-player R_new matches DeWIS to within ±1.
- Manual: open public link in an incognito window, click a player, confirm the chart renders and updates after the next round is finalised.
- Manual: open in DE locale and EN locale, verify all labels translated.

Post-merge readiness:
- Help page entry visible at `/help`.
- Smoke a team event (`SWISS_TEAM`) — chart per board player, no chart on team standings table.

---

## Out of scope (call out for later)

- Excel / PDF export of the DWZ column (user did not select this option).
- Server-side caching of snapshots (cheap to compute; revisit if standings load > 200 ms on large events).
- Pushing the calculated R_new back into `Player.ratingNational` after tournament ends — DSB authoritative; we never overwrite.
- FIDE Elo preview — same architecture would work, but tracked separately.
