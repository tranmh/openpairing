# src/lib/pairing

Pairing engines + supporting logic. Factory in `engine.ts` dispatches by `TournamentType`.

## Engines

- **Swiss / Swiss-Team** → bbpPairings v6 binary (`bbp-engine.ts` writes TRF via `trf-writer.ts`, runs binary, parses output via `output-parser.ts`). Binary downloaded via `npm run install-bbp` to `bin/`.
- **Swiss alternate** → JaVaFo daemon (`javafo-engine.ts` + `JaVaFoDaemon.java`). Java class compiled on first use; install via `npm run install-javafo`.
- **Round-Robin / RR-Team** → Berger tables (`round-robin.ts`, pure TS, no external binary).
- **Knockout / KO-Team** → see `../knockout/CLAUDE.md`.

## Commands

```bash
npx vitest run src/lib/pairing
npx vitest run src/lib/pairing/round-robin.test.ts
npm run install-bbp           # bbpPairings binary
npm run install-javafo        # JaVaFo daemon
```

## Domain rules (consult before designing pairing/board-order/seeding logic)

- **FIDE Swiss (C.04)** — individual seeding/pairing rules. https://handbook.fide.com/chapter/C0402
- **FIDE Swiss Team (C.04.6)** — TPN (Tournament Pairing Number) assigned by strength; pairings are TPN-driven. https://handbook.fide.com/chapter/SwissTeamPairingSystem082024
- **DSB Turnierordnung** — board order within a team is **binding** for DSB league play: a player on the wrong board forfeits that game *and all subsequent team games for the season*. Treat board-order rewrites as a policy decision, not a cosmetic UI fix. The team-list order itself is not penalty-enforced. https://www.schachbund.de/turnierordnung.html

## Round generation (`round-generation/`)

- **One round-creating transaction.** A generator never opens its own transaction: its `persist<X>()` calls `persistGeneratedRound` (`persist-round.ts`) and states its options per step (placeholder, Tournament step, withdrawn re-check, load, publish, audit); ESLint rejects any `$transaction` access elsewhere in `round-generation/` (other-purpose transactions are listed with why in `transaction-guard.json`). Step P discards a leftover PENDING round of a planned number (`discardLeftover`) unless the plan read a placeholder to reuse (Swiss, the round made by hand).
- **Differences between twins are option values**, marked `// Difference to verify` with the reviewed verdict (e.g. Swiss vs the round made by hand clearing a reused placeholder: harmless). Changing one is a separate, reviewed fix, never part of a move.
- **The write log is the contract.** `__tests__/persist-characterization/` records every statement of every generator variant (`variants.ts`, snapshots, `invariants.test.ts`); never rebaseline it. A new generator or variant adds a variant there.

## Files

- `engine.ts` — factory; dispatches by tournament type
- `bbp-engine.ts`, `trf-writer.ts`, `output-parser.ts` — bbpPairings wiring
- `javafo-engine.ts`, `JaVaFoDaemon.java` — JaVaFo wiring (daemon mode to avoid JVM startup per round)
- `round-robin.ts` — Berger tables, pure TS
- `board-order.ts`, `team-board-generator.ts`, `team-score.ts` — team-pairing support
- `pairing-controls.ts` — pre-pairing UI controls
- `preflight-validation.ts`, `preflight-sort-check.ts` — block-before-engine-runs validation
- `rating-snapshot.ts`, `unrated.ts` — rating snapshot at pairing time
- `result-display.ts`, `converter.ts`, `types.ts` — shared types + display
