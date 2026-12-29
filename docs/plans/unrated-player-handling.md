# Unrated Player Handling

> **Status: DRAFT — not yet implemented**

## Why

Today the pairing **preflight blocks round generation** if any player has rating 0 for the configured `sortingDisplay` (`src/lib/pairing/preflight-validation.ts:18-39`). Commit `fc9f8390` softened the *snapshot* side (Start rating can now be set once while still 0/NULL) but the underlying policy is still hardcoded: "all players must have a rating > 0". An arbiter has asked for two alternatives — sort unrated to the end, or assign a uniform pseudo-rating. Both are arbiter-legal under FIDE but only if pre-declared.

**FIDE prescribes three legal paths:**

- **P1 ESTIMATE_REQUIRED** — arbiter sets a per-player Start rating before R1 (C.04.2 §2.1, "estimate as accurately as possible"). This is today's behaviour.
- **P2 SORT_TO_END** — treat rating 0 as the lowest plausible estimate; ratings-based tie-breaks **must be dropped** (C.07 Art. 10).
- **P3 BLANKET_DEFAULT(value)** — arbiter declares a default (e.g. 800/1200/1400); tie-breaks may stay, but the rule must be in the tournament regulations.

We expose all three as a per-tournament policy; default stays P1 so existing tournaments don't change behaviour.

### Sources

- [FIDE Handbook C.04.2 — General handling rules for Swiss Tournaments (effective 1 Feb 2026)](https://handbook.fide.com/chapter/GeneralHandlingRulesForSwissTournaments202602)
- [FIDE Handbook C.07 — Play-Off and Tie-Break Regulations](https://handbook.fide.com/chapter/TieBreakRegulations082024)
- [FIDE Handbook C.04.1 — Basic rules for Swiss Systems (effective 1 Feb 2026)](https://handbook.fide.com/chapter/C0401202507)
- [DSB Wertungsordnung §3.4 — Spieler ohne Wertungszahl](https://www.schachbund.de/wertungsordnung-3-berechnungsregeln-des-dwz-wertungssystems/articles/wertungsordnung-34-spieler-ohne-wertungszahl.html)

## Out of scope

- DSB §3.4 post-tournament `Rn` calculation for newly-rated players (separate plan).
- Estimating FIDE rating from foreign-federation IDs (`docs/plans/smarter-dwz-sync.md`).
- Cleanup of the legacy unused `Tournament.ratingMinForRtg0` field (follow-up).

## Schema

```prisma
model Tournament {
  // ...existing fields...
  unratedHandling      UnratedHandling @default(ESTIMATE_REQUIRED)
  unratedDefaultRating Int?            // used only when unratedHandling = BLANKET_DEFAULT
}

enum UnratedHandling {
  ESTIMATE_REQUIRED
  SORT_TO_END
  BLANKET_DEFAULT
}
```

**Migration impact:** single `ADD COLUMN ... DEFAULT 'ESTIMATE_REQUIRED'` (cheap on PG 16, no table rewrite). Existing tournaments default to today's behaviour. Rollback = drop column. No data backfill required. No locks beyond the metadata lock.

## Code surfaces (file:line refs from current `master`)

| # | Surface | File | Today | Change |
|---|---|---|---|---|
| 1 | Preflight | `src/lib/pairing/preflight-validation.ts:18-39` | Always blocks if any rating ≤ 0 | Branch on `unratedHandling`: ESTIMATE → block; SORT_TO_END → warn; BLANKET_DEFAULT → pass |
| 2 | Pairing-input converter | `src/lib/pairing/converter.ts` (~30-49) | Passes `effectiveRating` (0 if unrated) | When `BLANKET_DEFAULT`, substitute 0 → `unratedDefaultRating` at the boundary; never write back to `Player` |
| 3 | TRF writer | `src/lib/pairing/trf-writer.ts:131` | Passes rating as-is | No change (TRF format accepts 0) |
| 4 | Player sort | `src/lib/player-sorting.ts:13-29` | rating 0 → bottom | No change — already matches P2 |
| 5 | KO seeding | `src/lib/knockout/seeding.ts:7-9` | Descending sort; 0 → bottom | Substitute 0 → default under P3, otherwise unchanged |
| 6 | RR resort | `src/app/api/tournaments/[id]/players/resort/route.ts:75-80` | Uses `getSortKey` | Substitute under P3 before sort |
| 7 | Tiebreak — performance | `src/lib/tiebreak/performance.ts:9-36` | Sums opponent `effectiveRating` (0 silently) | If any opponent unrated AND `unratedHandling != BLANKET_DEFAULT`, return `null` (drop). Otherwise substitute under P3. |
| 8 | Tiebreak — RSO / ARO | `src/lib/tiebreak/simple.ts:48-79` | Sums/averages 0 silently | Same drop/substitute logic |
| 9 | Tiebreak calculator | `src/lib/tiebreak/calculator.ts:107-212` | Always computes all configured TBs | When ratings-based TB returns `null`, surface as `—` in the row + emit a tournament-level banner once |
| 10 | Team avg rating | `src/lib/tiebreak/team-calculator.ts:46-61` | Avg of `effectiveRating` | Substitute under P3 (display only); under P1/P2 keep current behaviour (member-level handling) |
| 11 | Tournament setup form | `src/components/tournament/...` | No field | New "Behandlung von Spielern ohne Wertungszahl" radio group + conditional default-value input |
| 12 | Standings UI (dashboard + public + kiosk) | `src/components/reports/*`, `src/components/kiosk/*` | No banner | Banner: "Wertungsbasierte Feinwertungen ausgeschlossen — Teilnehmer ohne Wertungszahl im Feld" (P2 only) |
| 13 | Reports / regulations export | `src/lib/reports/*`, `src/lib/export/*` | No mention | Add `unratedHandling` line + default value to the tournament-regulations block |
| 14 | i18n keys | `messages/{de,en}.json` | — | `unratedHandling.*`, `preflightUnratedSortedToEnd`, `preflightUnratedUsesBlanketDefault`, `tiebreakDroppedUnratedPresent`, `reports.unratedHandlingNote` |

`effectiveRating` (`src/lib/pairing/rating-snapshot.ts:22-31`) keeps its current contract — it returns the raw signal (0 means unrated). All policy lives in the callers.

## Tournament-type sweep (all seven)

| Type | Affected | Notes |
|---|---|---|
| `SWISS` | yes | Primary case |
| `ROUND_ROBIN` | yes | Affects seeding/colour balance, not preflight |
| `WAM` | yes | Per-group, same as SWISS |
| `KNOCKOUT` (SE + DE, both grand-final modes) | yes | 3 live configs to validate per CLAUDE.md |
| `SWISS_TEAM` | yes | Member-level policy; team-avg-rating display affected |
| `RR_TEAM` | yes | Same as `SWISS_TEAM`; board order stays DSB-binding (no auto-reorder) |
| `KNOCKOUT_TEAM` (SE only) | yes | Team-avg-rating for bracket seeding |

## TDD plan

Failing tests first, then implementation:

1. `src/lib/pairing/__tests__/preflight-validation.test.ts` — three cases, one per policy.
2. `src/lib/pairing/__tests__/converter.test.ts` — `BLANKET_DEFAULT` substitutes at the boundary, never mutates `Player`.
3. `src/lib/tiebreak/__tests__/performance.test.ts` — auto-drops under P1/P2 if any unrated opponent; substitutes under P3.
4. `src/lib/tiebreak/__tests__/simple.test.ts` — RSO/ARO same.
5. `src/lib/knockout/__tests__/seeding.test.ts` — substitution before sort under P3.
6. `src/lib/tiebreak/__tests__/team-calculator.test.ts` — team average reflects policy.
7. `e2e/tests/api/unrated-handling.spec.ts` — 3 tournaments × 3 policies × generate R1, then standings.

Fixtures (per repo fixture convention):

- `__tests__/fixtures/real/swiss-manager/unrated-mixed/` (download + `expectations.json`)
- `__tests__/fixtures/real/chess-results/unrated-mixed/`
- `__tests__/fixtures/crafted/all-unrated/`, `one-unrated/`, `two-unrated-meet/`

## UI/UX QA

Per CLAUDE.md harness — `docs/qa/unrated-player-handling.md`:

- Matrix cells: roles (anonymous, PLAYER, ARBITER-owner, ARBITER-non-owner, ADMIN, SUPER_ADMIN) × pages (tournament-setup, players-page, pairings, standings, public-standings, kiosk-standings) × viewports (375/768/1280) × locales (DE/EN).
- axe-core zero WCAG 2 AA violations.
- Playwright snapshots per cell.
- i18n parity vitest for new keys.
- Heuristic sweep including the new banner (mobile overflow, `motion-reduce`, focus-visible).

## Phased rollout

- **Phase 1** (this plan): schema migration + policy enum + preflight branching + tiebreak drop/substitute + setup UI + standings banner + reports note.
- **Phase 2** (follow-up): tournament-regulations text in TRF + DWZ-XML exports.
- **Phase 3** (follow-up): post-tournament DWZ `Rn` calculation per DSB Wertungsordnung §3.4 (Zusatzstufen) — separate plan.

## Open questions

1. **Default policy** — keep `ESTIMATE_REQUIRED` (no behavioural change) or switch to `SORT_TO_END` (FIDE-default-compliant for compliance-by-default)? Suggest keeping `ESTIMATE_REQUIRED` and surfacing a one-time banner in tournament setup if any player is unrated, so the arbiter has to consciously pick a policy before R1.
2. **Per-field default for P3** — DWZ vs Elo can have different sensible defaults (DSB floor ~700–800, FIDE minimum 1400). Single value driven by `sortingDisplay` is simpler; per-field is more correct. Suggest single value for v1.
3. **Suggested values in UI** — preset chips for 800 (DSB adult floor), 1200 (FIDE junior estimate), 1400 (FIDE minimum). Suggest yes.
