# `.SWT` templates

The bytes the SwissChess exporter (`../swt-export.ts`, `../swt-writer.ts`)
starts from: the header of an individual file and of a team file, a patch for
round robins, and one blank record per kind. They hold the bytes whose meaning
the byte study (`src/lib/parsers/swt/LAYOUT.md`) could not prove, as a real
SwissChess file has them. Every other byte is written by the exporter.

`data.ts` is generated — do not edit it by hand:

```bash
npx tsx scripts/decode-swt.ts --templates docs/tournaments "<team file>.SWT" src/lib/export/swt-templates
```

The real files are not in the repository (real names of children). The 28
individual files lie in `docs/tournaments/` of a checkout that has them, the
team file is the one SwissChess team sample of the plan
(`docs/plans/swt-team-and-export.md`).

## Sources

| Template | Source | Why |
| --- | --- | --- |
| `INDIVIDUAL_HEADER` | `20260614_WJPT_U12_Altbach.SWT` | Of the five Swiss files, the one closest to the Swiss majority: 13 deviating bytes, all timestamps, the file date and window geometry (the two school-championship files carry extra settings at @11, @573, @622, @11451). |
| `ROUND_ROBIN_PATCH` | the 23 round-robin (WAM group) files | Bytes every round-robin file holds and no Swiss file does (18 bytes: settings of the round-robin mode, @572, @602, @605, @1328, @5534, @5536, @11420-11452, @11620-11621). Window geometry and timestamps are excluded (`HEADER_UI_STATE`): those files were made in one sitting, so they agree by chance. |
| `TEAM_HEADER` | the team file | The only team sample. |
| `INDIVIDUAL_RECORD` | all player records of the 28 files | Per byte the value every record holds, else 0 (it is all 0 once the slots are emptied). |
| `TEAM_PLAYER_RECORD` | the 87 player records of the team file | Same rule (all 0). |
| `TEAM_RECORD` | the 18 team records | Same rule: the blank padding of the birth and attribute slots stays. |

## Emptying rule

Before a header becomes a template (`emptyHeader` in the script):

- every text slot over its whole width, stale tails after the NUL included:
  the decoded slots (`OFF.header`) and the slots the decoder does not read
  (`HEADER_UNREAD_TEXT`: print header lines 2 / 3, the text of the 100
  57-byte entries from @5536 — round-robin group names —, the person / licence
  block @11786-12047);
- the counts (`OFF.rounds` … `OFF.entries`, teams, boards), the round-robin
  flag, the active-player and team counts (`HEADER_DERIVED`) and the
  per-round pairing counts @3894-5493.

Records: the decoded text slots, the member-number copy @90 and the derived
caches (`RECORD_DERIVED_BYTES`) are left out of the consensus.

## Allowlist

After emptying, every run of 3 or more printable cp1252 characters must be on
`TEMPLATE_ALLOWLIST` (script), or `--templates` fails:

| Template | Offset | Text | Reason |
| --- | --- | --- | --- |
| both headers | @184, @315, @446 | `Arial` | font name of a print header line |
| individual header | @11347, @11352, @11357, @11362, @11367 | `2200` `2000` `1800` `1600` `1000` | rating-class limits |
| team record | @128 | 10 spaces | blank padding of the birth slot |
| team record | @183 | 18 spaces | blank padding of the attribute slot |
| individual header | @12228-12267 | (binary) | TDateTime timestamps whose bytes look printable |
| team header | @12218-12267 | (binary) | TDateTime timestamps whose bytes look printable |

Then the same privacy search as `--scrub` runs over the template bytes: every
name, club, place, id and date token of the 29 source files plus the residue
words of their text areas; it must find nothing. Last run: 930 tokens, 0 hits.
