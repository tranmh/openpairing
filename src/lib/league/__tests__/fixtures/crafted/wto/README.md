# Hand-derived SVW WTO cases (league WTO port, phase 8)

Crafted, not recorded: the WTO rules here have no Portal64 check that runs
(the oracle cannot record them), so each case is derived from the rule text
in `docs/plans/league-wto-rules.md` and names its sentence (`wto`). Finding
P27 in `docs/plans/team-leagues-diff-findings.md` says why:

- `lock-in.json` — festgespielt, SVW WTO § 12 (3) Satz 3. Portal64's only
  such check is `festgespieltHessen` (Hessen's observer, not SVW's); it reads
  `$meldung->tunier` (a typo: null, a fatal error) and tests `is_array` on a
  `mysqli_result`, so it never reports.
- `team-lists.json` — two lists, a regular in one team, a reserve only in a
  higher team (§ 12 (3) Satz 1–2); 16 per list (§ 12 (1) Satz 2, also
  compared with Portal64 in `../../real/portal64/squads.json`). Portal64 keeps
  one Kader per team and checks no player across teams.

Read by `../../../wto-hand-derived.test.ts` through the production rules
(`lineup-rules.ts` `checkLineupSide`, `team-lists.ts` `squadListViolations`).
