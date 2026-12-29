# QA checklist — SwissChess `.SWT` export, checked in SwissChess

Change under test: the `.SWT` export (`src/lib/export/swt-export.ts`,
`swt-export-rows.ts`; plan `docs/plans/swt-team-and-export.md`). The automated
tests prove that our importer reads an exported file back unchanged and that
the export matches the 29 real files byte for byte outside a reviewed list
(`src/lib/parsers/swt/LAYOUT.md`). They cannot prove that **SwissChess**
accepts the file: that needs a Windows machine with SwissChess (the version
the real files came from) and this checklist.

UI checklist of the "Export SWT" button: `docs/qa/swt-export.md`.

Automated coverage: `src/lib/export/__tests__/swt-export*.test.ts` (unit,
round trip over all fixtures, opt-in byte diff against the originals),
`src/lib/parsers/swt/__tests__/`.

## Files to check

Export from the app (one tournament each, preferably a copy of a real event):

1. **Individual Swiss**, finished, with a bye, a forfeit and a withdrawn player.
2. **Individual Swiss in progress**: the last round paired, some results open.
3. **Round robin** (or one WAM group file of a WAM export).
4. **Team Swiss**, finished, with a reserve seated in some round.
5. Optional: **team Swiss in progress**, a team bye, a board won by forfeit
   because a team was short (encodings no real file shows, see below).

## Per file

- [ ] SwissChess opens the file without an error or a repair prompt.
- [ ] Tournament data: title, place, arbiters, dates, time control, rounds planned / played.
- [ ] Player list: names, clubs, DWZ / Elo, birth year or date, sex, federation, ZPS and member number, FIDE id, DSB person id; withdrawn players marked as withdrawn.
- [ ] Pairings of every round: boards, colours, results (wins, draws, losses, forfeits "+/-", byes "spielfrei", half-point / zero-point byes).
- [ ] Ranking list and cross table equal the app's standings (Swiss: Buchholz and Sonneborn sum; round robin: direct encounter).
- [ ] Team files: teams with their rosters in board order, every match with its boards, home / away (home = first-named team, black on board 1 under the DSB rule), the team ranking by match points 2-1-0.
- [ ] Continue in SwissChess: (re)compute the ranking, pair the next round (Swiss), enter a result, save. No error, no warning about the file.
- [ ] Re-import the file SwissChess saved into the app: the same players, rounds and results (plus the new round, if one was paired).

## Bytes not proven

Written from a template (a real SwissChess file) or approximated; SwissChess
may recompute or overwrite them. A difference after SwissChess saved the file
is expected here, but please report it:

- Header: @11, @573, @608, @609 (copied into every record @266), @622, @626-631 (a value and a date), @1328, @11451, @12502; window geometry @700-789; timestamps @12218-12267.
- Card @0-1: the rank after each completed round (SwissChess keeps a snapshot from when it last ranked; we write the rank of the current results).
- Player records: DWZ-list fields @96-104, @109-111, @139-152 and the category @350 (not stored by the app, written empty).
- Team files: the board ranking of the players (@221 / @223) and its Buchholz (@296), the player creation counter @219 (we write the entry number), the team records' average ratings @70-83 (empty).

Encodings inferred, never seen in a real file (the export notes them as
`INFERRED_ENCODING`): a team bye, a board won by forfeit because the other team
is short, a forfeited board in a team match, an open round in a team file, more
than one bye in one round of an individual file.

## What to send back

- The file SwissChess saved after opening ours (and after pairing / entering a
  result, if it worked) — not a screenshot: we diff it byte by byte.
- The SwissChess version (Help → About).
- Any error or warning text, word for word.
