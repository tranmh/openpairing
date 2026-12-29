# FIDE endorsement — closing the three gaps (FIDE Mode, FPC, RTG)

> **Status: IN PROGRESS** — first implementation iteration of all three
> workstreams shipped 2026-07-29 (see per-section status). Target: FE-1 application in
> 2027 at the latest (endorsements run per 4-year cycle, currently 2025–2028;
> none are granted in the final cycle year, and the application must reach
> FIDE ≥ 4 months before the congress that ratifies it).

## Context

FIDE endorses pairing programs per cycle. The gap analysis against the
current codebase:

| Requirement | State |
|---|---|
| TRF16 report generation | ✅ done — `src/lib/export/trf-export.ts` (ASCII folding for the rating server, federation validation, real SwissChess fixtures in `src/lib/trf/__tests__/fixtures/real/`) |
| Dutch (C.04) reproduction vs JaVaFo | 🟡 harness exists (`swiss-engines-compare.test.ts`), but full run = 90 tournaments ≤ 64 players; FIDE verifies ~5,000 |
| FPC (FIDE Pairings Checker) | ✅ **both engines certified with the complete matrix incl. BAKU (2026-07-29)**: JaVaFo×JaVaFo **4,860/4,860 clean** (`scripts/proof/fpc/full-javafo-3/summary-*.json`; supersedes the earlier 4,050 BAKU-less run) and bbp×bbp self-consistency **4,860/4,860 clean** (`scripts/proof/fpc/full-bbp/summary-*.json`). 0 divergences, 0 color-only, 0 errors across 9,720 verified tournaments. |
| RTG (official B.02 rating calc + report) | ✅ complete 2026-07-29 — exact Table 8.1a calc (400-pt rule, 2650 exemption, K derivation) + rating-report Excel export/route + printable report component (`rating-report` type in the reports UI, incl. bulk print/Excel) + real FIDE-calculator fixtures (`src/lib/fide/__tests__/fixtures/real/fide-calculator/`). The fixtures confirmed RISK-016: our `FIDE_TABLE` transcription drifts from official Table 8.1.2 for dp ≥ 207 (calculator says We=0.92 at capped dp 400, our table 0.90) — pinned `it.fails` pending the triaged table fix; they also caught that FIDE's online calculator still 400-caps 2650+ players against Art. 8.3.1 (effective Oct 2025) — our implementation follows the regulation. |
| FIDE Mode | ✅ shipped 2026-07-29 — enum + guards + break-glass + TRF stamp + UI (SWISS). Round-deletion (after results exist) and rating/title-edit (after round 1) locks wired 2026-07-29 (routes + break-glass UI + route tests). Still open: e2e test (`api` project) — cannot run in cloud sessions (no Docker/PostgreSQL), remains a local task. |

> **Note (2026-12-15):** the FPC run "incl. BAKU" (2026-07-29) predates the change of the Baku acceleration to FIDE C.04.7 (group A rounded up to an even number, 1 virtual point then ½; `src/lib/pairing/acceleration.ts`, `docs/plans/arbiter-case-decisions.md`). It used the old values (+0.5 for the top half) and must be repeated before BAKU counts as certified. The RTG row's RISK-016 (Table 8.1.2 drift for dp ≥ 207) is fixed: both B.02 tables are now transcribed verbatim (`src/lib/fide/fide-tables.ts`).

This plan covers the three missing workstreams. They are ordered: **A (FIDE
Mode) before B (FPC)**, because the FPC full run must verify the pairing
path exactly as a FIDE-mode tournament executes it (no Vereinsschutz, no
manual overrides). **C (RTG)** is independent and can run in parallel.

---

## Workstream A — FIDE Mode

Decision (2026-07-29): **hard lock by default, with an explicit break-glass
that irreversibly revokes the mode** (the SwissChess model: the TRF header
stamps `FIDE-Mode: YES` or `NO`).

Status: all blocked actions below are wired, including the two the first
iteration skipped — round deletion after results exist
(`DELETE /api/tournaments/[id]/rounds/[roundNumber]`; deleting a round with
no recorded results stays allowed) and rating/title edits after round 1
(`PUT /api/tournaments/[id]/players/[playerId]`; all other player fields
stay editable). Route tests:
`src/app/api/tournaments/[id]/__tests__/fide-mode-round-player-locks.test.ts`.
Still open: the e2e test (`api` project) below — it needs a running
PostgreSQL and cannot run in cloud sessions (no Docker), so it remains a
local task.

### Data model

Prisma: add to `Tournament`

```prisma
fideMode          FideModeStatus @default(NONE)   // NONE | ACTIVE | REVOKED
fideModeRevokedAt DateTime?
```

Migration impact: additive enum + two columns with defaults → instant
`ALTER TABLE` on PG16 (fast default), no table rewrite, no lock beyond
metadata. Rollback: drop columns + enum. No existing rows change meaning
(`NONE` = today's behavior everywhere).

### Semantics

- **Enable**: settings toggle, only while round 1 is ungenerated, only for
  `SWISS`. Requires `pairingAlgorithm` to be a Dutch engine (bbpPairings or
  JaVaFo) — the choice is recorded and locked for the tournament's lifetime.
- **While ACTIVE**, the following are blocked (API-level, not just UI —
  enforced in the mutation guards of the affected routes, returning the
  standard `{ error }` shape):
  - manual pairing edits / manual byes,
  - forbidden pairs (`forbidden-pairs` routes),
  - Vereinsschutz (`clubProtection*` — a DSB device, not FIDE),
  - `accelerationType: STANDARD` (Haley — not in C.04.5; only `NONE` and
    `BAKU` are FIDE-approved),
  - engine switching, round deletion after results exist,
  - editing a player's rating/title after round 1 (pairing-relevant fields
    are snapshot-bound via `rating-snapshot.ts` anyway; the block makes the
    invariant explicit).
  - Allowed and unaffected: initial-color lot, withdrawals/late entries,
    result entry and correction — C.04 governs pairings, not results.
- **Break-glass**: any of the blocked actions offers an explicit
  confirmation ("this permanently revokes FIDE mode"). Confirming sets
  `fideMode = REVOKED` + timestamp, writes an audit entry
  (`src/lib/audit/`), and the action proceeds. REVOKED never returns to
  ACTIVE.
- **TRF export**: stamp the mode into the `132`/remarks region analogous to
  SwissChess's line — `OpenPairing <version> / FIDE-Mode: YES|NO`. `NONE`
  and `REVOKED` both stamp `NO`.

### Seven-types sweep (justified exclusions)

- `SWISS`: full scope of this workstream.
- `SWISS_TEAM`: **excluded in v1.** The endorsement target is C.04 individual
  Dutch; C.04.6 (TPN-driven team Swiss) conformance is a separate,
  later track. The toggle is not offered.
- `ROUND_ROBIN` / `RR_TEAM` / `WAM`: Berger tables are deterministic and
  carry no override surface that violates FIDE rules — no toggle, no lock.
- `KNOCKOUT` / `KNOCKOUT_TEAM`: outside C.04 entirely — no toggle.

### UI / i18n

- Settings toggle + status badge (ACTIVE = filled, REVOKED = destructive
  outline with revocation date/audit link).
- Break-glass confirm dialog on every blocked action.
- New keys authored in `de` + `en`, propagated to all 31 locales (parity
  test enforces).

### Tests

- Guard tests per blocked route (ACTIVE → 403-style error; break-glass
  param → proceeds + REVOKED + audit row).
- Irreversibility test (REVOKED cannot re-enable).
- TRF stamp test for all three states.
- E2E (`api` project): enable → generate round → attempt manual pairing →
  break-glass → verify stamp.

---

## Workstream B — FPC verification at scale

Decision: **certification harness as a script (resumable), plus a small
CI smoke slice** in the existing `RUN_SLOW_TESTS` gate.

### Tooling (✅ built 2026-07-29)

**Resolved: FPC is not a separate tool.** The FIDE Pairings Checker is
JaVaFo itself invoked in checker mode — same jar, free of charge, already
installed by `npm run install-javafo` (rrweb.org). No `install-fpc.mjs`
needed. Confirmed invocation/output contract (javafo.jar v2.2 build 3222):

```
java -jar bin/javafo.jar <tournament.trfx> -c [round-number]
```

The checker re-pairs each round from the complete TRF and prints
`<basename>: Round #N` per round; for rounds where the tournament's
pairings differ from JaVaFo's reference it appends a diff block with
`Checker pairings` / `Tournament pairings` columns (only the *differing*
pairs, `white - black`), optional `X and Y had inverted colors` lines, and
an optional `PAB: n` row when the pairing-allocated bye differs. Matching
rounds produce no block. **Exit code is 0 either way** — the verdict must be
parsed from stdout.

**Second reference checker: bbpPairings native check mode** (contract
confirmed empirically 2026-07-29, v6.0.0):

```
bin/bbpPairings --dutch <tournament.trfx> -c [-l [check-list-file]]
```

- stdout uses the **same** `<basename>: Round #N` + diff-block format as
  JaVaFo's checker, so the harness shares one parser
  (`parseCheckerOutput`). Exit code is 0 for clean **and** divergent
  tournaments — verdict is stdout-only, exactly like JaVaFo; a nonzero exit
  (e.g. 3) with a stderr message means the TRF failed to parse.
- Color-only divergences print as a pair diff with swapped numbers
  (`1 - 3` vs `3 - 1`) instead of JaVaFo's `had inverted colors` line; the
  parser's unordered-pair comparison classifies them `colorOnly`.
- `-l [file]` emits a per-round check list (float/pref/C2/C14/C16 columns)
  but changes neither stdout nor the exit code — unused by the harness.
- BAKU: bbp reads the TRF26 `250` acceleration line directly in check mode
  (a 250-accelerated bbp tournament verifies clean); feeding it the
  JaVaFo-style `XXA` history *as well* is a parse **error** ("more
  acceleration entries than the total number of rounds"), so the harness
  strips `XXA` lines when the checker is bbp — the XXA workaround is
  JaVaFo-checker-only.

**Engine × checker matrix** (`--engine` × `--checker`, both
`javafo|bbp`) and what each combo certifies:

| engine \ checker | javafo | bbp |
|---|---|---|
| **javafo** | self-consistency — **hard**: 0 divergences (any diff = broken TRF/controls wiring) | cross — soft-divergence diagnostic |
| **bbp** | cross — soft-divergence diagnostic | self-consistency — **hard**: 0 divergences (incl. BAKU) |

Self-consistency combos are the certification requirement; the cross
combos exist to *attribute* a failure: an output that fails its own
engine's checker is a real bug, one that passes its own checker but fails
the other is a cross-implementation divergence (color
preference/transposition order — the known soft class from
`swiss-engines-compare.test.ts`).

Implemented:

- `src/lib/pairing/__tests__/_fpc-harness.ts` — shared core: simulates a
  tournament through the **production pairing path**
  (`buildPairingControls()` with a FIDE-mode-conform config — no
  Vereinsschutz, no forbidden pairs, acceleration NONE/BAKU — → engine →
  `output-parser`), writes the complete final TRF via `trf-writer`, runs the
  checker, parses the verdict. Returns `{tournament, roundsDiverged, raw}`.
- `scripts/fpc-verify.ts` (`npm run fpc:verify`, tsx with
  `--conditions=import` because `@echecs/trf` is ESM-only) — the
  certification harness: full matrix, `--engine bbp|javafo`,
  `--checker bbp|javafo` (default javafo), `--count`, `--seed-start`,
  `--resume`, `--out` (default `scripts/proof/fpc/`, run artifacts
  gitignored); checkpoint JSON every 25 tournaments, keyed per
  engine×checker combo (`checkpoint-<engine>-x-<checker>.json` + a
  param-mismatch guard) so combos never falsely resume into each other;
  per-failure TRF + checker-output dump; machine-readable summary +
  console table stating engine and checker (same debugging shape as
  `swiss-engines-compare`).
- Store the passing certification report under `scripts/proof/fpc/`
  (`git add -f` after review; run artifacts stay ignored).

**Engine findings from building the harness** (must be addressed before the
full certified runs are meaningful for every variant):

- The production `trf-writer` emits TRF26 codes for acceleration (`250`)
  and initial color (`152`). **bbpPairings honors `250`; JaVaFo ignores
  both** (its TRFx dialect wants `XXA`/`XXC` instead) — i.e. BAKU
  acceleration and a forced initial color were originally **no-ops for the
  JaVaFo engine**. **Fixed (2026-07-29)** via an engine-dialect switch in
  `trf-writer.ts` (`TrfDialect = "bbp" | "javafo"`, default `"bbp"` and
  byte-identical to the historical output):
  - `dialect: "javafo"` appends JaVaFo's TRFx extension lines after the
    TRF26 body: `XXA` per-player fictitious-game-points history (full
    per-round values per the AUM, derived from the same acceleration
    definition the `250` code encodes — works for BAKU and STANDARD) and
    `XXC white1|black1` for the initial color. The TRF26 `250`/`152` codes
    stay in the file — verified empirically that JaVaFo parses the combined
    file cleanly and applies the `XXA`/`XXC` values (accelerated round-1/2
    pairings differ from unaccelerated; `XXC black1` flips all round-1
    colors). `XXC` is emitted unconditionally because **without it JaVaFo
    picks the round-1 color by lot** (identical inputs produced randomly
    flipped colors across runs) — the dialect also makes JaVaFo
    deterministic on initial color.
  - `javafo-engine.ts` requests the `javafo` dialect for both individual
    and team TRFs; `bbp-engine.ts` keeps the default.
  - The harness writes the final checker TRF in the **checker's** dialect
    (JaVaFo checker reads `XXA`/`XXC`; the bbp checker reads `250` and
    hard-errors when `XXA` coexists with it, so it gets plain TRF26 plus a
    defensive XXA strip). The former BAKU skip for `--engine javafo` in
    `scripts/fpc-verify.ts` is removed — BAKU certifies on both engines.
- Forfeits reach the engines encoded as played games (known RISK-004,
  `trf-forfeit-encoding.test.ts`) — the harness verifies the path as
  shipped; the double-forfeit variant exercises `PastGame.blackScore`.

### Simulation matrix (~5,000 tournaments) (✅ built 2026-07-29)

`buildFpcMatrix()` in `_fpc-harness.ts`: player counts 8–64 grid **plus**
100, 150, 200, 300, 500 × 3 rating styles × 3 result styles × 6 variants
(baseline, withdrawals, late entries, half-point byes, forfeits, BAKU) × 6
seed replicates = **4,860 configs**, all seeds derived from `--seed-start`.
The event generators (withdrawals mid-tournament, late entries, half-point
byes, forfeits incl. double forfeit) live additively in
`_simulation-helpers.ts` so the compare test can adopt them too.

- Both engines get certified runs (bbpPairings as default, JaVaFo as
  alternate); the FE-1 submission names whichever passes the full matrix.
- Known limitation carried over from `swiss-engines-compare.test.ts`: the
  embedded javafo.jar hangs (→ 60 s timeout) on a subset of mid-tournament
  withdrawal patterns; the script records those as errors instead of
  failing the run.
- Genuinely unpairable rounds (withdrawals variant, small fields): a round
  can have no legal pairing under the absolute no-rematch criterion (e.g.
  seed 139622, 8p/5r — the remaining 6 players' unplayed pairs admit only a
  2-board matching, leaving 2 players over with only one PAB allowed). The
  harness ends the tournament there and certifies the rounds actually
  paired (`unpairableAtRound` on `FpcSimulation`/`FpcResult`), exactly as
  an arbiter would intervene. Engine behavior on this state: bbpPairings
  exits 1 ("No valid pairing exists"); JaVaFo prints "Pairing impossible
  under the current rules - intervene manually" but writes a **0-board
  output with exit 0**, which the production `parsePairingOutput` fallback
  would silently turn into an all-bye round — flagged as a production
  robustness gap for the JaVaFo engine path (not fixed here; needs a
  product decision).

### CI smoke (✅ built 2026-07-29)

- `src/lib/pairing/__tests__/fpc-checker.test.ts`, gated behind
  `RUN_SLOW_TESTS` + per-block binary availability (same `describe.skipIf`
  pattern as the compare test), covering the full engine×checker matrix:
  - **javafo×javafo** (20 configs) and **bbp×bbp** (25 configs incl. BAKU)
    hard-assert **zero** divergences — the checker is the same
    implementation, any diff means broken TRF/controls wiring;
  - **bbp-engine×javafo-checker** (25 configs incl. BAKU) and
    **javafo-engine×bbp-checker** (5 baseline configs) report divergences
    as soft diagnostics (warn + dump), consistent with the compare test's
    soft-divergence treatment.
  Catches regressions in `trf-writer` / `pairing-controls` / engine wiring
  between full runs.

### Acceptance

- 5,000/5,000 tournaments FPC-clean per **self-consistency combo**
  (engine verified by its own reference checker), report committed to
  `scripts/proof/`. Cross-combo runs are diagnostics, not gates.
- Full run re-executed after any change to `trf-writer.ts`,
  `pairing-controls.ts`, `output-parser.ts`, or an engine binary bump
  (state this in those files' header comments).

---

## Workstream C — RTG (official B.02 rating calculation + report)

Decision: **both** — switch the in-app ΔR to the exact discrete calculation
*and* add an exportable official rating report.

### Exact calculation

- `src/lib/fide/elo-change.ts`: replace the continuous
  `expectedScore()` approximation with lookups against Table 8.1a — already
  transcribed in `src/lib/fide/fide-tables.ts` (with conformance tests).
- Implement the missing B.02 rules around it:
  - **400-point rule**: rating difference capped at 400 per game,
  - **K-factor derivation** (40 for new players and juniors < 2300; 20
    default; 10 once a published rating ≥ 2400 has been reached) — keep the
    existing "explicit K wins, `DEFAULT_K` as fallback" API so callers don't
    break; add derivation as an opt-in helper (we don't always know career
    history),
  - rounding per B.02 (sum then round vs round per game — pin whatever the
    regulation currently prescribes with a fixture test).
- Keep the module's public interface (`EloGame`, exclusion of byes/forfeits)
  so `rating-preview-cell.tsx` and the tiebreak calculator keep working;
  drop the "unofficial preview" disclaimer where the exact path is used.
- ✅ Tests: pinned against worked examples from the FIDE rating calculator
  (`ratings.fide.com/a_calc_rtd.php`, downloaded 2026-07-29) in
  `src/lib/fide/__tests__/fixtures/real/fide-calculator/` +
  `fide-calculator-fixtures.test.ts` (K=10/20/40, draw, 400-point rule,
  2650+ case). Findings: the >400-diff pins land inside the known RISK-016
  `FIDE_TABLE` drift (kept `it.fails` until the triaged table fix); the
  online calculator itself lags Art. 8.3.1 (still caps 2650+), where the
  test asserts the regulation-conform value instead.

### Rating report export

- New export module `src/lib/export/fide-rating-report.ts`: per player —
  opponents with `Rc`, per-game `W`/`We`, `K`, `ΔR` total; tournament
  header (federation, dates, time-control flavor → K applicability for
  standard/rapid/blitz).
- ✅ Surfaces: Excel (reuse `excel.ts` plumbing) + a printable report under
  `src/components/reports/` (`fide-rating-report.tsx`, registered as the
  `rating-report` type in `src/lib/reports/format.ts` — reports page,
  toolbar, bulk print and bulk/single Excel; offered when `ratedFide`, for
  all seven types since FIDE rates game-by-game). Fixed FIDE column set —
  deliberately not layout-customizable (like IT1/IT3): the columns are the
  B.02 calculation itself.
- Route: `GET /api/tournaments/[id]/export/rating-report` guarded by
  `requireTournamentReadAccess` (read-only export, same tier as
  `export/trf`).
- i18n: keys in `de` + `en` ✅ (authored 2026-07-29, `reports.ratingReport*`);
  propagation to the 29 parity locales still open — the parity test flags
  them until done.

### Seven-types note

Rating reports are per-game and type-agnostic: individual types export
directly; team types (`SWISS_TEAM`, `RR_TEAM`, `KNOCKOUT_TEAM`) export
board-level games (FIDE rates team events game-by-game). No exclusions.

---

## Timeline toward the application

1. **Now → +2 months**: Workstream A (FIDE Mode) and C (RTG) in parallel.
2. **+2 → +4 months**: Workstream B tooling + matrix extension; first full
   5,000 run; fix divergences (each fix re-runs the affected seed range).
3. **Buffer**: repeat full runs until 5,000/5,000 clean on the engine we
   submit.
4. **2027, ≥ 4 months before the congress**: submit FE-1 (no fee per the
   current regulations/FE-1 form). Expect a JaVaFo-based verification
   period; Tornelo precedent: ~4 months of testing, then an interim
   certificate for immediate use until congress ratification.

## Out of scope

- C.04.6 Swiss-team FIDE Mode (explicitly deferred, see Workstream A).
- Burstein/Lim or other C.04 pairing systems — the application covers Dutch.
- FIDE Online Arena / online-rating variants.

## Open questions

- ~~FPC distribution: confirm current download location + license terms for
  redistribution via `install-fpc.mjs`.~~ **Resolved (2026-07-29):** the FPC
  is JaVaFo's own `-c` checker mode — same jar, free of charge, already
  installed via `npm run install-javafo` (rrweb.org); no separate installer
  exists or is needed. Invocation/output format confirmed empirically and
  documented in Workstream B → Tooling.
- ~~JaVaFo engine ignores the TRF26 `250` (acceleration) and `152` (initial
  color) codes our `trf-writer` emits (it wants `XXA`/`XXC`) — decide
  whether Workstream A ships the `XXA`/`XXC` emission (or daemon `-b`) so
  BAKU FIDE-mode tournaments can run on the JaVaFo engine, or restricts
  BAKU+FIDE-mode to bbpPairings.~~ **Resolved (2026-07-29):** the
  `trf-writer` gained a `javafo` dialect that appends `XXA`/`XXC` extension
  lines (empirically verified to take effect), `javafo-engine.ts` requests
  it, and the FPC harness certifies BAKU on both engines — see Workstream B
  → Engine findings. BAKU FIDE-mode tournaments run correctly on the JaVaFo
  engine; no engine restriction needed.
- Which engine to name in FE-1 if both pass — bbpPairings (default, C++)
  vs JaVaFo (reference implementation itself). Leaning bbpPairings with
  JaVaFo as the in-house cross-check.
- Whether FIDE requires the "FIDE Mode" wording in the UI or only the
  behavioral guarantee — check the endorsement regulations text when
  drafting FE-1.
