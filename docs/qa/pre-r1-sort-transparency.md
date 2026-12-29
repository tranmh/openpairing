# QA — Pre-R1 sorting: explain, offer, flag

Plan: `docs/plans/pre-r1-sort-transparency.md`. Surfaces: the pre-R1 sort
dialog (`SortWarningDialog`, mounted by `pairings-view.tsx`,
`team-pairings-view.tsx`, `knockout-view.tsx`), the players page notice +
resort help text (`player-table.tsx`), the teams page notice + sort help text
(`team-table.tsx`).

## Behaviour matrix (all seven types)

- [ ] SWISS, players added in reverse rating order → dialog names the
      criterion, "Sort by" select preselected with the tournament setting,
      red "Not FIDE-conform (FIDE rules for Swiss tournaments)" notice above
      the buttons.
- [ ] OPERATIONS collaborator: dialog names the criterion but shows no select;
      "Sort now" sorts by the current criterion.
- [ ] Pick a criterion that newly breaks a team's board order → after "Sort
      now" the dialog re-opens with the board-order finding (no silent force).
- [ ] SWISS: pick another criterion → "Sort now and continue" → round 1
      generated; Settings → "Sortierung/Anzeige" shows the new criterion;
      Activity shows a settings change.
- [ ] SWISS: "Continue anyway" → round 1 generated; Activity shows ONE
      "Round generated" entry with the line "Starting order did not follow
      <criterion> — not FIDE-conform"; the public Activity page shows no
      override details.
- [ ] SWISS with FIDE mode: "Randomize" / post-R1 resort → break-glass dialog.
- [ ] SWISS with FIDE mode active → "Continue anyway" disabled with the
      explanation; sorting works.
- [ ] WAM, unsorted → dialog with neutral note (no FIDE notice).
- [ ] ROUND_ROBIN `rrSortOrder = rank`, unsorted → dialog, neutral note.
- [ ] ROUND_ROBIN standard with `rrSortOrder = rating` / `random`, or `rrMode = manual` → no dialog.
- [ ] ROUND_ROBIN Scheveningen / simultaneous, any `rrSortOrder`, unsorted → dialog.
- [ ] KNOCKOUT (BY_RATING / RANDOM / MANUAL), unsorted → no dialog; MANUAL
      seeds unchanged.
- [ ] SWISS_TEAM, team list unsorted → dialog with select + FIDE notice;
      board-order-only violation → no select, neutral note.
- [ ] RR_TEAM `rrSortOrder = rank` → team order + board order checked;
      `rating` → board order only.
- [ ] KNOCKOUT_TEAM → board order only (no select, neutral note).
- [ ] Players page before round 1 with an unsorted list → neutral notice
      "does not yet follow <criterion> — re-sort before round 1" with an inline
      re-sort button; none for KO, after round 1, or for read-only viewers;
      disappears after re-sorting. Resort button tooltip names the criterion.
- [ ] Teams page: same for the team list (inline "By average rating"); none
      for KNOCKOUT_TEAM. Sort menu tooltip names the criterion.
- [ ] KNOCKOUT BY_RATING with equal ratings → title, then name decide seeds;
      KNOCKOUT_TEAM MANUAL → seeds follow the team list order.

## Harness cells

- [ ] Roles: ARBITER (own) sees dialog/notices; ARBITER (foreign, read-only)
      never reaches the dialog (generate hidden) and sees no notice;
      ADMIN, SUPER_ADMIN as owner.
- [ ] Viewports 375 / 768 / 1280: dialog select and notice wrap, no
      horizontal scroll.
- [ ] Locales: DE, EN, AR (RTL), ZH — criterion label renders with the FIDE
      list type (Standard / Rapid / Blitz).
- [ ] Keyboard: select reachable by Tab, labelled "Sort by"; FIDE notice is
      `role="alert"`; page notices `role="status"`.
- [ ] axe: zero WCAG 2 A/AA violations on the dialog (light + dark).
