# FIDE online rating-change calculator — real fixtures

- **Source**: `https://ratings.fide.com/a_calc_rtd.php?f_ro=<Ro>&f_rc=<Rc>&f_w=<W>&f_k=<K>` —
  the AJAX backend that FIDE's official rating-change calculator
  (`https://ratings.fide.com/calc.phtml?page=change`) calls on "Calculate".
- **Downloaded**: 2026-07-29 (raw HTML responses under `raw/`, verbatim).
- **Consumed by**: `src/lib/fide/__tests__/fide-calculator-fixtures.test.ts`
  (parametrized over `expectations.json`).

Each response prints the per-game rating change `K · (W − We)` unrounded
(e.g. `+12.4`); `expectations.json` records the inputs and that printed value.

Two documented disagreement classes (see `note`/`driftNote` fields):

1. `table-drift` — our former `FIDE_TABLE` transcription deviated from official
   Table 8.1.2 for dp ≥ 207 (RISK-016, `fide-tables-conformance.test.ts`).
   Fixed 2026-12-15 (`fide-tables.ts` now holds the B.02 2024 tables
   8.1.1 / 8.1.2 verbatim); those cases now pass as plain tests.
2. `calculator-lags-regulation` — the online calculator still applies the
   400-point cap to players rated 2650+, but B.02 Art. 8.3.1 (effective
   1 Oct 2025) exempts them. The fixture preserves the calculator output for
   the record; the test asserts the regulation-conform behavior instead.
