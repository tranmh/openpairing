# SVW WTO — the rule reference of the team leagues

Source: **Schachverband Württemberg e. V., Wettkampf- und Turnierordnung (WTO), in der Fassung nach dem
Verbandstag vom 28.06.2025** (Stand 28.06.2025, 22 pages; text taken with `pdftotext` from the official PDF).

This file is the reference every review of `docs/plans/league-wto-port.md` checks against. Each paragraph below
is quoted verbatim (German, as extracted; the PDF's sentence numbers are kept as superscript-less digits at the start
of each sentence, e.g. "1Die …", "2Der …"; line-break hyphens of the PDF are joined, nothing else is changed).
Under each paragraph: a one-line English reading and **implemented by** — the setting / module of this branch
(`league-wto`). Later phases update the "implemented by" lines.

Extraction notes: the text extracted cleanly; no paragraph quoted here is garbled. Two spots are odd in the
source itself (not in the extraction) and are flagged where they occur: § 12 (3) Satz 3 says "ranghöheren" where the
context (Satz 4) speaks of the lower team, and § 3 (3) carries a stray "(4" inside the sentence (not quoted here).

Legend: "phase N" = the phase of `docs/plans/league-wto-port.md` that adds the behaviour.

---

## § 7 Spielgemeinschaften

**(1)** 1Zwei Vereine können in der Kreisklasse und in den nachfolgenden Klassen Spielgemeinschaften bilden.
2Bei einer Spielgemeinschaft handelt es sich um eine Kooperation zwischen zwei Vereinen, ohne dass hiermit eine
eigene Körperschaft entsteht. 3Diese Spielgemeinschaft besteht aus Spielern beider Vereine.

- Reading: two clubs may form a joint team (SG) from the Kreisklasse downwards; its players come from both clubs.
- Implemented by: `leagueSquadRules.allowJointTeams` (default **false** = the WTO default for a division of
  unknown class; a Kreisklasse or lower division turns it on); the second club on the team
  (`Team.secondLeagueClubId`, phase 2) set in the team-club dialog; naming one in a division that does not allow joint
  teams is SQUAD_JOINT_TEAM_NOT_ALLOWED (class i, the director accepts it; team club PUT, `jointTeamBlock` in
  `team-lists.ts`).

**(2)** 1Diese Spielgemeinschaft erhält dann in der Regel einen Doppelnamen beider Vereine. 2Die Vereine verständigen
sich darauf, welcher Verein beim Staffelleiter den Antrag stellt, eine seiner Mannschaften in eine
Spielgemeinschafts-Mannschaft umzuwandeln, für die er weiterhin alle Rechte und Pflichten wahrnimmt (Hauptverein),
und somit die Außenvertetung der SG übernimmt. 3Der Hauptverein wird bei der Nennung der Spielgemeinschaft an erster
Stelle, der andere Verein (Zweitverein) an zweiter Stelle genannt. 4Der Zweitverein teilt dem Hauptverein verbindlich
mit, welche seiner Spieler als Stammspieler und welche als Ersatzspieler gemeldet werden dürfen.

- Reading: the main club (Hauptverein) converts one of its teams and represents the SG; the second club names which
  of its players may be regulars / reserves.
- Implemented by: `Team.leagueClubId` = Hauptverein, `Team.secondLeagueClubId` = Zweitverein (phase 2; shown "Club /
  Other" in the team list). Because the main club "weiterhin alle Rechte und Pflichten wahrnimmt" (S. 2) and the second
  club tells it which of its players may play (S. 4), the joint team's list is reported on the **main club's** squad
  list under the team's number there; the second club's players are entries of that list.

**(3)** 1Für Aufstieg und Abstieg der Spielgemeinschaft gelten die allgemeinen Regelungen. 2Ein Aufstieg einer
Spielgemeinschaft aus der Kreisklasse ist ausgeschlossen.

- Reading: an SG is promoted / relegated like any team, except that it cannot be promoted **out of the Kreisklasse**.
- Implemented by: `leagueSquadRules.jointTeamsPromote` (default **false**). Note: the WTO bars promotion only out of
  the Kreisklasse; below it (A-, B-Klasse) an SG may go up — such a division sets the flag to true. Phase 6
  (`rollover.ts`): a team with `secondLeagueClubId` in a division whose flag is off is passed over for promotion; the
  next eligible team of the table goes up (substitution `JOINT_TEAM`, shown in the dialog); no eligible team left =
  the place stays free, or — when a Nachrücker declines — the § 11 (4) chain applies. The director can still place
  the team by hand (placements).

**(4)** 1Für die Spielgemeinschaft und ihre Spieler gilt § 12 mit der Maßgabe, dass sie jeweils eine Mannschaft in
beiden die Spielgemeinschaft bildenden Vereinen ist. 2Für den Zweitverein ist sie wie eine zusätzliche Mannschaft zu
betrachten.

- Reading: for § 12 the SG counts as a team of both clubs (for the second club: an additional team).
- Implemented by: the person rules (SQUAD_TOO_MANY_TEAMS: two lists, one regular team) match a person across every
  club's list of the season (`isSamePerson`), so a second-club player on the joint team's list and on a list of his
  own club counts both — the joint team is "one more team" for him (phase 2, `team-lists.ts`).

**(5)** 1Der zuständige Staffelleiter bestätigt den Antrag des Hauptvereins auf die Bildung der Spielgemeinschaft
für die nachfolgende Spielzeit. 2Die Bestätigung bleibt für weitere Spielzeiten bestehen, wenn sie nicht von einem
die Spielgemeinschaft bildenden Verein aufgekündigt wird. 3In diesem Fall behält der Hauptverein die
Spielberechtigung in der aktuellen Klasse der Spielgemeinschaft.

- Reading: the division director confirms the SG; it carries over to later seasons unless a club ends it, then the
  main club keeps the place.
- Implemented by: the second club is set by the director (team club PUT); the rollover and a copy carry
  `secondLeagueClubId` with the team (phase 2). The ending of an SG is the director's edit.

**(6)** 1Zieht ein Verein seine Spieler nach Beginn der Spielzeit aus der Spielgemeinschaft zurück, behält der
andere Verein allein die Teilnahmeberechtigung in der aktuellen Klasse der Spielgemeinschaft.

- Reading: a club leaving mid-season leaves the place to the other club.
- Implemented by: — (director's edit of the team's clubs; no automatic rule planned).

## § 8 Spielweise und Spielregeln

**(1)** 1Auf alle Turniere des SVW sind die Regeln der FIDE anzuwenden, soweit sie im Deutschen Schachbund gelten.

- Reading: FIDE Laws of Chess as applied by the DSB.
- Implemented by: general (not a league setting).

**(2)** 1Alle Partien müssen am Brett beendet werden. 2Eine Abschätzung ist nicht zulässig. 3Tritt ein Spieler oder
eine Mannschaft nach der Auslosung, aber vor dem Beginn der Spiele zurück, so wird neu ausgelost, wenn dadurch die
Anzahl der Runden verringert wird. 4Sofern der Spieler oder die Mannschaft bei einem Rundenturnier nach dem Beginn der
Spiele zurück- oder nicht mehr antreten, werden die Partien bzw. Mannschaftskämpfe gestrichen und nicht gewertet,
wenn weniger als 50% der Partien bzw. Mannschaftskämpfe regulär beendet wurden. 5Die DWZ-Auswertung bleibt hiervon
unberührt. 6Wenn mindestens 50% der Partien bzw. Mannschaftskämpfe regulär beendet wurden, werden die nicht
gespielten oder nicht beendeten Partien bzw. Mannschaftskämpfe als kampflos verloren (Partieresultat jeweils -:+) und
für die Gegenpartei als kampflos gewonnen (Partieresultat jeweils +:-) gewertet.

- Reading: a team withdrawn from a round robin after the start — below 50 % of its matches regularly finished, all its
  matches are struck (DWZ unaffected); at 50 % or more, its unplayed matches are lost by forfeit (-:+ on every board).
- Implemented by: `Tournament.leagueStrikeWithdrawnPercent` = **50** (SVW preset; applied to every division of a
  league season — new ones automatically, existing ones by the migration), `src/lib/tiebreak/struck-teams.ts`
  (`loadStruckTeamIds`). Phase 5 (`src/lib/league/team-withdrawal.ts` pure, `team-withdrawal-apply.ts`, the team
  PATCH): withdrawing a team of a team round robin with a threshold — and correcting its `withdrawnAfterRound` — is
  an explained block naming the treatment first (TEAM_WITHDRAWAL_STRUCK / TEAM_WITHDRAWAL_FORFEIT_REST: finished of
  planned, the threshold, the matches). One count (`withdrawalTally`, `matchRegularlyFinished`): a match is
  "regulär beendet" when completed with a game played at the board (or a result without boards); a match won or lost
  by forfeit at every board is **not** (before phase 5 the strike counted a forfeit win as "came"). Struck: nothing written; a struck match
  never holds a round open, takes no lineup / report / postponement / result (MATCH_STRUCK, class ii) and is shown
  struck (`struck-matches.ts`). Forfeit rest: every match not decided by its boards or report is written lost by
  forfeit (`withdrawalForfeit` on the boards and the match, report APPROVED by rule, open postponement requests
  closed, round statuses recomputed); a game played in an unfinished match keeps its result (DWZ) with the forfeit as
  its official score; DWZ export, player statistics and the § 14 (3) count leave the written forfeits out; § 15 (6)
  counts them. Reinstating resets exactly the untouched flagged rows (TEAM_REINSTATE_RESULTS_CHANGED otherwise).
  Team Swiss and team knockout: the strike as before, no forfeit write-out ("bei einem Rundenturnier").

## § 11 Klasseneinteilung, Auf- und Abstiegsregelung

**(1)** 1Die Oberliga spielt mit zehn Mannschaften. 2Die Siegermannschaft erhält den Titel
"Mannschaftsmeister von Württemberg 20..", erhält für die Dauer eines Jahres das Meisterbrett von Württemberg sowie
eine Urkunde und steigt in die Baden-Württemberg-Liga auf. 3Es steigen so viele Mannschaften aus der Oberliga ab, dass
die Oberliga in der darauffolgenden Saison, unter Berücksichtigung der Absteiger aus der Baden-Württemberg-Liga, mit
zehn Mannschaften spielt. 4Der Verbandsspielausschuss kann zentrale Endrunden beschließen.

- Reading: Oberliga = 10 teams; the winner is champion ("Titel") and goes up; as many go down as needed to be 10
  again, counting the teams coming down from the BW-Liga.
- Implemented by: `promotionSlots`, `relegationSlots` (minimum), `targetSize` (= 10), `src/lib/league/rollover.ts`
  (`extraRelegations`). The title place is the § 15 (6) title border (`leagueDeductionTitle`, on in the SVW preset).
  Phase 6: the teams coming down from a league outside the season (BW-Liga) are the rollover input
  `relegatedIn { divisionId: n }` (a number, entered in the dialog per division); they count toward the target —
  in a `targetSize` division the relegation count is `size next season − targetSize` (teams staying + promoted in +
  relegated in + `relegatedIn`), at least 0, at most `relegationMax` (S. 3: "so viele … dass … mit zehn
  Mannschaften spielt"). A withdrawn team of the division counts as one of the teams going down there (S. 3 is
  about the size); `relegationSlots` is no longer a minimum in a target-size division (§ 11 (2) S. 6, see the table
  below). The places kept for `relegatedIn` are in `sizeAfter` (`externalIn`), no team rows are created: the director
  adds the teams in the new season.

**(1a)** Aus besonderem Anlass kann im Einzelfall der Verbandsspielausschuss hinsichtlich des Aufstiegs der
Siegermannschaft der Oberliga in die Baden-Württemberg-Liga eine abweichende Regelung treffen. Die Regelung bedarf
der Zustimmung des Erweiterten Präsidiums.

- Reading: an exception for the Oberliga winner's promotion, by committee decision.
- Implemented by: the director's `declinedPromotions` and, since phase 6, `placements` (per team: a division of the
  new season, or `null` = does not enter) in the rollover; the dialog shows a select per team and the size per
  division against `targetSize` (`RolloverReview`). A placement is validated (a division of the same plan, every
  team once: PLACEMENT_INVALID) and applied after the proposal (movement `PLACED` / `NOT_ENTERED`, the proposal
  kept in `proposedDivisionId`).

**(2)** 1Die Verbandsliga spielt in zwei Gruppen. 2Je drei Bezirke werden zu einer Gruppe zusammengefasst, und zwar:
die Gruppe Nord, bestehend aus den Bezirken Stuttgart, Unterland und Ostalb; die Gruppe Süd, bestehend aus den
Bezirken Neckar-Fils, Alb-Schwarzwald und Oberschwaben. 3Jede Verbandsligagruppe spielt mit zehn Mannschaften.
4Die beiden Gruppensieger steigen in die Oberliga auf. 5Aus jeder Verbandsligagruppe steigen vier Mannschaften ab.
6Steigt in eine Verbandsligagruppe keine oder eine Mannschaft aus der Oberliga ab, so verringert sich die Zahl der
Absteiger entsprechend. 7Steigen in eine Verbandsligagruppe drei oder vier Mannschaften ab, so spielt diese
Verbandsligagruppe in der nächsten Saison mit mehr als zehn Mannschaften. 8Es gilt dann folgende Abstiegsregelung: in
einer elf bzw. zwölf Mannschaften umfassenden Gruppe steigen fünf Mannschaften ab.

- Reading: Verbandsliga = two groups of 10; winners go up; 4 go down per group, fewer when fewer come down from the
  Oberliga; with 3 or 4 coming down the group grows (11 / 12 teams, then 5 go down).
- Implemented by: `relegationSlots` (nominal, 4), `Tournament.relegationMax` (the ceiling, 5), `targetSize` (10), the
  rollover input `relegatedIn` and the teams relegated in from the division above (phase 6, `rollover.ts`
  `relegationCounts`): with a target size the count is `size before − target` clamped to `[0, relegationMax]` —
  fewer coming down from above, fewer go down (S. 6); more than the ceiling allows, the group grows (S. 7, notice
  RELEGATION_CAPPED with the size); notices RELEGATION_REDUCED (count below the nominal) and EXTERNAL_IN. Without a
  target size the count is the nominal `relegationSlots`, minus the § 11 (4) and § 11 (3) S. 4 reductions, capped by
  `relegationMax`. The bottom division never relegates beyond its nominal places (it has nobody below). S. 8 (an
  11 or 12 team group → 5 go down) is not a separate rule: the count is what the target of 10 needs (the teams
  promoted in from below counted), at most `relegationMax` 5 — with the usual promotions into the group that is the
  5; a count the target does not need is not forced (assumed reading, see the table below).

**(3)** 1Zurückgezogene Mannschaften gelten als Absteiger aus ihrer Klasse. 2Sie sind in der nachfolgenden Saison
in der darunterliegenden Klasse teilnahmeberechtigt, die dann mit einer Mannschaft mehr spielt. 3Verzichtet eine
zurückgezogene Mannschaft auf ihre Teilnahmeberechtigung in der darunterliegenden Klasse verliert sie ihre
Teilnahmeberechtigung ganz. 4Wird eine Mannschaft nach dem 01.06. jedes Jahres, jedoch vor der 1. Runde,
zurückgezogen, bleibt ihr Platz unbesetzt und am Ende des folgenden Spieljahres vermindert sich die Zahl der Absteiger
entsprechend.

- Reading: a withdrawn team is relegated (in addition to the relegation places; the division below plays with one
  more team); if it declines the lower class it is out; withdrawn after 1 June but before round 1: its place stays
  empty and next season one team fewer goes down.
- Implemented by: `leagueWithdrawnLast` = **true** (SVW preset: withdrawn teams ranked last). Phase 6: `zones.ts`
  marks every withdrawn row RELEGATION **in addition** to the relegation places and whatever the division's slots
  (also 0); the relegation places go to the last active rows. The § 15 (6) borders follow
  (`decidingBorders(slots, activeCount)`). The rollover relegates a withdrawn team (`Team.active` false) into the
  division below in addition (notice WITHDRAWN_RELEGATED); the capacity check of that division allows one more team
  per withdrawn arrival (`withdrawnIn`, S. 2 "mit einer Mannschaft mehr"). In the lowest division it leaves the season
  (LEAVES_DOWN, notice WITHDRAWN_LEAVES). S. 3 (it declines the lower class): the director's placement "does not
  enter". S. 4: a team withdrawn before round 1 (`withdrawnAfterRound` = 0) reduces its division's relegation count of
  this rollover by one (notice WITHDRAWN_BEFORE_START) — **the date condition "nach dem 01.06." is not modelled** (no
  withdrawal date is stored), and the reduction applies to the rollover at the end of the season the team withdrew
  from (its place stayed empty that season: the division had one team fewer all season).

**(4)** 1Verzichtet ein Aufsteiger auf den Aufstieg, steigt der erste Nichtaufsteiger als Nachrücker auf.
2Verzichtet auch der, wird die Zahl der Absteiger um 1 verringert. 3Verzichtet auch dieser steigt der 2. Nachrücker
auf.

- Reading: a declined promotion passes to the first non-promoted team; if that one declines too, one team fewer is
  relegated; if a further one declines, the second substitute goes up.
- Implemented by (phase 6, `rollover.ts` `computeMoves`): the declined promotion passes to the next eligible team of
  the table (S. 1, the Nachrücker; substitution `DECLINED`); if that Nachrücker is also in `declinedPromotions`, the
  promotion place closes and the division above relegates **one team fewer** (S. 2; `reprieves`, notice
  RELEGATION_REDUCED; the team the reduction keeps up is named); if **that** team waives staying up
  (`declinedReprieves`, S. 3 "dieser" = the team kept up by the reduction), it is relegated after all and the 2.
  Nachrücker goes up. The chain continues for further waivers. Club blocks (CLUB_TEAM) and joint teams (§ 7 (3))
  are passed over like a waiver. From the top division the reduction concerns a league outside the season: the place
  stays free (reprieve without a division).

## § 12 Mannschaftsmeldung

**(1)** 1Mannschaftskämpfe werden an acht Brettern ausgetragen. 2Der Kader einer Mannschaft besteht aus bis zu 16
Spielern in festgelegter Reihenfolge, wovon mindestens die ersten acht Spieler Stammspieler sein müssen. 3An den
ersten beiden Brettern der Ober- und Verbandsliga müssen zwei der fünf wertungszahlstärksten Spieler (DWZ vor ELO)
gemeldet werden. 4Es gelten die Zahlen des 01.August eines jeden Jahres. 5In der Ober- und Verbandsliga können die
Kader der Mannschaften um zwei jugendliche Ersatzspieler (die zu Beginn des Kalenderjahres in dem die Saison endet
das 20. Lebensjahr noch nicht vollendet haben) auf Platz 17 und 18 erweitert werden.

- Reading: 8 boards; a team's list holds **up to 16** players in a fixed order, of which **at least the first eight
  are regulars** (a minimum, not a maximum: more regulars are allowed); Ober-/Verbandsliga: the first two places
  must hold two of the club's five highest-rated players (DWZ before Elo, ratings of 1 August); Ober-/Verbandsliga
  lists may add two youth reserves (under 20) on places 17 and 18.
- Implemented by: `leagueSquadRules.maxSize` = **16**, `regularsPerTeam` = null (= the board count; the first N
  places must be regulars), `topBoards` = `{ count: null (off), pool: 5, referenceDate: null (= 1 August) }` (the
  Ober-/Verbandsliga divisions set `count: 2`), `youthExtraPlaces` = **0** (an Ober-/Verbandsliga division sets 2) —
  reader `src/lib/league/squad-rules.ts`, schema `src/lib/validations/league-squad-rules.ts`, division form. Phase 2
  (`team-lists.ts`, judged on every squad write by `judgeSquadWrite` in `squad-checks.ts`, class-i blocks the
  director accepts and a club admin is refused on): a team's list = its regulars in club-rank order, then its reserves
  by `reserveRank` (`SquadEntry.reserveTeamNumber` / `reserveRank`); SQUAD_LIST_TOO_LONG above `maxSize`, places
  beyond it allowed only for `youthExtraPlaces` reserves under 20 at the start of the calendar year the season ends in
  (S. 5, `isYouthPlayer`; an unknown birth date is no youth player); SQUAD_TOP_BOARDS_RATING: the first `count`
  places must hold `count` of the `pool` highest-rated players **of the team's list** (S. 3: "zwei der fünf
  wertungszahlstärksten Spieler" of the Kader of S. 2; DWZ before Elo: `ratingNational` > 0, else
  `ratingInternational`; the ratings stored on the entries — S. 4's 1 August is the club's input, not recomputed).
  "Mindestens die ersten acht … Stammspieler" is a minimum: no cap on regulars; SQUAD_TOO_FEW_REGULARS (fewer regulars
  than `regularsPerTeam`, null = the board count) is judged where the club says "this team plays with this list" —
  the participation confirmation (`participation-route.ts`; the director accepts it, an official is refused) — not
  on every intermediate squad write (a list is built entry by entry).

**(2)** 1Es dürfen nur solche Spieler gemeldet oder nachgemeldet werden, für die eine Spielberechtigung für den
betreffenden Verein vorliegt. 2Die Nachmeldung eines bislang nur in einer Mannschaft gemeldeten Ersatzspielers in eine
weitere, rangniedere Mannschaft ist nicht möglich, wenn der Spieler in der anderen, ranghöheren Mannschaft schon mehr
als dreimal nominiert (Erläuterung = auf dem Spielbericht notiert) wurde. 3Die Streichung eines Spielers ist nur
zulässig, wenn der Spieler in der laufenden Saison noch für keinen Mannschaftskampf in der betreffenden Mannschaft
nominiert war. 4Die Ummeldung eines Spielers innerhalb einer Mannschaft oder in eine andere Mannschaft ist nicht
statthaft. 5Die Nachmeldung eines spielberechtigten Spielers kann an beliebiger Stelle der Reihenfolge erfolgen.
6Nachmeldungen sind nur bis zur drittletzten Runde der jeweiligen Klasse zulässig. 7Nachmeldungen sind in der
Oberliga und in der Verbandsliga nur bis zum 31.12. möglich. 8Bei Nachmeldungen in der Ober- und Verbandsliga gilt §
12 Absatz (1) Satz 3, es gelten dann die Wertungszahlen des Nachmeldedatums. 9Im Laufe eines Spieljahres dürfen für
eine Mannschaft zu keiner Zeit mehr als 16 Spieler nominiert sein, es sei denn es gilt § 12 Absatz (1) Satz 5.

- Reading: only players eligible for the club; a reserve of one team cannot be added to a further, lower team once
  nominated **more than three times** in the higher one; a player can be removed only if never nominated for that
  team this season; no moving within or between teams; a late entry may go anywhere in the order; **late entries
  until the third-last round** of the class; Ober-/Verbandsliga only until **31 December** (and § 12 (1) S. 3 with
  the ratings of the entry date); never more than 16 on a team's list in the season (except 17 / 18).
- Implemented by (phase 3, `squad-window.ts` pure, `judgeSquadWrite` in `squad-checks.ts`):
  `leagueSquadRules.changeWindow` = `{ mode: "UNTIL_NTH_LAST_ROUND", lastRounds: 3, untilDate: null }` (S. 6: open
  while fewer than `rounds − lastRounds + 1` rounds of the division are played, i.e. closed once the third-last round
  is played; the reference rule of `feat/league-seasons:roster-window.ts`), `UNTIL_DATE` (S. 7: an Ober-/Verbandsliga
  division may set `untilDate` to 31.12; the SVW preset stays on the round rule, the help text names the date),
  `ALWAYS`, `DIRECTOR_ONLY`. **Deadline and window**: before round 1 of the team's division the season's
  `Event.squadDeadline` binds the initial lists (SQUAD_AFTER_DEADLINE, as before); from round 1 the division's window
  binds every change (the window of the division the entry's team plays in; an entry on no team: the deadline only).
  Outside the window a club admin's write is refused (plain 409 `squadWindowClosed`), the director gets the class-i
  block SQUAD_WINDOW_CLOSED (under `DIRECTOR_ONLY` the director passes, a club admin is always refused). From round 1
  a club-side change stays PENDING until the director decides (`lateApproval` = **true**, from § 6 (3): "Die
  endgültige Teilnahmeberechtigung wird von der zuständigen Spielleitung erteilt"; `lateApproval` false = approved
  at once) and is stamped `lateEntry`. S. 4 (no Ummeldung): once the team's division started, an entry leaving the
  team's list for another team, an entry already nominated for the team leaving its list (S. 3), and a change of
  the order of the entries on the list are SQUAD_MOVE_AFTER_START (`movedAfterStart`; class i, the director accepts
  it, e.g. a correction; a club admin is refused). S. 5: a late entry may go anywhere in the order — no placement rule. S. 8:
  the late entry's own ratings are those of the entry date (what the club enters); nothing extra is stored, the
  top-boards rule reads the entry's ratings. S. 2 (no reserve added to a lower team after more than three
  nominations) follows from S. 4 and the lock-in (§ 12 (3) S. 3), no own check. S. 3 (removal only if never
  nominated): `entryFielded` (A). S. 9: SQUAD_LIST_TOO_LONG. The text names **no mail**; the mails on a decision
  are a product decision (`notifyLateEntryDecision`, `league-mail.ts`: approval → the officials of every team of the
  divisions the club's teams play in, one mail per normalized address, in the deciding director's locale — users
  carry no locale; rejection → the club's CLUB_ADMINs; at most 3 per entry and hour).

**(3)** 1Spieler eines Vereins dürfen (abgesehen von Frauen- und Senioren-Mannschaftsmeisterschaften und jugendlichen
Ersatzspielern in der Ober- und Verbandsliga die auf Platz 17 und 18 gemeldet werden) für höchstens zwei Mannschaften
gemeldet werden. 2Stammspieler können nur in einer Mannschaft und als Ersatzspieler lediglich in einer ranghöheren
Mannschaft gemeldet werden. (Ausnahme sind die jugendlichen Ersatzspieler entweder in der Ober- oder der
Verbandsliga die auf Platz 17 und 18 gemeldet werden, diese dürfen in zwei Mannschaften als Ersatzspieler spielen).
3Nach dreimaliger Nominierung eines Spielers in einer ranghöheren Mannschaft erlischt die Teilnahmeberechtigung
während des Spieljahres in der ranghöheren Mannschaft. 4Diese Regelung gilt nicht im Falle einer zulässigen,
erfolgten Streichung des Spielers in einer rangniederen Mannschaft. 5Die Teilnahmeberechtigung für alle
Mannschaftswettkämpfe auf Verbands-, Bezirks- und Kreisebene erlischt nach dreimaliger Nominierung in der 1.
Schach-Bundesliga, in der 2. Schach-Bundesliga bzw. in der Baden-Württemberg-Liga.

- Reading: a player is on **at most two** team lists of the club; a regular in **one** team only, and a reserve
  **only in a higher** team; after the **third** nomination in a higher team the eligibility ends for the season.
  Note on the source text: Satz 3 literally says the eligibility ends "in der ranghöheren Mannschaft"; Satz 4
  ("Streichung … in einer rangniederen Mannschaft") and the common Festspielen rule read it as the **lower** team —
  the implementation follows that reading (lock-in to the higher team). Three nominations in the 1st / 2nd
  Bundesliga or the BW-Liga end the eligibility for every Verband / Bezirk / Kreis match.
- Implemented by (phase 2): SQUAD_TOO_MANY_TEAMS (replaces A's SQUAD_MAX_ROSTERS): one person on more than
  `maxTeamsPerPlayer` = **2** team lists of the season (every club's lists, `isSamePerson`; the smallest value of the
  divisions involved), or a regular of more than one team. SQUAD_RESERVE_NOT_HIGHER (`reserveOnlyHigher` = **true**):
  a reserve only in a higher-ranked team than the one the person is a regular of — two divisions compared by
  `leagueLevel` (1 = top), one division by club team number (I above II). The lock-in (S. 3, the reading above):
  `leagueLineupRules.lockInAppearances` = **3** and the lineup rule `lockIn` (`lineup-rules.ts`): a reserve
  nominated 3 times in the higher team he is a reserve of is no longer eligible in the lower team he is a regular of;
  a nomination = a lineup naming him (the match report, with or without a result; not a lineup held with open
  blocks; earlier by date when both matches are dated: `crossTeamFactsOf`, `lineup-load.ts`); the value is the
  division's of the team being seated. Eligibility for a match is the team's list only (lineup rule `teamList`,
  LINEUP_NOT_ON_TEAM_LIST: regular or reserve of that team; A's "a regular plays in every higher team" and "a
  substitute plays anywhere" are gone). Not modelled: the youth reserves' exception to the two-lists limit
  (parenthesis of S. 1 / 2), S. 4 (a struck regular), the Bundesliga / BW-Liga nominations (S. 5).

**(4)** 1Ein Spieler ist an einem Spieltag nur für eine Mannschaft teilnahmeberechtigt. 2Für Mannschaftskämpfe
(abgesehen von Frauen-, Jugend- und Senioren-Mannschaftsmeisterschaften) gelten Samstag und Sonntag an einem
Wochenende als ein Spieltag. 3Bei Terminverlegungen ist zusätzlich der ursprünglich angesetzte Spieltag maßgebend.

- Reading: one team per player and match day; Saturday + Sunday of a weekend are one match day; after a
  postponement the original day counts too.
- Implemented by (phase 4): lineup rule `sameDay` (`lineup-rules.ts`): `spieltagOf` / `spieltagKeys` — Saturday and
  Sunday of a weekend are one Spieltag (league time zone) unless the division's lineup value `weekendIsOneDay` is
  off (women's, youth, seniors' championships; S. 2), and a postponed match counts on its date **and** on
  `TeamPairing.postponedFrom` (S. 3); two matches share a Spieltag when their key sets meet
  (`crossTeamFactsOf`, `lineup-load.ts`). Only a lineup of **another** team counts (S. 1 "nur für eine Mannschaft":
  the same team twice on a weekend, a double round, is no breach; `CrossTeamFacts.sameDayByTeam`). Judged at the
  lineup and again when a result is reported (`recordReportFindings`, stage `report`).

## § 13 Mannschaftsführer

**(1)** 1Jede Mannschaft benennt einen Mannschaftsführer. 2Der Mannschaftsführer kann seine Funktion auf eine andere
Person übertragen. 3Während des gesamten Mannschaftskampfes muss pro Mannschaft eine Person mit der Funktion des
Mannschaftsführers im Turnierareal anwesend sein. 4Aufgaben des Mannschaftsführers sind insbesondere:
a) nominieren der eigenen Mannschaft (die Mannschaftsnominierung muss der Reihenfolge der Mannschaftsmeldung
entsprechen);
b) prüfen der gegnerischen Mannschaftsnominierung (Mannschaftsführer sind berechtigt, von den gegnerischen Spielern zu
verlangen, dass sich diese durch Vorlage des Personalausweises oder sonst wie ausweisen; ist dies nicht möglich, ist
das Spiel unter Vorbehalt bis zur Klärung der Identität auszutragen);
c) Wahrnehmung des Rechts, seinen Spielern zur Abgabe oder Annahme eines Remisangebots zu raten; zur Bewertung der
betreffenden Stellung darf er sich dabei nicht äußern;
d) das Mitunterzeichnen des Spielberichts;
e) der Mannschaftsführer der gastgebenden Mannschaft meldet das Ergebnis des Mannschaftskampfes am gleichen Tag der
Spielleitung auf einem Spielberichtsvordruck; er muss das Ergebnis des Mannschaftskampfs und der einzelnen Bretter bis
zu einem festgesetzten Zeitpunkt melden, wenn dies verlangt wird.

- Reading: each team names a captain (may delegate); the lineup must follow the order of the team list (a); the
  opponent's lineup is checked, an unclear identity is played under protest (b); both captains sign the report (d);
  **the home captain reports the result the same day** (e), match and boards by a deadline when required.
- Implemented by: captains as accounts (`TeamOfficial` CAPTAIN / DEPUTY, A); (a) lineup rule `boardOrder`; (e)
  `leagueReportEntrySide` = **HOME** (SVW preset), `leagueEntryWindowHours` (the deadline), new
  `leagueReportMode` = **DIRECT** (the home captain's report decides; the other side may still dispute). Phase 4
  (`match-report.ts` `reportTransition`, one state machine for the three modes): DIRECT — a captain's complete
  entry goes to CONFIRMED **by rule** (`confirmedAt` stamped, `confirmedById` null, trail `byRule`; `confirmedByRule`):
  it does not hold the round; the entering side may correct it, the other side cannot confirm it
  (REPORT_COUNTS_AS_REPORTED) but may dispute it — also on a completed round (`disputeOnCompletedRound`; the round is
  not reopened, the director decides) — which moves it to DISPUTED (holds the round again); the other team gets a
  "result reported" mail. CONFIRM — as before (the opponent confirms). DIRECTOR — the entry stays ENTERED until the
  director approves; the other side cannot confirm (REPORT_DIRECTOR_APPROVES), may dispute; the directors get a
  "to approve" mail. Public tables: a by-rule CONFIRMED report is "awaiting approval" like a confirmed one
  (`AWAITING_APPROVAL_STATUSES`): counted and marked "unconfirmed" with `leagueReleaseResults` on (the default),
  held back with it off.

**(2)** 1Der Mannschaftsführer hat nicht das Recht, einem Spieler zur Stellung eines bestimmten Antrags zu raten oder
selber im Namen eines Spielers Anträge zu stellen, davon ausgenommen ist Abs. (1) Buchst. c). ²Ergebnisabsprachen mit
der gegnerischen Mannschaft sind unzulässig. ³§ 13a Satz 4 und 5 gilt entsprechend.

- Reading: conduct rules (no claims on a player's behalf, no result agreements).
- Implemented by: not a software rule.

## § 14 Durchführung der Wettkämpfe

**(1)** 1Pflichten des gastgebenden Vereins: a) Bereitstellung eines geeigneten Spiellokals mit ausreichender
Heizung, Beleuchtung und Belüftung; b) Bereitstellung von ausreichendem, geeignetem Spielmaterial; c) Bereitstellung
von Getränken. d) Öffnung Spiellokal mindestens 15 Minuten vor Spielbeginn ²Schwierigkeiten, die sich aus der
Vernachlässigung dieser Pflichten ergeben, gehen immer zu Lasten des gastgebenden Vereins. ³Bei schweren Verstößen
kann die zuständige Spielleitung das Resultat des gastgebenden Vereins kürzen und das Resultat des Gegners erhöhen.

- Reading: duties of the host club; the director may adjust the score after serious breaches.
- Implemented by: the director's official score (`BoardPairing.officialResult`) / `TeamPenalty`.

**(2)** 1Der Gastverein hat an den Brettern mit ungeraden Zahlen Weiß. 2Werden Wettkämpfe an einem neutralen Ort
ausgetragen, wird der in der Paarungstabelle an zweiter Stelle genannte Verein als Gastverein behandelt.

- Reading: the away team has White on the odd boards; at a neutral venue the second-named team is "away".
- Implemented by: `colorForHome` = BLACK on board 1 (team colour settings, not a league setting).

**(3)** 1Fehlen zu Beginn eines Kampfes Spieler, so können die betreffenden Bretter unter Namensnennung unbesetzt
bleiben oder die nachfolgenden Spieler aufrücken und Ersatzspieler nominiert werden. 2Sind nicht genügend
Ersatzspieler verfügbar, dürfen die nicht besetzten Bretter am Schluss mit "entfällt" gekennzeichnet werden. 3Die
schriftlich dem Schiedsrichter abgegebene Mannschaftsnominierung kann nur dann, vor ihrer Verlesung, korrigiert
werden, wenn festgestellt wird, dass sie nicht den Regelungen der WTO entspricht. 4Erscheint ein Spieler innerhalb
einer Saison, innerhalb einer Mannschaft, zweimal nicht innerhalb der Verspätungszeit und verliert somit trotz
Namensnennung kampflos, verliert er seine Teilnahmeberechtigung für diese Mannschaft in dieser Saison.

- Reading: missing players — boards stay empty under the player's name, or later players move up and reserves are
  nominated; boards left empty for lack of reserves are the **last** ones ("entfällt"); a lineup handed in can be
  corrected before it is read out only when it breaks the WTO; a player who **twice** in a season, within one team,
  does not appear in time (forfeit despite being named) loses the eligibility for that team for the season.
- **The number in § 14 (3): 2** (Satz 4, "zweimal"). The WTO names **no cap on the number of forfeited / empty
  boards** of a match here; the match-level limit is § 15 (3): fewer than **four** players at the boards = the match
  is lost 0:8.
- Implemented by: lineup rules `emptyNotLast` (S. 2), `forfeitCap` = **2** (SVW preset and lineup-rules reader
  default). Phase 4 (S. 4): `forfeitCap` counts the player's forfeits **for this team** (club team number) in the
  season's other matches — a seat naming him whose board his side lost by forfeit (`earlierForfeitsByTeam`,
  `crossTeamFactsOf`) — and fires **at** the cap, at the next nomination (this board's own forfeit is not counted).
  The old rule (earlier forfeits season-wide + this board's, above the cap) is gone; the Portal64 oracle keeps two
  named differences (P20). The current opponent is not left out (the text does not leave him out). Under WARN a
  finding, under HOLD / the director's submission a block. The § 15 (3) four-player limit: `minPlayers` (§ 15 (3)).

**(4)** 1Die festgelegten Termine sind einzuhalten. 2Von der zuständigen Spielleitung kann ein angesetztes Spiel in
Ausnahmefällen auf einen anderen Termin verlegt werden. 3Bei einer Terminverlegung auf Antrag ist der Antragsteller
dem Gegner zum Ersatz der schon entstandenen Kosten verpflichtet. 4Terminverlegungen sollen den Beteiligten
mindestens 20 Tage vor den neuen Terminen bekannt gegeben sein. 5Anträge auf Terminverlegung sollen mindestens 30
Tage vor dem angesetzten Termin gestellt werden.

- Reading: dates are binding; the director may move a match in exceptional cases; the requesting club pays the
  opponent's costs; a move should be announced ≥ 20 days before the new date, a request made ≥ 30 days before the
  original date ("soll" — a recommendation).
- Implemented by: `PostponementRequest` flow (director decides, `postponement.ts`), `postponeNoticeDays` (class-i
  block). The 20 / 30 days are "soll" rules: not preset (the director may set `postponeNoticeDays`).

**(5)** 1Sofern Spieler an einem übergeordneten Turnier oder einer offiziellen Veranstaltung des SVW oder DSB
teilnehmen und der Termin mit der Verbandsspielrunde kollidiert, können Mannschaften oder die betreffenden Spieler
vor- oder nachspielen. 2Hierunter fallen generell keine Mannschaftskämpfe anderer Klassen (abgesehen von
Frauen-Mannschaftsmeisterschaften). 3Die zuständige Spielleitung hat auf rechtzeitigen Antrag (mindestens 15 Tage vor
dem offiziellen Termin) des Vereins für eine rasche Regelung zu sorgen. 4Wenn keine einvernehmliche Lösung zustande
kommt muss die Spielleitung den Termin mit einer Frist von 20 Tagen festlegen.

- Reading: players at a higher-level event may play earlier / later; request ≥ 15 days before; without agreement the
  director sets the date with 20 days' notice.
- Implemented by: the postponement flow (director's decision); no automatic rule.

**(6)** 1Unerledigte Partien und Mannschaftskämpfe sind in jedem Fall bis zur nächsten Runde zu beenden.
2Einzelne Partien oder Mannschaftskämpfe der letzten Runde dürfen nicht verlegt werden.

- Reading: an unfinished (postponed) match must be finished **before the next round**; matches of the **last round
  cannot be postponed**.
- Implemented by: `leagueLineupRules.postponePastNextRound` = **true**, `postponeLastRound` = **true** (values,
  reader, schema, form in phase 1). Phase 7 (`postponementRuleBlocks`, `loadPostponementSchedule`): class-i blocks the
  director accepts, judged at a direct postpone and at the approval, named on a request — POSTPONEMENT_LAST_ROUND
  (S. 2: a last-round match is not moved, earlier or later: "verlegt" has no direction) and
  POSTPONEMENT_PAST_NEXT_ROUND (S. 1: a new league day after the next round's match day; the same day passes; no
  match day set for the next round = no block). Divisions of a league season only. The mails to the teams, clubs and
  directors (`postponement-mail.ts`) are a product decision, not WTO.

**(7)** 1Die Zusammengehörigkeit einer Mannschaft soll nach außen durch gemeinsame Merkmale ersichtlich sein. …
(dress code; not quoted further: no software rule).

## § 15 Punktwertung

**(1)** 1Es gilt folgende Mannschaftswertung:
• gewonnen (mehr Brettpunkte als die gegnerische Mannschaft): 2 Punkte
• unentschieden (beide Mannschaften erzielen gleich viel Brettpunkte): 1 Punkt
• verloren (weniger Brettpunkte als die gegnerische Mannschaft): 0 Punkte.

- Reading: match points 2 / 1 / 0.
- Implemented by: `pairingsAccordingTo` = MATCH_POINTS_2_1_0 (SVW preset).

**(2)** 1Ergibt sich beim Endstand in der Tabelle Punktgleichheit mehrerer Mannschaften, entscheiden die Brettpunkte
(Sieg 1, Remis ½, Verlust 0). 2Wird in der Endtabelle auch hier Gleichstand erreicht, entscheiden aus den direkten
Begegnungen primär die Mannschafts-, sekundär die Brettpunkte und dann die Berliner Wertung. ³Führt auch diese zum
Gleichstand, entscheidet das Los.

- Reading: tie order after match points: **board points**; then, **from the direct encounters** of the tied teams,
  first their match points, then their board points, then **the Berlin count** (of those direct encounters); then lot.
- Implemented by: tiebreak chain `TEAM_GAME_POINTS` → `TEAM_DIRECT_ENCOUNTER {miniTable: true}` (the tied group's
  mini-table: match points, then board points of the matches between them) → `TEAM_BERLIN` (no parameter = the
  direct encounters of the tied group since phase 1; `{allMatches: true}` = every match) — SVW regulation preset and
  SVW tiebreak preset (`regulation-presets.ts`, `tiebreak-presets.ts`, `src/lib/tiebreak/team-berlin.ts`).

**(3)** 1Tritt eine Mannschaft nicht an oder erscheint sie mit weniger als vier Spielern an den Brettern, ist der
Kampf für sie als verloren und für den Gegner als gewonnen zu werten bei einem Brettpunktverhältnis 8:0
(Partieresultat jeweils +:- zugunsten des Gegners). 2Treten beide Mannschaften nicht an, wird der Kampf für beide als
verloren gewertet (Partieresultat jeweils -:-, Gesamtresultat 0:0). 3Bei fehlerhafter Reihenfolge haben alle gemäß
ihrer gemeldeten Reihenfolge zu tief nominierte Spieler ihre Partien verloren (Partieresultat jeweils -:+). 4Wird
bei einer Spielverlegung ein Spieler am ursprünglichen und am verlegten Spieltag in zwei Mannschaften nominiert, gilt
er in der Mannschaft als falsch nominiert, welche zum späteren Termin spielt, alle gemäß ihrer gemeldeten Reihenfolge
zu tief nominierte Spieler haben ihre Partien verloren (Partieresultat jeweils -:+). 5Dies muss von der zuständigen
Spielleitung korrigiert werden. 6Die DWZ-Auswertung erfolgt jedoch auf Grundlage der realen Partieergebnisse.

- Reading: a team not appearing or with **fewer than four players** loses 0:8 (every board +:- for the opponent);
  both absent = 0:0 with -:- boards; a wrong order: every player nominated too low loses his game (-:+); a player
  named on the original and the postponed day in two teams counts as wrongly nominated in the later match; the
  director corrects it; DWZ is rated on the real results.
- Implemented by (phase 4): the match is played and corrected afterwards = violation mode `WARN`
  (`leagueLineupRules.violations`, default): a captain's lineup that breaks a rule is accepted, the boards are built,
  the breaches are stored as findings (`MatchLineup.findings`, `lineup-findings.ts`) and the directors are mailed;
  only impossible lineups are refused (the same player twice, a player on no list of the club — 409
  `lineupNotOnClubList` —, the existing hard refusals). `HOLD` = the old behaviour (held for the director, no
  boards). DWZ reads `result`, the corrections are `officialResult` (S. 6).
  - S. 1 (fewer than four players at the boards → 0:8): lineup value `minPlayers`, **default half the boards rounded
    up** (§ 15 (7): 4 of 8; `wtoMinPlayers`; an explicit null = off). At the lineup a finding / block; when results
    are written (a captain's entry, the director's entry or corrections, an offline push re-check without the
    sanction) the players **at the boards** are counted (a seat whose board the side did not lose by forfeit,
    `playersAtBoards`). Under WARN, exactly one side short: every board's official score becomes a forfeit win for
    the opponent (`shortSideOfficialResults`), the finding marked `sanction: "applied"`; the director lifts it by
    clearing the official score (`sanction: "lifted"`, never applied again). Under HOLD, or both sides short, the
    finding only.
  - S. 2 (both absent → 0:0 -:-): no automatic rule (a double no-show is the existing `teamMatchUnplayed`; "both
    short" is not "both absent": left to the director).
  - S. 3 (wrong order: every player nominated too low loses -:+): findings `boardOrder` / `tooHigh`; S. 5 ("Dies
    muss von der zuständigen Spielleitung korrigiert werden"): the director's **one click** (review of phase 4) —
    `POST team-matches/[matchId]/report` `{ action: "sanction", side, lift? }`, the button in the match report
    dialog with the consequence spelled out before he confirms. "Zu tief nominiert" = a player who sits below a
    player who ranks after him on the team's list (`nominatedTooLow`, `sanctions.ts`); exactly those boards get
    the official score -:+. Never automatic, never by a captain; lifted the same way (or by clearing the official
    score; a board cleared to NOT_PLAYED lifts it too). The finding records `sanction`, `sanctionById`,
    `sanctionAt`, `sanctionBoards`; the trail's `official` step carries `meta.sanction`.
  - S. 4 (a player named on the original and the postponed day in two teams): the `sameDay` finding lands on
    the match **played at the later date** only (`sameDayWrongHere`: the two matches share the Spieltag only
    through an original day, `SameDayConflict.postponedOnly`); its sanction is the § 15 (4) one (below) — the
    text calls him "falsch nominiert"; read as not eligible in that team.
  - S. 1 vs S. 5: S. 1 is applied automatically under WARN and can be lifted (S. 5 read as covering S. 3 / S. 4).

**(4)** 1Nominiert eine Mannschaft auf dem Spielbericht einen oder mehrere nicht teilnahmeberechtigte Spieler, ist
der Mannschaftskampf für sie mit 0:8 als verloren und für den Gegner mit 8:0 als gewonnen zu werten (Partieresultat
jeweils +:- zugunsten des Gegners). 2Dies muss von der zuständigen Spielleitung korrigiert werden. ³Wird ein Spieler am
selben Spieltag (außer bei Spielverlegung, siehe § 15 (3) Satz 4) in zwei verschiedenen Mannschaften nominiert, gilt
er in der Mannschaft als teilnahmeberechtigt, in der er tatsächlich gespielt hat, ansonsten nur in der rangniedrigeren
Mannschaft.

- Reading: an ineligible player on the report = the match lost 0:8, corrected by the director; a player named twice
  on one day is eligible where he actually played, else only in the lower team.
- Implemented by (phase 4): lineup rules (`notApproved`, `notValid`, `teamList`, `lockIn`, `sameDay`, `forfeitCap`)
  as findings under WARN (`notInSquad` — a player on no list of the club — is refused for a captain; the director
  may accept it). S. 1 / S. 2: the 0:8 is the director's **one click** (review of phase 4; `sanctionPlan`,
  `INELIGIBLE_RULES`): every board of the match a forfeit win for the opponent (official score; the played results
  stay, § 15 (3) S. 6), liftable; not automatic, not for captains. A side with both an eligibility and an order
  finding: § 15 (4) wins (the whole match). S. 3: the `sameDay` finding lands on the wrong nomination only
  (`sameDayWrongHere`, `lineup-rules.ts`): where he **actually played** (a game at the board, not a forfeit) he is
  eligible; played in neither (or in both, a weekend) → only in the **lower-ranked** team (`compareTeamRankFacts`:
  the division's level, then the club team number — the squad rules' comparison); a postponement → S. 4 above. At
  the lineup the played games are not known yet: the report stage judges the cross-team rules again and replaces
  their open lineup-stage findings, and a report re-judges, after its commit, every match it shares a Spieltag
  nomination with (`recheckSameDayPartners`). The lock-in (§ 12 (3)) and the forfeits are judged again with the
  nominations and results as they stand when a result is reported (`recordReportFindings`).

**(5)** 1Besetzt eine Mannschaft ein Brett nicht, wird die Partie an diesem Brett für die betreffende Mannschaft als
verloren gewertet (Partieresultat -:+). 2Besetzen beide Mannschaften das gleiche Brett nicht, wird dieses Brett für
den Kampf nicht gewertet (Partieresultat -:-).

- Reading: an empty board is lost by forfeit; both empty = not scored (-:-).
- Implemented by: lineup rule `emptyNotForfeit`; `buildMatchBoards` (forfeit boards); a board both sides leave
  empty gets no row (not scored).

**(6)** 1Bei jedem von einer Mannschaft entweder durch Nichtantreten der gegnerischen Mannschaft oder durch
Nominierung von einem oder mehreren nicht teilnahmeberechtigten Spielern in der gegnerischen Mannschaft mit 8:0
gewonnenem Kampf müssen in der Abschlusstabelle bis zu 3½ Brettpunkte abgezogen werden, wenn es sich um Titel, Auf-
oder Abstieg handelt und Mannschaften dadurch nach Brettpunkten gleichziehen können, jedoch bleiben mindestens die
tatsächlich erspielten Brettpunkte erhalten.

- Reading: for every match won 8:0 because the opponent did not come or fielded an ineligible player, up to 3½ board
  points are deducted in the **final** table when **title, promotion or relegation** is at stake and teams could
  draw level on board points; at least the board points actually played are kept.
- Implemented by: `leagueForfeitDeduction` = **true**, `leagueDeductionTitle` = **true** (the text names "Titel":
  the border after the first place counts; SVW preset and migration), `final-table.ts`,
  `src/lib/tiebreak/league-options.ts`. Phase 4 review: the deduction reads the score the table counts
  (`boardScoringResult`): a match the director scored n:0 through the official score — § 15 (3) S. 1 (fewer than
  half the boards: in S. 1's sentence with "tritt nicht an", read as Nichtantreten) or § 15 (4) (an ineligible
  player) — shows the loser at no board and counts like a match not come to; an n:0 played over the board does not.
  "Mindestens die tatsächlich erspielten Brettpunkte": the floor is the larger of the smallest win and the board
  points the winner won in games played at the board (`teamPlayedBoardPoints` over the played `result`). Any other
  whole-match official n:0 of the director counts the same way (the overlay does not store its reason).

**(7)** 1Wenn die Mannschaftsstärke laut Ausschreibung weniger als acht Spieler beträgt, sind alle vorgenannten
Punkte analog anzuwenden.

- Reading: with fewer than eight boards, everything above applies proportionally (e.g. 8:0 → n:0, 3½ → n/2 − ½,
  four players → half the boards).
- Implemented by: the deduction scales with `boardCount` (`league-options.ts`); `regularsPerTeam` null = the board
  count; the four-player limit: `minPlayers` defaults to half the boards rounded up (`wtoMinPlayers`, phase 4).

## § 17 Württembergische Frauen-Mannschaftsmeisterschaften (WFMM) — the parts about guests

**(2)** 1Die Vereine melden zum festgesetzten Termin pro Mannschaft vier Stammspielerinnen und bis zu 12
Ersatzspielerinnen. 2Nach diesem Termin kann die Meldung nicht mehr geändert oder ergänzt werden. 3Es dürfen pro
Runde höchstens zwei Spielerinnen mit Gastspielgenehmigung nominiert werden. 4Gastspielgenehmigungen werden nur
anerkannt, wenn der abgebende Verein selbst keine Mannschaft im Spielbetrieb der Frauen-Mannschaftsmeisterschaften
(Württembergische Frauen-Mannschaftsmeisterschaft, Frauen-Regionalligen, Frauen-Bundesligen) gemeldet hat. 5Die
Erteilung einer Gastspielgenehmigung ändert nicht die Vereinszugehörigkeit. 6Wenn ein Verein für eine Spielerin eine
Gastspielgenehmigung erteilt, bleibt diese Spielerin weiterhin Vereinsmitglied und startet in Einzelmeisterschaften,
Einladungsturnieren, Mannschaftskämpfen der Männer, der männlichen bzw. weiblichen Jugend und bei der
Frauen-Mannschaftsmeisterschaft der Landesverbände als Vertreterin ihres Heimatvereines. 7Die Spielerin, die von
ihrem Verein eine Gastspielgenehmigung für eine andere Frauen-Vereins-Mannschaft erhält, ist aber im Bereich der
Frauen-Mannschaftsmeisterschaften (auch Blitz) nur noch für den Gastverein spielberechtigt.

- Reading: women's league: 4 regulars + up to 12 reserves per team, no changes after the deadline; **at most two
  guest players per round**; guest permissions only from clubs without a women's team; the guest stays a member of
  her club elsewhere but plays women's team events only for the guest club.
- Implemented by: `leagueLineupRules.guestsPerMatch` (default **null** = no per-match limit; a WFMM division sets 2;
  moved from `Event.squadGuestQuota` in phase 1), lineup rule `guestQuota`. For the men's WMM the WTO knows no
  guests (§ 6 (1): a player plays only for the club holding his Spielberechtigung):
  `leagueSquadRules.guestMax` = **0** (guests on a team's list: SQUAD_TOO_MANY_GUESTS, phase 2). A WFMM division sets `maxSize` 16,
  `regularsPerTeam` 4 (its board count), `changeWindow.mode` = the deadline only.

**(3)** 1Jede Mannschaft besteht aus vier Spielerinnen. 2Es müssen mindestens zwei Spielerinnen zu einem
Mannschaftskampf antreten.

- Reading: 4 boards; at least two players must appear.
- Implemented by: `boardCount` 4; `minPlayers` 2 (the default for four boards since phase 4: half the boards).

## Related paragraphs cited above

- **§ 6 (1)** 1An offiziellen Meisterschaften des SVW, seiner Untergliederungen und der WSJ darf ein Spieler nur für
  den Verein teilnehmen, bei welchem er eine Spielberechtigung besitzt. … 3Ausnahmen sind: a) die WSMM (vgl. § 16),
  b) die WFMM (vgl. § 17), c) Spieler, die in Spielgemeinschaften (§ 7) gemeldet werden oder d) Turniere bei welchen
  es diese WTO explizit regelt. — Reading: no guests outside the stated exceptions → `guestMax` 0.
- **§ 6 (3)** 1Die endgültige Teilnahmeberechtigung wird von der zuständigen Spielleitung erteilt, wenn der
  Qualifikant die jeweiligen Anforderungen dieser WTO oder der Ausschreibung erfüllt. — Reading: the director
  grants eligibility → `lateApproval` true (squad entries approved by the director, A's PENDING / APPROVED flow).
  Participation (phase 3): a team's CAPTAIN / DEPUTY, or a CLUB_ADMIN of a delegated team, confirms it on
  `PUT /api/league/teams/[teamId]/participation` (the director keeps `PUT /api/tournaments/[id]/teams/[teamId]/participation`);
  after `Event.participationDeadline` or with too few regulars only the director accepts it; the readiness panel of
  round 1 of a lineup division names the unconfirmed teams (TEAM_PARTICIPATION_UNCONFIRMED, a notice, generation is
  not blocked).
- **§ 16 (1)** 2Es dürfen Spielgemeinschaften gebildet werden. — (seniors: joint teams allowed at any level).

## What the text settles against the port plan

| Plan / task assumption | WTO text | Consequence |
|---|---|---|
| the strike counts the matches a team "came to" (phase 2b `teamAppeared`: a forfeit win against a seated opponent counted) | § 8 (2) S. 4 "regulär beendet" | only completed matches with a game at the board (or a result without boards) count; a forfeit win no longer (phase 5) |
| § 8 (2) forfeit rest: every board -:+ (phase 5 brief) | S. 6 "nicht gespielten **oder nicht beendeten** … Partieresultat jeweils -:+" | an unfinished match's games already played keep their result as played (DWZ, S. 5) and get the forfeit as their official score; a lineup division with no lineup on either side has no player to seat — the match is scored n:0 without boards (`TeamPairing.withdrawalForfeit`) |
| § 8 (2) for every team division (phase 5 brief: "Not a round robin: keep today's behaviour") | S. 4 "bei einem Rundenturnier" | the treatment block and the forfeit write-out are RR_TEAM only; the strike itself stays on every team division with a threshold (phase 2b behaviour) |
| § 14 (6): moving a match earlier is no postponement (phase 7 brief) | S. 2 "dürfen nicht **verlegt** werden" (§ 14 (4): "auf einen anderen Termin verlegt"; § 14 (5) "vor- oder nachspielen") | POSTPONEMENT_LAST_ROUND also for an earlier date; S. 1 can only be breached by a later date |
| § 14 (6) S. 1: "before the next round" (phase 7 brief) | "bis zur nächsten Runde zu beenden" | a date on the next round's day passes; only a later day is blocked |
| § 14 (3) names a forfeit cap | § 14 (3) S. 4 names **2** (two no-shows in one team = eligibility for that team ends) | `forfeitCap` 2, counted per team, at the cap, at the next nomination (phase 4; Portal64 P20) |
| a player is eligible for one team per Spieltag (phase 4 brief) | § 12 (4) S. 1 "nur für **eine** Mannschaft" | only another team's lineup on the Spieltag counts: two matches of the same team on a weekend are no breach (phase 4) |
| § 15 (3): fewer than half the boards = 0:8 (phase 4 brief) | S. 1 "weniger als vier Spielern" (8 boards), § 15 (7) proportional | `minPlayers` default = half the boards rounded up; automatic only under WARN and for one short side; S. 3 / S. 4 / § 15 (4) applied by the director's one click (S. 5, § 15 (4) S. 2: the consequence is fixed, the director applies it) |
| a player named for two teams on one Spieltag: both nominations breach (phase 4 first cut) | § 15 (4) S. 3: eligible where he actually played, else only in the lower-ranked team; § 15 (3) S. 4: a postponement — wrong in the later match | the `sameDay` finding lands on the wrong side only, judged again at report time (phase 4 review) |
| the § 15 (6) deduction counts only matches not come to (phase 2b) | § 15 (6): "durch Nichtantreten … oder durch Nominierung von … nicht teilnahmeberechtigten Spielern" | an official n:0 counts too; the played board points are kept (phase 4 review) |
| report mode DIRECT: the result counts without hold-back (phase 4 brief) | § 13 (1) e: the home captain reports the result; nothing on publication | a by-rule CONFIRMED report counts like a confirmed one: shown "unconfirmed" with the release flag on (default), held back with it off until approval |
| "first 8 (= boards) are regulars" | "**mindestens** die ersten acht Spieler Stammspieler" | `regularsPerTeam` is a minimum: no SQUAD_TOO_MANY_REGULARS; SQUAD_TOO_FEW_REGULARS at the participation confirmation (phase 2) |
| late entries "with approval, clubs informed" | § 12 (2): only "bis zur drittletzten Runde" (Ober-/Verbandsliga: 31.12.); no approval / mail in § 12 | approval from § 6 (3); the mail is a product decision, not WTO |
| joint teams not promoted | § 7 (3): no promotion **out of the Kreisklasse** only | `jointTeamsPromote` false is right for the Kreisklasse, not below it |
| lock-in "festgespielt after 3" | § 12 (3) S. 3: after the third nomination (literal "ranghöheren" — see note) | `lockInAppearances` 3, reading = lower team |
| top boards 2 of 5 (Ober-/Verbandsliga) | § 12 (1) S. 3–4, ratings of 1 August; late entries: ratings of the entry date (§ 12 (2) S. 8) | `topBoards {count null, pool 5}`; division sets count 2 |
| youth reserves | § 12 (1) S. 5: places 17 / 18 in Ober-/Verbandsliga | `youthExtraPlaces` (0; Ober-/Verbandsliga 2) with the under-20 check (phase 2); their exception to the two-lists limit (§ 12 (3) S. 1 / 2) not modelled |
| top boards: "2 of the **club's** 5 highest-rated" (phase 2 brief) | § 12 (1) S. 3 follows S. 2's "Kader einer Mannschaft": the five strongest of the **team's list** | the pool is the team's list (phase 2) |
| lock-in counts "appearances" (A: boards with a result) | § 12 (3) S. 3 "Nominierung"; § 12 (2) S. 2: "nominiert (Erläuterung = auf dem Spielbericht notiert)" | nominations = lineups naming the player, results or not (phase 2) |
| one squad deadline (A: `Event.squadDeadline`) | § 12 (2) S. 6 / 7: late entries until the third-last round (Ober-/Verbandsliga 31.12.) | the deadline binds the initial lists before round 1; the division's window from round 1 (phase 3) |
| a regular plays in every higher team, a substitute anywhere (A) | § 12 (1) S. 2 / § 12 (3) S. 2: a team plays from its own list (regulars, then reserves) | lineup rule `teamList` replaces `higherRegular` (phase 2) |
| late entries "only at the end of the list" (a common assumption) | § 12 (2) S. 5: "an beliebiger Stelle der Reihenfolge" | no placement rule for a new entry; moving the entries already on a started team's list is SQUAD_MOVE_AFTER_START (S. 4) |
| `relegationSlots` is a minimum, `targetSize` adds relegations (phase 2b `extraRelegations`) | § 11 (2) S. 6 "verringert sich die Zahl der Absteiger entsprechend"; § 11 (1) S. 3 "so viele …, dass … mit zehn Mannschaften spielt" | in a target-size division the count is what the target needs, between 0 and `relegationMax`; fewer teams coming down = fewer relegated, also below the nominal places (phase 6) |
| a withdrawn team takes a relegation slot (phase 2b `zones.ts`) | § 11 (3) S. 1–2: "gelten als Absteiger", the class below "dann mit einer Mannschaft mehr spielt" | relegated in addition to the places, also with 0 slots; the class below may exceed its target by one per withdrawn arrival (phase 6). In a target-size division the withdrawn team counts toward the size the target needs (S. 3 of § 11 (1) is a size rule) |
| § 11 (4): if the Nachrücker declines, "the next substitute moves up" (B's `resolveDeclines` reads S. 3 as a third team of the lower table) | S. 2 "Verzichtet auch der, wird die Zahl der Absteiger um 1 verringert. 3Verzichtet auch dieser …" | "dieser" = the team the reduction keeps in the upper class; only when it waives staying does the 2. Nachrücker go up (phase 6, `declinedReprieves`) |
| § 11 (3) S. 4 implemented as written (phase 6 brief) | "nach dem 01.06. …, jedoch vor der 1. Runde" | no withdrawal date is stored: a withdrawal before round 1 (`withdrawnAfterRound` = 0) reduces the relegations, whatever its date (phase 6) |
| `relegatedIn` with names (phase 6 brief: "number/names") | § 11 (1) S. 3, (2) S. 6–7 count teams | a number per division; the director adds the teams in the new season (phase 6) |
| carry the players' e-mail and account link into the new season (phase 6 brief) | § 12 (1): the list names players, nothing about accounts | `SquadEntry` has no account link (only `email`): the e-mail is carried, an account link cannot be — a player's `Player.userId` belongs to a division's Player row, created from the entry at the first lineup (phase 6) |
| § 11 (2) S. 8: "in einer elf bzw. zwölf Mannschaften umfassenden Gruppe steigen fünf Mannschaften ab" | read with S. 3 (ten teams) and S. 6 (fewer when fewer come down) | the five are the ceiling (`relegationMax` 5); the count is what the target of ten needs (phase 6). A group of 11 / 12 that needs fewer than five to be ten again relegates fewer — the director can relegate more by placements |
| a waived promotion passes to the next team once more (Phase 2 substitution: the Nachrücker waives → the third goes up) | § 11 (4) S. 2 "Verzichtet auch der, wird die Zahl der Absteiger um 1 verringert" | the Nachrücker's waiver closes the place and keeps a team of the division above up; the third team goes up only when that team waives staying (S. 3). A team not eligible (club team above, § 7 (3)) is passed over, its next team is the Nachrücker (phase 6; e2e `season-flow.spec.ts` changed with it) |
| Portal64 (oracle) marks the last active team unmarked when a team withdrew | § 11 (3) S. 1–2 | finding P21 in `docs/plans/team-leagues-diff-findings.md`: OpenPairing marks it relegated, verified per cell against the old rule; the § 15 (6) borders move with it (5 more residual P8 seasons) |
