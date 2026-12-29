# Altbach 2026 — pseudonymized replay fixtures

One real tournament day, Altbach, 14.06.2026, decoded from the SwissChess `.SWT` files of the
arbiters on 2026-11-30 by `scripts/decode-swt.ts`. Shape: `types.ts`.

| File | Tournament | Type | Players | Rounds |
|---|---|---|---|---|
| `wam.json` | WAM, 23 groups of 4 (one source file per group) | WAM | 92 | 3 per group |
| `wjpt-u08.json` | WJPT U08 | SWISS | 13 (12 after round 1) | 5 |
| `wjpt-u10.json` | WJPT U10 | SWISS | 21 | 5 |
| `wjpt-u12.json` | WJPT U12 | SWISS | 15 | 5 |
| `ssgt-kl1-2.json` | SSGT grades 1-2 | SWISS | 17 | 7 |
| `ssgt-kl3-7.json` | SSGT grades 3-7, categories `Kl 3/4` / `Kl 5/7` | SWISS | 14 (13 after round 2) | 7 |
| `expectations.json` | per tournament: final score per player, withdrawals, byes per round, forfeits; persons in two tournaments | | | |

What the day contains:

- WJPT U08: round 1 one forfeit (`BLACK_WIN_FORFEIT`, the white player never showed up) and one
  full-point bye; that player is withdrawn after round 1 (`withdrawnAfterRound: 1`, `absent` from
  round 2). The same child played the SSGT grades 1-2 instead (same `key` / `personKey` in both
  files, see `sharedPersons`), with the round-1 bye there.
- SSGT grades 3-7: one withdrawal after round 2; byes from round 3 on.
- WJPT U10 / U12 and SSGT grades 1-2: odd field, a full-point bye (`BYE`) every round.
- No half-point byes, no late entries, no double forfeits. WAM boards are numbered within a group.

## Pseudonymization

The `.SWT` originals hold real names and IDs of children and are **never committed**.

- Every person gets `Player A###` (`firstName: "Player"`, `lastName: "A###"`) and a `personKey`
  `P###`, numbered by first appearance (WAM groups 1-23, then U08, U10, U12, grades 1-2, grades 3-7).
  The same person (same name + birth year) carries the same pseudonym in every file. FIDE / DSB ids
  are not used to match persons: in the source two siblings share one DSB id and two unrelated
  children share one FIDE and one DSB id.
- Clubs become `Club ##` (stable across files).
- Dropped: FIDE id, DSB id, ZPS, member number, region, tournament-header texts (arbiters, venue
  details).
- Kept: DWZ, Elo, birth year, sex, category, federation, starting rank, every pairing and result.

## Regenerate

With the `.SWT` files in a local directory (outside the repo, or untracked):

```bash
npx tsx scripts/decode-swt.ts <dir-with-SWT-files> e2e/fixtures/altbach-2026
```

The script checks that both cards of every game agree, that every player is covered once per round
and that the points add up (games + byes), then greps the output directory for every real name
token (length ≥ 4), club name and FIDE / DSB / ZPS id of the sources and fails on any hit.
