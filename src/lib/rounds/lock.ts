/**
 * Round row locks — the serialization point for transactions that write rows
 * under an existing round or the round row itself.
 *
 * Global lock order (deadlock rule):
 *
 * 1. A tournament-wide operation (all rounds: reset, package round deletion,
 *    type conversion, TRF re-sync, backup restore, tournament DELETE, the
 *    implicit-stage stamp `ensureImplicitStage`, a player move — the rounds
 *    of BOTH tournaments, one tournament after the other in tournament-id
 *    order —, a player deletion — one player or all —, a team deletion)
 *    takes `lockTournamentRounds` (every round, ascending `roundNumber`, FOR
 *    UPDATE) first. A transaction that writes under several rounds takes
 *    `lockRounds` (the given rounds, ascending `roundNumber` then `id`, FOR
 *    NO KEY UPDATE) first (broadcast ingest; profile erasure, whose rounds
 *    may span tournaments; the late-entry bye writers, see below).
 * 2. Otherwise the Round row comes first: `lockRound` (or
 *    `lockRoundForResultWrite`), `lockRoundForDelete` (rounds DELETE, single
 *    scope), or an existing PENDING placeholder generation reuses (locked,
 *    Swiss) or discards (deleted, Swiss without a placeholder at read time and
 *    Swiss-team) as the first statement. Before any row under the round:
 *    Pairing, TeamPairing, BoardPairing, ResultSubmission, ResultDispute,
 *    ExcludedRound, BroadcastGame.
 * 3. Then the rows under the round.
 * 4. Player rows after the Round rows (step 1 or 2) and before the Tournament
 *    row. A transaction writes rows under a round only while it holds that
 *    round, so Player rows and the rows under a held round may come in either
 *    order. The writers that hold round or Tournament rows too: the player
 *    move (source rounds → every source player, `lockTournamentPlayers` →
 *    the moved players → ExcludedRound, forbidden pairs, check-ins,
 *    registrations → Tournament rows), the player deletion (all rounds → the
 *    player row(s) FOR UPDATE, `lockPlayersForDeletion` → Tournament row →
 *    the delete and its cascade), every generator's round-1 rating snapshot
 *    (`snapshotTournamentRatings`, after the placeholder step → new rounds →
 *    Tournament), the FK key share every pairing insert takes on the players
 *    it names (generation: new rounds → those players → Tournament), the
 *    players resort (every player, `lockTournamentPlayers` → their
 *    startingRank → Tournament: FIDE break-glass revoke, sortingDisplay), the
 *    Scheveningen auto-assign (every player, `lockTournamentPlayers` → the
 *    Tournament row, `lockTournamentRow`, where it meets round generation →
 *    the started rounds read → the groups of the players it holds), the
 *    player PUT with a FIDE break-glass (the player → the revoke), the
 *    manual pairing edit and the colour swap with a FIDE break-glass (round
 *    → pairings, key share on their players → the revoke), the forbidden
 *    pairs PUT (every player → the pair rows, key share on their players →
 *    the revoke), the unrated lottery (every player or every team → their
 *    ranks → Tournament), the team sort (every team → their ranks →
 *    Tournament: sortingDisplay), the profile erasure (`lockRounds` →
 *    ResultDispute → every player of each tournament involved, ascending
 *    tournament id → the profile's players), and the tournament-wide
 *    operations of ./tournament-wide.ts: reset (all rounds → every player
 *    FOR NO KEY UPDATE → Tournament), TRF re-sync (all rounds → every player
 *    FOR UPDATE → Tournament), backup restore and tournament DELETE (all
 *    rounds → every player and every Stage and Team row FOR UPDATE →
 *    Tournament; players first without a started round, stages and teams
 *    first with one — the order of the generation that can run then), team
 *    DELETE (all rounds → every player → the team FOR UPDATE → Tournament);
 *    the players, teams and rounds they create are new rows. Every other
 *    Player writer touches no Round or Tournament row in its transaction (or
 *    is one statement). A transaction that writes several Player rows of a
 *    tournament one by one (or with several `id IN (…)` statements) locks
 *    every player of the tournament in one statement first
 *    (`lockTournamentPlayers`: resort, manual seeding, rating-list update,
 *    unrated lottery, WAM group assignment, subgroup members, player move,
 *    profile erasure), so it never holds some of them while waiting for
 *    others; the same for Team rows (`lockTournamentTeams`: Swiss-team
 *    lottery, team sort). The one-statement lockers (those, the snapshot,
 *    `lockPlayersForDeletion`, the bulk updates) select by `tournamentId`
 *    with no ORDER BY and so take the rows in the same scan order.
 *    The other rows of a tournament that reference players (ForbiddenPair,
 *    Registration, CheckIn, MagicLinkToken) are outside the order: every
 *    writer of them that also takes the Tournament row (player move,
 *    forbidden pairs, reset, restore) locks the tournament's players first,
 *    so they meet at the Player rows.
 * 5. The Tournament row last (FIDE-mode revoke, Chess960 TOURNAMENT stamp,
 *    status / broadcast-revision updates — the reopen of a decided bracket
 *    takes it before its Stage row, src/lib/tournament-status.ts —, generation's `lockTournamentRow`
 *    in `markStageActive`, the player move's `lockTournamentRows`: source and
 *    destination, ascending `id`; the `lockTournamentRow` of the player and
 *    team deletions, the rounds DELETE, reset, TRF re-sync and restore).
 *    "Last" means: after the Tournament row a transaction takes no lock on a
 *    Round row, a row under a round or a Player row it does not already
 *    hold. Rows it holds already (the round a rounds DELETE locked and the
 *    rows under it, the rounds, players, stages and teams a tournament-wide
 *    operation locked, the player or team row a deletion locked — all
 *    deleted after the Tournament row) and rows it created itself (the
 *    Chess960 ROUND / GAME stamp of the new round) may still be written:
 *    nobody else can hold them. Stage rows come after the Tournament row
 *    where both are written (generation, conversion, the StageSlot rows a
 *    player or team deletion cascades to); restore and tournament DELETE are
 *    the exception below.
 *
 * Creating a NEW round needs no lock: nobody else can see its rows yet. A
 * PENDING placeholder that generation reuses or discards is an existing round
 * and comes first (step 2). A brand-new round has no round row another
 * transaction could meet it at; round-creating transactions meet the others
 * at the Tournament row instead: every one of them — all seven types, every
 * knockout configuration, round 2+ included — takes it at its Tournament step
 * (`markStageActive`) and holds it until commit (step 5, every side still
 * Tournament-last). Whichever reaches the row second refuses, each re-check a
 * new statement after the lock:
 * - Type conversion: `markStageActive` refuses with 409
 *   `typeChangedDuringGeneration` when the type is no longer the one it
 *   dispatched on; the conversion repeats its "no started round" guard after
 *   its Tournament and Stage writes (400 `cannotConvertWithRounds`).
 * - Player move: round-1 generation reads every player id of the tournament
 *   at the end of its prelude, before any engine input is built
 *   (`ctx.participantIds`); `markStageActive` re-reads them after its lock
 *   and refuses a changed set with 409 `participantsChangedDuringGeneration`
 *   (code PARTICIPANTS_CHANGED_DURING_GENERATION). The move locks the source
 *   and destination Tournament rows after its Player writes and repeats both
 *   "not started" guards there (409 MOVE_SOURCE_STARTED / MOVE_DEST_STARTED).
 * - Player deletion: generation holds the players it pairs before it holds
 *   the Tournament row (round 1: all of them, rating snapshot; every round:
 *   the FK key share of each pairing insert), and the deletion's FOR UPDATE
 *   conflicts with both. Generation first: the deletion waits on the player
 *   row until generation committed, then its guard (games: Pairing and
 *   BoardPairing, a new statement after the Tournament lock) refuses with
 *   409 `cannotDeletePlayerWithPairings` / `cannotDeleteAllPlayersWithPairings`.
 *   Deletion first: generation's snapshot or pairing insert waits on the row
 *   lock, finds the row gone and its insert fails the foreign key; the rounds
 *   POST answers that like the participant refusal (409
 *   `participantsChangedDuringGeneration`, src/lib/pairing/round-generation/
 *   participant-fk.ts) — and for round 1 `markStageActive`'s re-read refuses
 *   an unpaired deleted player the same way.
 * - Team deletion: the same with the team row (./team-deletion.ts): a
 *   round-1 generation holds every player before its teams' key shares
 *   (StageSlot and TeamPairing inserts), a round-2+ generation the key share
 *   of the teams it pairs; the deletion's guard (TeamPairing rows naming the
 *   team) refuses 409 `cannotDeleteTeamWithPairings`, or the generation's
 *   insert fails the team's key (409 participant refusal).
 * - Reset, TRF re-sync, restore, tournament DELETE: they wait for every
 *   generation that holds a lock they take (players, stage, teams, the
 *   Tournament row) and then re-read the round set. A generation that comes
 *   later refuses at its Tournament step (round 2+: its predecessor round is
 *   gone — 409 `roundsChangedDuringGeneration`; round 1 after a re-sync or
 *   restore: the players were replaced — 409 participant refusal) or earlier
 *   when its Round or pairing insert fails the key of a deleted stage,
 *   player or the tournament (participant-fk.ts). A round 1 generated after
 *   a reset (no round to follow on, same players) is valid; `markStageActive`
 *   moves a tournament the reset left in SETUP to IN_PROGRESS.
 * - Every operation that deletes rounds, players or teams (./tournament-
 *   wide.ts, ./player-deletion.ts, ./team-deletion.ts): a round committed
 *   while it waited is not among its locked rounds; it re-reads the round
 *   set after its last lock and then runs its transaction again
 *   (`ROUND_SET_ATTEMPTS` = 3, the last attempt proceeds), so its deletes
 *   and cascades write rows under a round only with that round locked.
 * - Rounds DELETE of round N vs generating N+1: the DELETE locks round N,
 *   then the Tournament row (`lockRoundForDeletion`), then re-reads the
 *   latest round. Generation first: the DELETE waits until N+1 committed and
 *   refuses (400 `canOnlyDeleteLatestRound`). DELETE first: generation's
 *   Tournament step waits and then re-reads the round it follows on
 *   (`ctx.predecessorRoundId`) → gone → 409 `roundsChangedDuringGeneration`.
 *
 * Two transactions on the same round meet at the round row and run one
 * after the other; transactions on different rounds share no row under a
 * round. A transaction that wrote a pairing row and only then touched the
 * round row (the old Chess960 ROUND stamp) could wait on a result writer
 * that holds the round and waits for that pairing — Postgres resolves the
 * cycle by aborting one of them (a 500 for the user).
 *
 * Guards: once the lock is held the round's status cannot change until
 * commit, so a guard evaluated on the status `lockRound` returns is
 * authoritative; the pre-transaction read is only a friendly early answer.
 * Writers that leave the round PAIRED (manual pairing edit, keep-paired
 * regenerate) or that classify existing results (rounds PATCH) also re-read
 * the rows they decide on under the lock. The rounds DELETE repeats
 * `checkRoundDeletable` (latest round read on the transaction, after the
 * Tournament lock) and, in FIDE mode, the recorded-results count on the
 * status `lockRoundForDeletion` returns; a changed verdict answers the
 * pre-check's own 400 / 409 FIDE_MODE_LOCKED with nothing deleted (its
 * backup is unconditional and stays before the transaction). The player and
 * team deletions evaluate their guard only under their locks (a missing
 * row: 404 `playerNotFound` / `teamNotFound`). The players resort repeats
 * its "not started" verdict after its player lock: a round generated
 * meanwhile answers the mid-tournament guards in their order (409
 * REGENERATE_BLOCKED_SCHEDULE_BOUND, 409 SORT_CRITERION_PRE_R1_ONLY, 400
 * `slugConfirmationRequired`, 409 FIDE_MODE_LOCKED) with nothing written, and
 * a request that passes them is handled as a mid-tournament one (revoke,
 * STARTING_RANK_REGENERATED); it ranks the roster as locked (a player
 * deleted meanwhile is not written; the tournament gone: 404). The manual
 * seeding repeats "no started round" (409 `manualSeedingAfterRoundsBlocked`)
 * and its roster checks (400) after its player lock; the team sort repeats
 * "no started round" for a criterion change (409 SORT_CRITERION_PRE_R1_ONLY);
 * the rating-list update, WAM group assignment and team sort skip a row
 * deleted meanwhile; the player move answers a moved player gone meanwhile
 * with 404 `movePlayerNotInSource`. `null` (round deleted meanwhile) is
 * answered with the route's own 404 (rounds DELETE: the round row is gone,
 * or the round is not among those `lockTournamentRounds` returned). A value
 * read after waiting for a lock must be read by a new statement (READ
 * COMMITTED: a statement's snapshot is taken when it starts).
 *
 * The writers of docs/plans/arbiter-flexibility.md in this order (merged
 * with the order above in the merge of master d46d8c75; the plan's section
 * "Merge of master" has the table):
 * - Late-entry byes (`src/lib/late-entry/apply.ts`): writers under several
 *   rounds — `lockRounds` on the COMPLETED rounds they write into, the
 *   status re-read under the lock (a reopened round refuses), never a status
 *   write. A transaction that creates the entrant (player / team add,
 *   registration approval, bulk import) calls `lockMissedRounds` as its
 *   first statement, before the new row (whose insert holds the Tournament
 *   row's key share); the FIDE-mode revoke of an accepted LATE_ENTRY_FIDE_BYE
 *   comes last.
 * - Player move after a start (players/move): the rounds of both
 *   tournaments (id order), the phase decided again, every player of both
 *   tournaments (`lockTournamentPlayers`, id order — it updates the moved
 *   source rows and, moving back, the target's reactivated rows), the
 *   writes (missed-round byes into rounds it holds), both Tournament rows
 *   (`lockTournamentRows`) with the phase and the source's open games
 *   decided again, then the round-robin host clear. A Swiss generation
 *   re-checks after its Tournament lock that no game of its new round has a
 *   withdrawn player (`refuseWithdrawnInNewRound`): the two meet at the
 *   source's Tournament row and whichever comes second refuses. The team
 *   generators (Swiss team, the team round-robin schedule / pre-filled
 *   round, the first team-knockout round) re-check `Team.active` the same
 *   way (`refuseWithdrawnTeamsInNewRounds`). A round-1 generation of a
 *   tournament the move re-points a row out of, or deletes a moved-back row
 *   from, refuses on its changed participant set (`markStageActive`).
 * - Every persist of the plan / persist split (src/lib/pairing/round-
 *   generation/, all seven types and the round made by hand, `manual.ts`):
 *   the placeholder step, the round-1 rating snapshot, the new rounds and
 *   their rows, the accepted overrides (`writeAcceptedOverrides`: Tournament
 *   row, then the stage), the generator's own Tournament write, then the
 *   Tournament step `markStageActive` with its re-checks, the withdrawn
 *   re-checks, the Chess960 stamp. The pairing preview's commit persists
 *   through the same `persist()`.
 * - Pairing editors: the individual PATCH (round → pairings → every player,
 *   one statement, when a PLAYER_WITHDRAWN acceptance reinstates players →
 *   FIDE revoke → the Tournament row when it reinstated → round status) and
 *   the team-pairings PATCH (round → every team, one statement, when a
 *   TEAM_WITHDRAWN acceptance reinstates teams → matches and boards → FIDE
 *   revoke → the Tournament row when it reinstated → round status).
 * - Force-complete and fill-random: `lockRoundForResultWrite`, the games
 *   under it, the round status; `syncTournamentStatus` after the commit.
 * - Type conversion after rounds were played: `lockTournamentRounds`, the
 *   plan re-made under it, rounds deleted / stamped (held), the Tournament
 *   row, then the Stage rows (in place, adopt, appended knockout stage).
 * - Reset of a pipeline: as the reset above, plus the Stage and Team rows
 *   FOR UPDATE before the Tournament row (`stagesAndTeams`, the restore's
 *   step): it deletes playoff stages and rewrites stage indexes.
 * - Reinstatements (player PATCH, bulk activate, team PATCH, the two
 *   editors' acceptances above): the Player / Team row(s), then the
 *   Tournament row (`lockTournamentRow`; the PATCHes before their audit
 *   entry). A round generation re-reads at its Tournament step the players
 *   and teams withdrawn at its prelude's read (`markStageActive`): whichever
 *   comes second either refuses (409 entrantsChangedDuringGeneration) or
 *   waits for the round and answers REINSTATED_OPEN_ROUND (Swiss; Altbach
 *   FINDING-13 and its team twin). Withdrawals (the PATCHes, the portal
 *   withdraw, bulk deactivate) stay one Player / Team row (or one
 *   `updateMany` by tournament), no Round or Tournament row — outside the
 *   order like the other single-statement writers below; the generators
 *   refuse a withdrawn entrant in their new rows.
 * - Test copy: new rows only (the original is read in one REPEATABLE READ
 *   snapshot, no lock).
 *
 * Exceptions (not in the order; each with the reason):
 * - Single-statement writes without a transaction (public dispute filing and
 *   its PENDING → DISPUTED flip, Chess960 TOURNAMENT-mode position, the
 *   Player writers outside a transaction such as mark-absent, walk-in
 *   slips, withdraw, accept-rules, profile claim, WAM group reset, the event
 *   DELETE detaching its tournaments): a statement that writes one row
 *   cannot be part of a cycle; one that writes all players of a tournament
 *   (`updateMany` by `tournamentId`, also the only locking statement of the
 *   bulk activate / deactivate and the rating-snapshot reset transactions)
 *   takes them in the same scan order as the other one-statement lockers.
 * - Backup restore and tournament DELETE lock the Stage rows FOR UPDATE
 *   before the Tournament row (step 4, not after step 5): a generation holds
 *   its stage's key share (Round insert) before its Tournament step, so
 *   deleting the stage after taking the Tournament row could wait on a
 *   generation that waits on that row. Nobody holds a Stage row while
 *   waiting for a lock these two hold, except as described next.
 * - The tournament DELETE takes no NO KEY UPDATE lock on the Tournament row
 *   before its delete (FOR UPDATE): every Round insert holds the row's key
 *   share until commit, so it waits for those generations directly.
 * - Not covered (a sub-millisecond window, see
 *   docs/plans/open-issues-after-refactoring.md, section D): a generation's
 *   Round insert checks its two foreign keys one after the other (key share
 *   on the Tournament row, then on the stage, or the reverse). A tournament
 *   DELETE that locks the stage between the two checks makes the insert
 *   wait on the stage while holding the Tournament row's key share, which
 *   the DELETE's FOR UPDATE then waits for: Postgres aborts one side (a
 *   500), nothing inconsistent is committed. A restore takes NO KEY UPDATE
 *   on the Tournament row, which does not conflict with that key share.
 *
 * Proof: `src/app/api/tournaments/[id]/rounds/[roundNumber]/__tests__/
 * result-entry-race.integration.test.ts` (real Postgres; see
 * src/app/api/CLAUDE.md for which writers it covers).
 */
import type { Prisma, RoundStatus, TournamentType } from "@/generated/prisma/client";

type Tx = Prisma.TransactionClient;

/**
 * Locks one Round row (`FOR NO KEY UPDATE` — the lock its own `round.update`
 * takes, acquired at the start of the transaction) and returns its status as
 * committed at that moment.
 *
 * Returns `null` when the row no longer exists (deleted concurrently); the
 * caller answers its own 404 for a missing round (or for the game /
 * submission / dispute that went with it) instead of writing.
 *
 * Blocks only other lockers/updaters of that round row until commit or
 * rollback; plain reads (MVCC) and foreign-key checks of rows inserted under
 * the round (`FOR KEY SHARE`) are not blocked. No migration.
 */
export async function lockRound(tx: Tx, roundId: string): Promise<RoundStatus | null> {
  const rows = await tx.$queryRaw<{ status: RoundStatus }[]>`SELECT "status" FROM "Round" WHERE "id" = ${roundId} FOR NO KEY UPDATE`;
  return rows?.[0]?.status ?? null;
}

/**
 * Locks one Round row `FOR UPDATE` — the lock its deletion takes — and returns
 * its status as committed at that moment; `null` when it no longer exists.
 * The first statement of a single-round deletion (rounds DELETE,
 * `lockRoundForDeletion` in ./delete-round.ts): the deletion's guards are
 * repeated on the status it returns before the row is deleted. Taking the
 * deletion's own lock mode up front avoids upgrading from `FOR NO KEY UPDATE`
 * while a foreign-key check holds `FOR KEY SHARE`.
 */
export async function lockRoundForDelete(tx: Tx, roundId: string): Promise<RoundStatus | null> {
  const rows = await tx.$queryRaw<{ status: RoundStatus }[]>`SELECT "status" FROM "Round" WHERE "id" = ${roundId} FOR UPDATE`;
  return rows?.[0]?.status ?? null;
}

/**
 * Locks every Round row of a tournament in ascending `roundNumber` order,
 * `FOR UPDATE` (the lock the deletion that follows takes anyway). First
 * statement of every tournament-wide operation (TRF re-sync, reset, package
 * round deletion, type conversion, backup restore, implicit-stage stamp,
 * player move — both tournaments, in id order —, player deletion): with the
 * rounds locked first, a writer of any of them has either committed or waits
 * behind it.
 *
 * Returns the ids of the rounds it locked (those that still exist once the
 * locks are granted), ascending; callers that address one round (package
 * deletion) check it is still among them.
 */
export async function lockTournamentRounds(tx: Tx, tournamentId: string): Promise<string[]> {
  const rows = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "Round" WHERE "tournamentId" = ${tournamentId} ORDER BY "roundNumber" FOR UPDATE`;
  return (rows ?? []).map((r) => r.id);
}

/**
 * Locks the given Round rows (`FOR NO KEY UPDATE`, like `lockRound`) in
 * ascending `roundNumber` order, ties broken by `id` — within one tournament
 * the order `lockTournamentRounds` uses (roundNumber is unique there), and a
 * total order across tournaments, so two multi-round lockers never wait on
 * each other in a cycle. For transactions that write rows under several
 * rounds: the broadcast ingest (BroadcastGame rows and result suggestions of
 * one tournament), the profile erasure (the ResultDispute rows of one player,
 * possibly in several tournaments). An empty list locks nothing; ids of
 * rounds deleted meanwhile are skipped.
 */
export async function lockRounds(tx: Tx, roundIds: readonly string[]): Promise<void> {
  if (roundIds.length === 0) return;
  await tx.$queryRaw`SELECT "id" FROM "Round" WHERE "id" = ANY(${[...roundIds]}) ORDER BY "roundNumber", "id" FOR NO KEY UPDATE`;
}

/**
 * Locks the Tournament row (`FOR NO KEY UPDATE` — the lock its own
 * `tournament.update` takes) and returns its `type` as committed at that
 * moment; `null` when the tournament no longer exists. The Tournament step of
 * every round-creating transaction (`markStageActive`, src/lib/stages/
 * stage-status.ts), of a player deletion (./player-deletion.ts) and of a
 * rounds DELETE (`lockRoundForDeletion`, ./delete-round.ts): it comes after
 * their round and Player rows and before any Stage row, so it keeps the
 * order, and a writer that held the row first has committed by the time
 * this returns.
 */
export async function lockTournamentRow(tx: Pick<Tx, "$queryRaw">, tournamentId: string): Promise<TournamentType | null> {
  const rows = await tx.$queryRaw<{ type: TournamentType }[]>`SELECT "type" FROM "Tournament" WHERE "id" = ${tournamentId} FOR NO KEY UPDATE`;
  return rows?.[0]?.type ?? null;
}

/**
 * `lockTournamentRow` for a transaction that enters a new participant
 * (`nextStartingRank` / `nextTeamStartingRank`, src/lib/starting-rank.ts):
 * the same lock, answering the status and name committed at that moment, so
 * an entry into a tournament finished meanwhile is refused (F-A2).
 */
export async function lockTournamentRowForEntry(
  tx: Pick<Tx, "$queryRaw">,
  tournamentId: string,
): Promise<{ status?: string; name?: string; type?: string; isMatch?: boolean } | null> {
  const rows = await tx.$queryRaw<{ status: string; name: string; type: string; isMatch: boolean }[]>`SELECT "status", "name", "type", "isMatch" FROM "Tournament" WHERE "id" = ${tournamentId} FOR NO KEY UPDATE`;
  return rows?.[0] ?? null;
}

/**
 * Locks the given Tournament rows (`FOR NO KEY UPDATE`, like
 * `lockTournamentRow`) in ascending `id` order — a total order, so two
 * multi-tournament lockers never wait on each other in a cycle. The
 * Tournament step of a player move (source and destination), taken last:
 * after its round locks and its Player writes. A round-1 generation of
 * either tournament that got the row first has committed once this returns,
 * so the move's "not started" guards repeated after it see its round.
 */
export async function lockTournamentRows(tx: Pick<Tx, "$queryRaw">, tournamentIds: readonly string[]): Promise<void> {
  if (tournamentIds.length === 0) return;
  await tx.$queryRaw`SELECT "id" FROM "Tournament" WHERE "id" = ANY(${[...tournamentIds].sort()}) ORDER BY "id" FOR NO KEY UPDATE`;
}

/**
 * Locks Player rows `FOR UPDATE` — the lock their deletion takes — in one
 * statement, and returns the ids it locked (rows deleted meanwhile are
 * skipped). `playerId` set: that player of the tournament (an empty result
 * means it is not, or no longer, one of the tournament's players);
 * otherwise every player of the tournament, in the statement's scan order
 * (no ORDER BY: the order of the other one-statement Player writers of a
 * tournament, the round-1 rating snapshot and the bulk delete).
 *
 * The Player step of a player deletion (`lockForPlayerDeletion`), after the
 * round locks and before the Tournament row. `FOR UPDATE` conflicts with
 * what generation holds on the players it pairs: the round-1 rating
 * snapshot's row locks and the FK key share of every pairing insert. So a
 * generation that already wrote the player's pairings has committed once
 * this returns, and one that has not waits for the deletion.
 */
export async function lockPlayersForDeletion(
  tx: Pick<Tx, "$queryRaw">,
  tournamentId: string,
  playerId: string | null,
): Promise<string[]> {
  const rows = playerId
    ? await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "Player" WHERE "tournamentId" = ${tournamentId} AND "id" = ${playerId} FOR UPDATE`
    : await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "Player" WHERE "tournamentId" = ${tournamentId} FOR UPDATE`;
  return (rows ?? []).map((r) => r.id);
}

/**
 * Locks one Team row of the tournament `FOR UPDATE` — the lock its deletion
 * takes — and returns its id, or `null` when it is not (or no longer) one of
 * the tournament's teams. The Team step of the team DELETE
 * (./team-deletion.ts), after the round and Player locks and before the
 * Tournament row. `FOR UPDATE` conflicts with the key share every
 * TeamPairing insert (and a round-robin round 1's StageSlot insert) holds on
 * the team it names: a generation that paired the team has committed once
 * this returns, and one that has not waits for the deletion.
 */
export async function lockTeamForDeletion(
  tx: Pick<Tx, "$queryRaw">,
  tournamentId: string,
  teamId: string,
): Promise<string | null> {
  const rows = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "Team" WHERE "tournamentId" = ${tournamentId} AND "id" = ${teamId} FOR UPDATE`;
  return rows?.[0]?.id ?? null;
}

/**
 * Locks every Player row of a tournament `FOR NO KEY UPDATE` (the lock their
 * own updates take) in one statement, in its scan order, and returns the ids
 * it locked (rows deleted meanwhile are skipped). The first statement of
 * every transaction that then updates several players one by one (players
 * resort, manual seeding, rating-list update, unrated lottery, WAM group
 * assignment, player move: the source's players): holding them all first
 * keeps it from waiting on a round-1 rating snapshot or a player deletion's
 * one-statement FOR UPDATE while holding some of the rows those still need.
 * Also the Player step of the reset (it writes no player, but the rows a
 * player move writes before its Tournament rows — registrations, check-ins,
 * forbidden pairs — are rows the reset deletes after its Tournament row).
 */
export async function lockTournamentPlayers(tx: Pick<Tx, "$queryRaw">, tournamentId: string): Promise<string[]> {
  const rows = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "Player" WHERE "tournamentId" = ${tournamentId} FOR NO KEY UPDATE`;
  return (rows ?? []).map((r) => r.id);
}

/**
 * Locks every Team row of a tournament `FOR NO KEY UPDATE` in one statement,
 * in its scan order, and returns the ids it locked. The first statement of
 * the Swiss-team unrated lottery and the team sort, which then update each
 * team's `startingRank` one by one (same reason as `lockTournamentPlayers`;
 * the one-statement locker they must not cycle with is a restore's or
 * tournament deletion's `lockTournamentStagesAndTeams`).
 */
export async function lockTournamentTeams(tx: Pick<Tx, "$queryRaw">, tournamentId: string): Promise<string[]> {
  const rows = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "Team" WHERE "tournamentId" = ${tournamentId} FOR NO KEY UPDATE`;
  return (rows ?? []).map((r) => r.id);
}

/**
 * Locks every Stage row and then every Team row of a tournament `FOR UPDATE`
 * (the lock their deletion takes), one statement each. A step of the
 * operations that delete them (backup restore, tournament DELETE), before
 * the Tournament row: a round-creating transaction holds the key share of
 * its stage (the Round insert) and of its teams (the TeamPairing inserts)
 * before it reaches its Tournament step, so deleting them after taking the
 * Tournament row could wait on a generation that waits on that row. Stage
 * before Team: the order in which a generation takes those key shares.
 */
export async function lockTournamentStagesAndTeams(tx: Pick<Tx, "$queryRaw">, tournamentId: string): Promise<void> {
  await tx.$queryRaw`SELECT "id" FROM "Stage" WHERE "tournamentId" = ${tournamentId} FOR UPDATE`;
  await tx.$queryRaw`SELECT "id" FROM "Team" WHERE "tournamentId" = ${tournamentId} FOR UPDATE`;
}

/**
 * Whether the tournament has a round that is not a PENDING placeholder, as
 * committed now (plain read, a new statement). Read after
 * `lockTournamentRounds` by `lockTournamentWide` to pick the order of its
 * Player and Stage/Team steps: without such a round only a round-1
 * generation can run, and it takes the players (rating snapshot) before the
 * key share of its stage; from round 2 on a generation takes the stage's key
 * share (Round insert) before the players' (pairing inserts).
 */
export async function hasStartedRound(tx: Pick<Tx, "$queryRaw">, tournamentId: string): Promise<boolean> {
  const rows = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "Round" WHERE "tournamentId" = ${tournamentId} AND "status" <> 'PENDING' LIMIT 1`;
  return (rows ?? []).length > 0;
}

/**
 * The ids of the tournament's rounds as committed now (plain read, a new
 * statement). Read under the Tournament-row lock by a transaction that
 * locked the rounds first (`lockTournamentRounds`): a round that is not
 * among the locked ones was created by a generation that committed while
 * this transaction waited on a later lock.
 */
export async function readTournamentRoundIds(tx: Pick<Tx, "$queryRaw">, tournamentId: string): Promise<string[]> {
  const rows = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "Round" WHERE "tournamentId" = ${tournamentId}`;
  return (rows ?? []).map((r) => r.id);
}
