/**
 * Explained blocks (docs/plans/arbiter-flexibility.md, "Shared mechanism").
 *
 * Wherever the software refuses an arbiter's action it says what is blocked
 * and why, and then either lets the arbiter accept the consequence and go on
 * (class i, `overridable`), or — where data integrity forbids that — names
 * the workaround (class ii). This module is the pure catalogue of those
 * blocks: their code, the i18n keys of their explanation (namespace
 * `blocks`), whether they can be acknowledged, and the workarounds they
 * offer. Nothing here reads the database or translates.
 *
 * The answer a route builds from a block (`blockBody`, response.ts) is
 *
 *   409 { error, code, block: { code, reason, consequence, overridable, ack,
 *                               workarounds: [{ id, kind, label, href?, params? }] } }
 *
 * `error` and `code` stay what each refusal answered before, so existing
 * clients, tests and the MCP tools keep working.
 */

/** Every explained block. */
export const BLOCK_CODES = [
  // ─── Round generation, prelude order ───────────────────────────────
  "TOURNAMENT_COMPLETED",
  "STAGES_ALL_COMPLETED",
  "STAGE_SYSTEM_NOT_WIRED",
  "STAGE_TRANSITION_PENDING",
  "PREVIOUS_ROUND_INCOMPLETE",
  "PARTICIPANTS_NOT_SORTED",
  "ROUNDS_LIMIT_REACHED",
  "SCHEDULE_ALREADY_GENERATED",
  // ─── Round generation, per-type generators ────────────────────────
  "NOT_ENOUGH_PARTICIPANTS",
  "DRAW_NUMBERS_INVALID",
  "GROUPS_INCOMPLETE",
  "RR_HOST_REQUIRED",
  "STAGE_ROSTER_UNUSABLE",
  "KO_MATCH_TIED",
  "ENGINE_FAILED",
  // Round 1 of a Swiss system: participants without a rating under the
  // "rating required" / "uniform default rating" policies (the engine's
  // rating preflight, docs/plans/altbach-day-findings.md FINDING-03).
  "NO_RATING_FOR_DISPLAY",
  "BLANKET_DEFAULT_NOT_CONFIGURED",
  // A bracket round to advance from has no result to advance (knockout, placement).
  "KO_NOTHING_TO_ADVANCE",
  // A hand-made bracket round automatic advancement cannot continue from.
  "KO_MANUAL_LAYOUT",
  // ─── Rounds PATCH ──────────────────────────────────────────────────
  "FORCE_COMPLETE_ROUND",
  // Team leagues (Phase 4 review finding M1): forcing a league round whose
  // matches still wait for their lineups decides them as double no-shows.
  "FORCE_COMPLETE_MISSING_LINEUPS",
  // A result change that flips a bracket match a later round was paired from
  // (rounds PATCH, submission approval, dispute resolution, tied-match pick).
  "KO_RESULT_LATER_ROUND",
  // The same in a double elimination, entered by the arbiter: both brackets are recalculated.
  "KO_RESULT_RECALCULATE",
  // ─── Pairing editors and regenerate (Phase 2) ─────────────────────
  "ROUND_NOT_PAIRED",
  "TEAM_WITHDRAWN",
  "WAM_CROSS_GROUP_GAME",
  "REGENERATE_HAND_MADE_ROUND",
  // ─── Round deletion ───────────────────────────────────────────────
  "DELETE_SCHEDULE_WITH_RESULTS",
  // ─── Type conversion after rounds were played (Phase 3) ───────────
  "CONVERT_AFTER_ROUNDS",
  "CONVERT_ROUND_IN_PROGRESS",
  "CONVERT_FROM_KNOCKOUT",
  "CONVERT_TO_WAM",
  "CONVERT_WAM_KNOCKOUT_STARTED",
  "CONVERT_WAM_GROUPS_UNEVEN",
  "CONVERT_MULTI_STAGE",
  "CONVERT_FIDE_MODE",
  // ─── Stage pipeline under FIDE mode (review F7) ───────────────────
  "STAGE_FIDE_MODE",
  // ─── Round generation of a converted round robin ──────────────────
  "RR_SCHEDULE_FORCES_REMATCHES",
  // ─── Late entry and player move (Phase 4) ─────────────────────────
  // Notices: the entrant IS added, the 201 carries the explanation.
  "LATE_ENTRY_NOT_PAIRED",
  "LATE_ENTRY_OPEN_ROUND",
  // A withdrawn player reinstated while a Swiss round is paired (altbach-day FINDING-13).
  "REINSTATED_OPEN_ROUND",
  // "Activate all" reinstated several players a paired Swiss round left out (F-A3).
  "REINSTATED_OPEN_ROUND_SEVERAL",
  "LATE_ENTRY_FIDE_BYE",
  "MOVE_SOURCE_STARTED",
  "MOVE_DEST_STARTED",
  "MOVE_OPEN_GAME",
  // A repeated move: the person plays in the target already (altbach-day FINDING-20).
  "MOVE_ALREADY_IN_TARGET",
  // The target is finished (altbach-day FINDING-21).
  "MOVE_DEST_COMPLETED",
  // A new participant in a finished tournament (add, import, approval; F-A2).
  "ENTRY_TOURNAMENT_COMPLETED",
  // ─── Player / team refusals swept into the mechanism (Phase 4) ────
  "DELETE_PLAYER_WITH_GAMES",
  "DELETE_ALL_PLAYERS_WITH_GAMES",
  "DELETE_TEAM_WITH_GAMES",
  "PLAYER_WITHDRAWN",
  "RESORT_SCHEDULE_BOUND",
  "KO_SEEDING_AFTER_START",
  "MARK_ABSENT_AFTER_ROUND",
  "EXCLUSIONS_ROUND_STARTED",
  "EXCLUSIONS_NOT_SWISS",
  "LINEUP_AFTER_RESULT",
  // ─── Editing a round under way (final review, finding 5) ──────────
  "PAIRING_HAS_RESULT",
  // ─── Pairing preview (Phase 5) ────────────────────────────────────
  "PREVIEW_STALE",
  // ─── Test copies and random results (Phase 6) ─────────────────────
  "TEST_COPY_NOT_PUBLIC",
  "TEST_COPY_RATING_EXPORT",
  "TEST_COPY_NO_MAIL",
  "COPY_ROUNDS_NEEDS_TEST",
  "FILL_RANDOM_NOT_TEST_COPY",
  // A test copy's backup restored over a real tournament (final review).
  "RESTORE_TEST_COPY_OVER_REAL",
  // Another tournament's backup restored over this one (altbach-day FINDING-26).
  "RESTORE_OTHER_TOURNAMENT",
  // ─── Round generation: a concurrent generation (final review) ──────
  "ROUND_ALREADY_CREATED",
  // ─── Round generation: FIDE mode and the unrated lottery (final review) ──
  "FIDE_UNSORTED_START",
  "FIDE_UNRATED_LOTTERY",
  "UNRATED_LOTTERY_NOT_APPLICABLE",
  // ─── Type and stage system disagree (final review) ────────────────
  "STAGE_TYPE_MISMATCH",
  "CONVERT_KEEP_PAIRING_SYSTEM",
  // ─── Settings PUT and the conversion before round 1 (final review) ─
  "KO_BRACKET_LOCKED",
  "CHESS960_LOCKED",
  "ENCOUNTER_SETTINGS_LOCKED",
  "ROUND_PHASES_LOCKED",
  "ROUNDS_BELOW_EXISTING",
  "ROUNDS_BELOW_PENDING_ROUND",
  "CONVERT_REPLACES_STAGE_PLAN",
  // ─── Final review: reinstating a row a move withdrew ──────────────
  "PLAYER_ACTIVE_ELSEWHERE",
  // ─── Readiness notices of team rounds (final review, finding 12) ───
  // Never refuse anything: the readiness GET names them beside its blocks.
  "TEAM_SHORT_OF_BOARDS",
  "TEAM_NO_ACTIVE_PLAYERS",
  // ─── Team options a team system does not have (altbach-day FINDING-17 / 18) ─
  "KO_TEAM_DOUBLE_ELIMINATION",
  "RR_TEAM_MODE_UNSUPPORTED",
  // ─── Team leagues, Phase 3: postponing a match ────────────────────
  // Class i — the division's rules and a decision without the opponent's
  // consent: the director may accept them.
  "POSTPONEMENT_LATER_DATE",
  "POSTPONEMENT_SHORT_NOTICE",
  "POSTPONEMENT_WITHOUT_CONSENT",
  // Class ii — nothing to accept.
  "POSTPONEMENT_NOT_A_MATCH",
  "POSTPONEMENT_MATCH_DECIDED",
  "POSTPONEMENT_OPEN_REQUEST",
  "POSTPONEMENT_NOT_OPEN",
  "POSTPONEMENT_NOT_PARTY",
  // League WTO port, phase 7 (SVW WTO § 14 (6)): a match of the last round,
  // or a new date after the next round (class i, the division's switches).
  "POSTPONEMENT_LAST_ROUND",
  "POSTPONEMENT_PAST_NEXT_ROUND",
  // League WTO port, phase 5 (SVW WTO § 8 (2)): withdrawing a team from a
  // round robin names its treatment before anything is written (class i):
  // its matches struck (fewer than the threshold regularly finished), or the
  // matches it did not finish scored lost by forfeit. Reinstating a team over
  // such forfeits changed afterwards keeps the changed boards (class i). A
  // write on a struck match is refused (class ii: reinstate the team).
  "TEAM_WITHDRAWAL_STRUCK",
  "TEAM_WITHDRAWAL_FORFEIT_REST",
  "TEAM_REINSTATE_RESULTS_CHANGED",
  "MATCH_STRUCK",
  // League WTO port, phase 6: moving a team to another division of the
  // season — only before either division has a round, only within the season.
  "TEAM_MOVE_STARTED",
  "TEAM_MOVE_OTHER_SEASON",
  // The team pairing editor would remove (or give other teams) a match with an
  // open postponement request (Phase 3 review finding 5).
  "TEAM_EDIT_OPEN_POSTPONEMENT",
  // Draw numbers / schedule options in a grouped team round-robin stage (finding 15).
  "SCHEDULE_OPTIONS_GROUPED_STAGE",
  // ─── Team leagues, Phase 2b review (finding 15): a regulation preset ─
  // Class i: applied to a division whose rounds have results (the table of
  // the played rounds changes), or one that resets the team bye's points.
  "REGULATION_PRESET_AFTER_RESULTS",
  "REGULATION_PRESET_BYE_RESET",
  // ─── Team leagues, Phase 4: lineup rules (src/lib/league/lineup-rules.ts) ─
  // Class i — the director may field the lineup anyway; one player on two
  // boards is class ii (no board can hold it).
  "LINEUP_BOARD_ORDER",
  "LINEUP_TOO_HIGH",
  "LINEUP_EMPTY_NOT_LAST",
  "LINEUP_EMPTY_NOT_FORFEIT",
  "LINEUP_DUPLICATE_PLAYER",
  "LINEUP_MIN_PLAYERS",
  "LINEUP_NOT_IN_SQUAD",
  "LINEUP_NOT_APPROVED",
  "LINEUP_NOT_VALID",
  "LINEUP_NOT_ON_TEAM_LIST",
  "LINEUP_GUEST_QUOTA",
  "LINEUP_FORFEIT_CAP",
  "LINEUP_LOCK_IN",
  "LINEUP_SAME_DAY",
  // Phase 4 review findings m4 / m5: a person already playing for another
  // team of the division (one team per division, class ii); deleting a
  // player a lineup names (class ii: change the lineup or withdraw instead).
  "LINEUP_PLAYER_OTHER_TEAM",
  "DELETE_PLAYER_IN_LINEUP",
  // Squad lists and participation: an entry after the season's squad
  // deadline, a person on more clubs' lists than the season allows, a
  // participation confirmed after its deadline (class i); a squad entry that
  // played cannot be deleted (class ii: its validity ends instead).
  "SQUAD_AFTER_DEADLINE",
  "PARTICIPATION_AFTER_DEADLINE",
  "SQUAD_ENTRY_FIELDED",
  // The team lists of the SVW WTO (league WTO port, phase 2: § 12 (1) / (3),
  // § 7, § 17 (2)) and the changes during the season (phase 3, § 12 (2)):
  // class i, the director accepts; a club admin is refused.
  "SQUAD_LIST_TOO_LONG",
  "SQUAD_TOO_MANY_TEAMS",
  "SQUAD_RESERVE_NOT_HIGHER",
  "SQUAD_TOO_MANY_GUESTS",
  "SQUAD_TOP_BOARDS_RATING",
  "SQUAD_TOO_FEW_REGULARS",
  "SQUAD_JOINT_TEAM_NOT_ALLOWED",
  "SQUAD_WINDOW_CLOSED",
  "SQUAD_MOVE_AFTER_START",
  // Readiness notice: teams of a league division without a participation confirmation.
  "TEAM_PARTICIPATION_UNCONFIRMED",
  // ─── A WAM player's group once the schedule paired them (altbach-day FINDING-28) ─
  "WAM_GROUP_SCHEDULE_BOUND",
  // ─── Scheveningen auto-assign once a round is paired (decision 2026-12-13) ─
  "SCHEVENINGEN_GROUPS_SCHEDULE_BOUND",
  // ─── Updating a tournament from a SwissChess file (jonas-swt-overwrite) ─
  // Refusals: the file cannot be mapped without guessing, or does not fit.
  "SWT_OVERWRITE_AMBIGUOUS",
  "SWT_OVERWRITE_KIND_MISMATCH",
  "SWT_OVERWRITE_UNSUPPORTED_TOURNAMENT",
  "SWT_OVERWRITE_EMPTY",
  // Confirmations: the arbiter accepts what the update replaces.
  "SWT_OVERWRITE",
  "SWT_OVERWRITE_COMPLETED",
  "SWT_OVERWRITE_OTHER_TOURNAMENT",
  "SWT_OVERWRITE_FILE_BEHIND",
  "SWT_OVERWRITE_REMOVES_LINKED",
  // Team leagues (final review M4): lineups, reports, postponements go; facts carried.
  "SWT_OVERWRITE_LEAGUE_DATA",
  // ─── Online play (docs/plans/online-play.md) ───────────────────────
  "ONLINE_SETTINGS_LOCKED",
  // Deleting rounds while one of their online games runs or is paused.
  "ONLINE_GAMES_RUNNING",
  // ─── Offline sync (docs/plans/offline-single-binary.md, Phase 3) ──
  // The tournament is run on a laptop: one writer, every edit online waits
  // for the check-in (or the break-glass release on the overview).
  "TOURNAMENT_CHECKED_OUT",
  // The offline app (docs/plans/offline-single-binary.md, finding 73): its
  // sync refusals that have a way out, shown on the Offline & Sync page.
  "SYNC_CHECKOUT_RELEASED",
  "SYNC_APP_OUTDATED",
  "SYNC_UNIT_BUSY",
  "SYNC_REVISION_MISMATCH",
  // … and its local rules for a tournament linked to openpairing.org (A.7).
  "OFFLINE_DELETE_LINKED",
  "OFFLINE_RESTORE_LINKED",
  "OFFLINE_MOVE_OTHER_UNIT",
  "OFFLINE_EVENT_LINKED",
  "OFFLINE_ATTACH_LINKED",
] as const;

export type BlockCode = (typeof BLOCK_CODES)[number];

/**
 * A way out of a block. `action` workarounds are performed by the client
 * view (it maps the id to a handler and hides ids it cannot perform);
 * `link` workarounds navigate to `href` (`{id}` = the tournament id).
 */
export const WORKAROUND_IDS = [
  "enterResults",
  "forceCompleteRound",
  "pairManually",
  "tryOtherEngine",
  "resolveTiedMatch",
  "chooseRrHost",
  "openPlayers",
  "openTeams",
  "openSettings",
  "openPairings",
  "copyTournament",
  // Altbach FINDING-21: the overview of a finished tournament, whose "Reopen" button reopens it.
  "reopenTournament",
  // F-A2: the same overview "Reopen", then the participant is added again.
  "reopenTournamentToAdd",
  "deleteRound",
  // Phase 4: a late entrant of a fixed schedule or bracket; withdraw instead of delete.
  "createRoundByHand",
  "convertToSwiss",
  "placeInByeSlot",
  "withdrawPlayer",
  "withdrawAllPlayers",
  "withdrawTeam",
  // Phase 5: a previewed round whose inputs changed.
  "previewAgain",
  // Phase 6: test copies.
  "createTestCopy",
  "copyAsRealTournament",
  "openOriginal",
  // A test copy's backup: import it as a new tournament (a test copy) instead.
  "importAsNewTournament",
  // Final review: reload the round list (a concurrent generation created the round).
  "reloadRounds",
  // Final review: generate the round again, without the unrated lottery.
  "generateWithoutLottery",
  // Final review: the convert dialog opened on the repair of a type that
  // disagrees with its stage's system.
  "repairTypeMismatch",
  // Final review: the settings' danger zone (reset deletes every round).
  "resetTournament",
  // Final review: the other tournament of the event, where the player is active.
  "moveBackInstead",
  // Round 1 without ratings (NO_RATING_FOR_DISPLAY): the lottery dialog, the
  // unrated policy and the rating display in the settings, the ratings in the
  // participant list.
  "drawUnratedLottery",
  "sortUnratedToEnd",
  "changeRatingDisplay",
  "updateRatings",
  // The SWT update dialog imports the same file as a new tournament instead.
  "importSwtAsNewTournament",
  // Online play: the Online tab, where running games are finished or aborted.
  "openOnline",
  // Offline sync: the tournament's overview, whose banner names the laptop and
  // offers the owner / an admin the release.
  "openCheckout",
  // The offline app's Offline & Sync page (finding 73).
  "uploadAsNew",
  "openDownload",
  "retrySyncAction",
  "fetchSyncStatus",
  "openSync",
  // Team leagues, Phase 4: the lineup dialog stays open to change the lineup;
  // the squad editor ends the validity of an entry that played.
  "changeLineup",
  "endSquadValidity",
] as const;

export type WorkaroundId = (typeof WORKAROUND_IDS)[number];

export interface WorkaroundDescriptor {
  id: WorkaroundId;
  kind: "action" | "link";
  /** Link target; `{id}` is replaced with the tournament id. */
  href?: string;
}

export const WORKAROUNDS: Record<WorkaroundId, WorkaroundDescriptor> = {
  enterResults: { id: "enterResults", kind: "action" },
  forceCompleteRound: { id: "forceCompleteRound", kind: "action" },
  pairManually: { id: "pairManually", kind: "action" },
  tryOtherEngine: { id: "tryOtherEngine", kind: "action" },
  resolveTiedMatch: { id: "resolveTiedMatch", kind: "action" },
  chooseRrHost: { id: "chooseRrHost", kind: "action" },
  openPlayers: { id: "openPlayers", kind: "link", href: "/tournaments/{id}/players" },
  openTeams: { id: "openTeams", kind: "link", href: "/tournaments/{id}/teams" },
  openSettings: { id: "openSettings", kind: "link", href: "/tournaments/{id}/edit" },
  // Where results are entered, rounds completed by force, deleted or made by hand.
  openPairings: { id: "openPairings", kind: "link", href: "/tournaments/{id}/pairings" },
  // The arbiter's Online tab (docs/plans/online-play.md): its running games.
  openOnline: { id: "openOnline", kind: "link", href: "/tournaments/{id}/online" },
  // The overview of a checked-out tournament: its banner (who, which device, Release).
  openCheckout: { id: "openCheckout", kind: "link", href: "/tournaments/{id}" },
  // The offline app (finding 73): the Offline & Sync page performs the first
  // four (upload as a new tournament, open the server's /download, the same
  // action again, the server's status); `openSync` is the tournament's
  // overview, whose sync chip leads to Offline & Sync (check in, download
  // again, unlink).
  uploadAsNew: { id: "uploadAsNew", kind: "action" },
  openDownload: { id: "openDownload", kind: "action" },
  retrySyncAction: { id: "retrySyncAction", kind: "action" },
  fetchSyncStatus: { id: "fetchSyncStatus", kind: "action" },
  openSync: { id: "openSync", kind: "link", href: "/tournaments/{id}" },
  // Team leagues, Phase 4 (performed by the lineup dialog / the squad editor).
  changeLineup: { id: "changeLineup", kind: "action" },
  endSquadValidity: { id: "endSquadValidity", kind: "action" },
  // The overview's "Duplicate" button: a copy in the same event.
  copyTournament: { id: "copyTournament", kind: "link", href: "/tournaments/{id}" },
  // The overview's "Reopen" (TournamentStatusControl); the instance names the
  // tournament through `workaroundParams.reopenTournament.tournamentId`.
  reopenTournament: { id: "reopenTournament", kind: "link", href: "/tournaments/{id}" },
  // The same "Reopen" for an add into a finished tournament (F-A2); its label
  // ends "then add", not "then move".
  reopenTournamentToAdd: { id: "reopenTournamentToAdd", kind: "link", href: "/tournaments/{id}" },
  deleteRound: { id: "deleteRound", kind: "action" },
  // The pairings page: "Pair manually" / "Create round by hand".
  createRoundByHand: { id: "createRoundByHand", kind: "link", href: "/tournaments/{id}/pairings" },
  // The overview's "Change type" dialog (Phase 3).
  convertToSwiss: { id: "convertToSwiss", kind: "link", href: "/tournaments/{id}" },
  // Knockout round 1 still PAIRED: the pairing editor places the entrant into a bye's slot.
  placeInByeSlot: { id: "placeInByeSlot", kind: "link", href: "/tournaments/{id}/pairings" },
  // The player / team list performs these (PATCH active: false).
  withdrawPlayer: { id: "withdrawPlayer", kind: "action" },
  withdrawAllPlayers: { id: "withdrawAllPlayers", kind: "action" },
  withdrawTeam: { id: "withdrawTeam", kind: "action" },
  // The pairing preview dialog shows the round again (Phase 5).
  previewAgain: { id: "previewAgain", kind: "action" },
  // The overview's "Duplicate" dialog, option "Test copy" (Phase 6).
  createTestCopy: { id: "createTestCopy", kind: "link", href: "/tournaments/{id}?duplicate=test" },
  // The overview's "Duplicate" dialog without the test option: a real tournament.
  copyAsRealTournament: { id: "copyAsRealTournament", kind: "link", href: "/tournaments/{id}?duplicate=copy" },
  // The tournament a test copy was made from; the instance names it through
  // `workaroundParams.openOriginal.tournamentId` (see blockPayload).
  openOriginal: { id: "openOriginal", kind: "link", href: "/tournaments/{id}" },
  // The restore dialog / backup list import the same backup through
  // POST /api/tournaments/import (a test copy's backup imports as a test copy).
  importAsNewTournament: { id: "importAsNewTournament", kind: "action" },
  // The pairing views reload their round list (and the round on show).
  reloadRounds: { id: "reloadRounds", kind: "action" },
  // The pairing views generate again without `?unratedLottery=1`.
  generateWithoutLottery: { id: "generateWithoutLottery", kind: "action" },
  // The overview opens its "Change type" dialog on the repair target.
  repairTypeMismatch: { id: "repairTypeMismatch", kind: "link", href: "/tournaments/{id}?convert=repair" },
  // The settings' "Other" tab, whose danger zone resets the tournament.
  resetTournament: { id: "resetTournament", kind: "link", href: "/tournaments/{id}/edit?tab=other" },
  // The player list of the tournament the player is active in (its Move
  // action brings them back); the instance names it through
  // `workaroundParams.moveBackInstead.tournamentId`.
  moveBackInstead: { id: "moveBackInstead", kind: "link", href: "/tournaments/{id}/players" },
  // The pairing views open their unrated-lottery dialog (POST /rounds?unratedLottery=1).
  drawUnratedLottery: { id: "drawUnratedLottery", kind: "action" },
  // The settings' "Other" tab holds the unrated policy and the rating display.
  sortUnratedToEnd: { id: "sortUnratedToEnd", kind: "link", href: "/tournaments/{id}/edit?tab=other" },
  changeRatingDisplay: { id: "changeRatingDisplay", kind: "link", href: "/tournaments/{id}/edit?tab=other" },
  // The participant list: ratings by hand, or updated from a rating list.
  updateRatings: { id: "updateRatings", kind: "link", href: "/tournaments/{id}/players" },
  // The SWT update dialog posts the same file to POST /api/tournaments/swt-import.
  importSwtAsNewTournament: { id: "importSwtAsNewTournament", kind: "action" },
};

export interface BlockDefinition {
  code: BlockCode;
  /** `blocks.reason.<code>`: what is blocked and why. */
  reasonKey: string;
  /** `blocks.consequence.<code>`: what accepting does. Set exactly when overridable. */
  consequenceKey: string | null;
  /** Class i: the arbiter may acknowledge the block and proceed. */
  overridable: boolean;
  /** The code an acknowledgement names (`acknowledge: [ack]` / `?ack=`); null when not overridable. */
  ack: string | null;
  /** Every workaround the block can offer; an instance may narrow it. */
  workarounds: readonly WorkaroundId[];
  /**
   * `blocks.consequenceManual.<code>`: set when a class-ii block becomes class i
   * for a hand-made round (`POST /rounds?manual=1`, Phase 2) — what accepting
   * it does then. Its ack is the code itself. Null for every other block.
   */
  manualConsequenceKey: string | null;
}

function classI(code: BlockCode, workarounds: readonly WorkaroundId[] = []): BlockDefinition {
  return {
    code,
    reasonKey: `reason.${code}`,
    consequenceKey: `consequence.${code}`,
    overridable: true,
    ack: code,
    workarounds,
    manualConsequenceKey: null,
  };
}

function classII(code: BlockCode, workarounds: readonly WorkaroundId[]): BlockDefinition {
  return {
    code,
    reasonKey: `reason.${code}`,
    consequenceKey: null,
    overridable: false,
    ack: null,
    workarounds,
    manualConsequenceKey: null,
  };
}

/** Class ii for an engine round, class i for a hand-made one. */
function classIIUnlessManual(code: BlockCode, workarounds: readonly WorkaroundId[]): BlockDefinition {
  return { ...classII(code, workarounds), manualConsequenceKey: `consequenceManual.${code}` };
}

/**
 * Class i whose acceptance is the FIDE-mode break-glass: the ack is
 * `FIDE_MODE_LOCKED`, which `breakGlass: true` also spells (acks.ts).
 */
function fideBreakGlass(code: BlockCode, workarounds: readonly WorkaroundId[] = []): BlockDefinition {
  return { ...classI(code, workarounds), ack: "FIDE_MODE_LOCKED" };
}

/** The class of one block instance: a hand-made round may lift a class-ii block. */
export interface EffectiveBlockClass {
  overridable: boolean;
  ack: string | null;
  consequenceKey: string | null;
}

/**
 * Whether this instance of a block can be acknowledged, under which code and
 * with which consequence. `manual` marks a block met by a hand-made round;
 * it changes the class only of the blocks that declare a manual consequence.
 */
export function effectiveDefinition(instance: { code: BlockCode; manual?: boolean }): EffectiveBlockClass {
  const def = BLOCKS[instance.code];
  if (instance.manual && !def.overridable && def.manualConsequenceKey) {
    return { overridable: true, ack: def.code, consequenceKey: def.manualConsequenceKey };
  }
  return { overridable: def.overridable, ack: def.ack, consequenceKey: def.consequenceKey };
}

export const BLOCKS: Record<BlockCode, BlockDefinition> = {
  // Accepting reopens the tournament (status back to IN_PROGRESS).
  TOURNAMENT_COMPLETED: classI("TOURNAMENT_COMPLETED"),
  // Multi-stage: every stage is closed; reopening a stage throws away the
  // next stage's field, which is a stage-transition decision, not a click.
  STAGES_ALL_COMPLETED: classII("STAGES_ALL_COMPLETED", ["openSettings"]),
  // A cut-seeded Swiss / round-robin stage: the engines would pair the whole
  // field, not the stage's roster. A round made by hand among the roster is a
  // round of the stage like any other (final review, finding 11).
  STAGE_SYSTEM_NOT_WIRED: classIIUnlessManual("STAGE_SYSTEM_NOT_WIRED", ["pairManually", "openPairings"]),
  STAGE_TRANSITION_PENDING: classII("STAGE_TRANSITION_PENDING", ["openSettings"]),
  // Not overridable for engine rounds: the engine pairs from the results. A
  // hand-made round pairs nothing from them, so it may be made anyway.
  PREVIOUS_ROUND_INCOMPLETE: classIIUnlessManual("PREVIOUS_ROUND_INCOMPLETE", [
    "enterResults",
    "forceCompleteRound",
    "pairManually",
  ]),
  // Accepting pairs round 1 from the list as it stands (legacy `force=1`).
  PARTICIPANTS_NOT_SORTED: classI("PARTICIPANTS_NOT_SORTED", ["openPlayers"]),
  // Accepting raises the planned number of rounds by one.
  ROUNDS_LIMIT_REACHED: classI("ROUNDS_LIMIT_REACHED", ["openSettings"]),
  // Round robin / WAM: the whole schedule was created at once. A hand-made
  // round is appended after it (the planned number of rounds grows by one).
  SCHEDULE_ALREADY_GENERATED: classIIUnlessManual("SCHEDULE_ALREADY_GENERATED", [
    "pairManually",
    "openSettings",
  ]),
  NOT_ENOUGH_PARTICIPANTS: classII("NOT_ENOUGH_PARTICIPANTS", ["openPlayers", "openTeams", "openSettings"]),
  // A team round robin's draw numbers outside the table or one twice (Phase 3).
  DRAW_NUMBERS_INVALID: classII("DRAW_NUMBERS_INVALID", ["openTeams"]),
  // A grouped team round-robin stage has no single table for draw numbers or
  // schedule options (Phase 3 review finding 15).
  SCHEDULE_OPTIONS_GROUPED_STAGE: classII("SCHEDULE_OPTIONS_GROUPED_STAGE", ["openTeams", "openSettings"]),
  // Team leagues, Phase 3 (src/lib/league/postponement.ts). Accepting moves
  // the match anyway (a later date / short notice / no consent).
  POSTPONEMENT_LATER_DATE: classI("POSTPONEMENT_LATER_DATE"),
  POSTPONEMENT_SHORT_NOTICE: classI("POSTPONEMENT_SHORT_NOTICE"),
  POSTPONEMENT_WITHOUT_CONSENT: classI("POSTPONEMENT_WITHOUT_CONSENT"),
  // League WTO port, phase 7 (§ 14 (6)): accepting moves the match anyway.
  POSTPONEMENT_LAST_ROUND: classI("POSTPONEMENT_LAST_ROUND"),
  POSTPONEMENT_PAST_NEXT_ROUND: classI("POSTPONEMENT_PAST_NEXT_ROUND"),
  // League WTO port, phase 5 (§ 8 (2)): accepting withdraws the team with the
  // treatment named; reinstating keeps the boards changed since.
  TEAM_WITHDRAWAL_STRUCK: classI("TEAM_WITHDRAWAL_STRUCK"),
  TEAM_WITHDRAWAL_FORFEIT_REST: classI("TEAM_WITHDRAWAL_FORFEIT_REST"),
  TEAM_REINSTATE_RESULTS_CHANGED: classI("TEAM_REINSTATE_RESULTS_CHANGED", ["openPairings"]),
  // A struck match takes no write: reinstate the team on the team list.
  MATCH_STRUCK: classII("MATCH_STRUCK", ["openTeams"]),
  // A division with a round counts the team in its schedule: delete the
  // rounds first, or withdraw the team (§ 8 (2)).
  TEAM_MOVE_STARTED: classII("TEAM_MOVE_STARTED", ["openTeams"]),
  TEAM_MOVE_OTHER_SEASON: classII("TEAM_MOVE_OTHER_SEASON", ["openTeams"]),
  // A bye has no opponent; a match with a result is played; one open request
  // per match; a decided request is closed; only the two sides take part.
  POSTPONEMENT_NOT_A_MATCH: classII("POSTPONEMENT_NOT_A_MATCH", ["openPairings"]),
  POSTPONEMENT_MATCH_DECIDED: classII("POSTPONEMENT_MATCH_DECIDED", ["openPairings"]),
  POSTPONEMENT_OPEN_REQUEST: classII("POSTPONEMENT_OPEN_REQUEST", ["openPairings"]),
  POSTPONEMENT_NOT_OPEN: classII("POSTPONEMENT_NOT_OPEN", ["openPairings"]),
  POSTPONEMENT_NOT_PARTY: classII("POSTPONEMENT_NOT_PARTY", ["openPairings"]),
  // The request is answered or withdrawn first (the pairing view's Postpone dialog).
  TEAM_EDIT_OPEN_POSTPONEMENT: classII("TEAM_EDIT_OPEN_POSTPONEMENT", ["openPairings"]),
  // A regulation preset (src/lib/league/regulation-apply.ts): accepting
  // re-ranks the played rounds by the preset's rules / sets the bye to 0.
  REGULATION_PRESET_AFTER_RESULTS: classI("REGULATION_PRESET_AFTER_RESULTS"),
  REGULATION_PRESET_BYE_RESET: classI("REGULATION_PRESET_BYE_RESET"),
  // Team leagues, Phase 4 (src/lib/league/lineup-rules.ts): accepting fields
  // the lineup as it is (the accepted rules are stored with the lineup).
  LINEUP_BOARD_ORDER: classI("LINEUP_BOARD_ORDER"),
  LINEUP_TOO_HIGH: classI("LINEUP_TOO_HIGH"),
  LINEUP_EMPTY_NOT_LAST: classI("LINEUP_EMPTY_NOT_LAST"),
  LINEUP_EMPTY_NOT_FORFEIT: classI("LINEUP_EMPTY_NOT_FORFEIT", ["enterResults"]),
  // A player on two boards: no board can hold it — change the lineup.
  LINEUP_DUPLICATE_PLAYER: classII("LINEUP_DUPLICATE_PLAYER", ["changeLineup"]),
  LINEUP_MIN_PLAYERS: classI("LINEUP_MIN_PLAYERS"),
  LINEUP_NOT_IN_SQUAD: classI("LINEUP_NOT_IN_SQUAD"),
  LINEUP_NOT_APPROVED: classI("LINEUP_NOT_APPROVED"),
  LINEUP_NOT_VALID: classI("LINEUP_NOT_VALID"),
  LINEUP_NOT_ON_TEAM_LIST: classI("LINEUP_NOT_ON_TEAM_LIST"),
  LINEUP_GUEST_QUOTA: classI("LINEUP_GUEST_QUOTA"),
  LINEUP_FORFEIT_CAP: classI("LINEUP_FORFEIT_CAP"),
  LINEUP_LOCK_IN: classI("LINEUP_LOCK_IN"),
  LINEUP_SAME_DAY: classI("LINEUP_SAME_DAY"),
  LINEUP_PLAYER_OTHER_TEAM: classII("LINEUP_PLAYER_OTHER_TEAM", ["changeLineup"]),
  DELETE_PLAYER_IN_LINEUP: classII("DELETE_PLAYER_IN_LINEUP", ["withdrawPlayer", "openPairings"]),
  // Squad list (Phase 4): accepting adds the late entry / the entry on
  // another club's list as well / confirms the participation late.
  SQUAD_AFTER_DEADLINE: classI("SQUAD_AFTER_DEADLINE"),
  PARTICIPATION_AFTER_DEADLINE: classI("PARTICIPATION_AFTER_DEADLINE"),
  // Team lists (league WTO port, phases 2–3): accepting writes the list as it is.
  SQUAD_LIST_TOO_LONG: classI("SQUAD_LIST_TOO_LONG"),
  SQUAD_TOO_MANY_TEAMS: classI("SQUAD_TOO_MANY_TEAMS"),
  SQUAD_RESERVE_NOT_HIGHER: classI("SQUAD_RESERVE_NOT_HIGHER"),
  SQUAD_TOO_MANY_GUESTS: classI("SQUAD_TOO_MANY_GUESTS"),
  SQUAD_TOP_BOARDS_RATING: classI("SQUAD_TOP_BOARDS_RATING"),
  SQUAD_TOO_FEW_REGULARS: classI("SQUAD_TOO_FEW_REGULARS"),
  SQUAD_JOINT_TEAM_NOT_ALLOWED: classI("SQUAD_JOINT_TEAM_NOT_ALLOWED"),
  SQUAD_WINDOW_CLOSED: classI("SQUAD_WINDOW_CLOSED"),
  SQUAD_MOVE_AFTER_START: classI("SQUAD_MOVE_AFTER_START"),
  // A notice of the readiness panel (never a block): the director confirms or asks the teams.
  TEAM_PARTICIPATION_UNCONFIRMED: classII("TEAM_PARTICIPATION_UNCONFIRMED", ["openTeams"]),
  // An entry with games keeps its record: end its validity instead.
  SQUAD_ENTRY_FIELDED: classII("SQUAD_ENTRY_FIELDED", ["endSquadValidity"]),
  GROUPS_INCOMPLETE: classII("GROUPS_INCOMPLETE", ["openPlayers", "pairManually"]),
  RR_HOST_REQUIRED: classII("RR_HOST_REQUIRED", ["chooseRrHost", "pairManually"]),
  STAGE_ROSTER_UNUSABLE: classII("STAGE_ROSTER_UNUSABLE", ["openSettings"]),
  KO_MATCH_TIED: classII("KO_MATCH_TIED", ["resolveTiedMatch", "pairManually"]),
  ENGINE_FAILED: classII("ENGINE_FAILED", ["pairManually", "tryOtherEngine", "openSettings"]),
  // Round 1 of a Swiss system under "rating required": the engine needs a
  // rating (or an estimate) per participant. Ways out: draw the starting list
  // by lot (not under FIDE mode), pair the unrated at the end of the list,
  // another rating display, or the ratings themselves.
  NO_RATING_FOR_DISPLAY: classII("NO_RATING_FOR_DISPLAY", [
    "drawUnratedLottery",
    "sortUnratedToEnd",
    "changeRatingDisplay",
    "updateRatings",
  ]),
  // "Uniform default rating" without a value: set it, or another policy.
  BLANKET_DEFAULT_NOT_CONFIGURED: classII("BLANKET_DEFAULT_NOT_CONFIGURED", [
    "openSettings",
    "sortUnratedToEnd",
    "updateRatings",
  ]),
  // The round a bracket advances from holds no result (a round completed
  // without results, a deleted round): enter them, or pair the next round by hand.
  KO_NOTHING_TO_ADVANCE: classII("KO_NOTHING_TO_ADVANCE", ["openPairings", "pairManually"]),
  // A hand-made bracket round whose layout automatic advancement cannot read
  // (slot count, a player left out or carried on): the next rounds of the
  // bracket are made by hand too.
  KO_MANUAL_LAYOUT: classII("KO_MANUAL_LAYOUT", ["pairManually"]),
  // Rounds PATCH `action: "forceComplete"`: always asked for explicitly.
  FORCE_COMPLETE_ROUND: classI("FORCE_COMPLETE_ROUND"),
  // Accepting decides each named match as it stands: 0–0, both teams lose by forfeit.
  FORCE_COMPLETE_MISSING_LINEUPS: classI("FORCE_COMPLETE_MISSING_LINEUPS"),
  // A decided bracket match gets another winner while a later round already
  // holds its players (altbach-day FINDING-05): delete the later rounds first.
  KO_RESULT_LATER_ROUND: classII("KO_RESULT_LATER_ROUND", ["deleteRound", "openPairings"]),
  // Accepting drops the results that depend on the corrected match (backup first).
  KO_RESULT_RECALCULATE: classI("KO_RESULT_RECALCULATE"),
  // Team pairing editor: a round with results is not re-paired.
  ROUND_NOT_PAIRED: classII("ROUND_NOT_PAIRED", ["enterResults"]),
  // Team pairing editor: accepting reinstates the withdrawn team(s).
  TEAM_WITHDRAWN: classI("TEAM_WITHDRAWN", ["openTeams"]),
  // Pairing editor, WAM: a game across groups counts in neither group's standings.
  WAM_CROSS_GROUP_GAME: classI("WAM_CROSS_GROUP_GAME"),
  // Regenerate: accepting replaces pairings the arbiter made by hand.
  REGENERATE_HAND_MADE_ROUND: classI("REGENERATE_HAND_MADE_ROUND"),
  // Rounds DELETE, round robin / WAM: the schedule is deleted as one unit;
  // accepting deletes every round with its results (backup first).
  DELETE_SCHEDULE_WITH_RESULTS: classI("DELETE_SCHEDULE_WITH_RESULTS"),
  // Type conversion with rounds (docs/plans/arbiter-flexibility.md, Phase 3).
  // Accepting keeps the played rounds, deletes the unplayed ones (backup
  // first) and pairs the next round by the new system.
  CONVERT_AFTER_ROUNDS: classI("CONVERT_AFTER_ROUNDS", ["openPairings"]),
  // Some results of a round are in: finish, force-complete or delete it first.
  CONVERT_ROUND_IN_PROGRESS: classII("CONVERT_ROUND_IN_PROGRESS", [
    "enterResults",
    "forceCompleteRound",
    "deleteRound",
    "openPairings",
  ]),
  // A bracket has no score table to continue from.
  CONVERT_FROM_KNOCKOUT: classII("CONVERT_FROM_KNOCKOUT", ["copyTournament", "openPairings"]),
  // WAM groups are drawn before round 1.
  CONVERT_TO_WAM: classII("CONVERT_TO_WAM", ["copyTournament", "openPairings"]),
  // (WAM → knockout is an appended stage cut per group since A9, 2026-12-13.)
  CONVERT_WAM_KNOCKOUT_STARTED: classII("CONVERT_WAM_KNOCKOUT_STARTED", ["copyTournament", "openPairings"]),
  // Accepting: the players of smaller groups start with fewer games played.
  CONVERT_WAM_GROUPS_UNEVEN: classI("CONVERT_WAM_GROUPS_UNEVEN"),
  // An authored pipeline is the arbiter's format, not a mirror of the type.
  CONVERT_MULTI_STAGE: classII("CONVERT_MULTI_STAGE", ["openSettings", "copyTournament"]),
  // FIDE mode is Swiss-only and cannot be switched off, only revoked:
  // accepting (the FIDE break-glass) revokes it for good and converts.
  CONVERT_FIDE_MODE: fideBreakGlass("CONVERT_FIDE_MODE", ["openSettings"]),
  // A stage pairing another system than Swiss under FIDE mode (POST /stages,
  // from-preset): accepting (the FIDE break-glass) revokes it for good.
  STAGE_FIDE_MODE: fideBreakGlass("STAGE_FIDE_MODE"),
  // A converted round robin: a full Berger schedule from round 1 would make
  // players who already met play again.
  RR_SCHEDULE_FORCES_REMATCHES: classII("RR_SCHEDULE_FORCES_REMATCHES", ["pairManually", "openSettings"]),
  // ─── Late entry (Phase 4) ──────────────────────────────────────────
  // The two notices are not refusals: the entrant is added (201) and the
  // answer's `notice` explains what the arbiter must still do.
  // A round robin, WAM or bracket does not pair a late entrant automatically.
  LATE_ENTRY_NOT_PAIRED: classII("LATE_ENTRY_NOT_PAIRED", ["createRoundByHand", "convertToSwiss", "placeInByeSlot"]),
  // Swiss: a round is already paired; the entrant is not in it.
  LATE_ENTRY_OPEN_ROUND: classII("LATE_ENTRY_OPEN_ROUND", ["openPairings"]),
  // The same for a withdrawn player reinstated while a Swiss round is paired:
  // the round was paired without them (a notice of the PATCH, not a refusal).
  REINSTATED_OPEN_ROUND: classII("REINSTATED_OPEN_ROUND", ["openPairings"]),
  // The same for "activate all", naming every player left out (F-A3).
  REINSTATED_OPEN_ROUND_SEVERAL: classII("REINSTATED_OPEN_ROUND_SEVERAL", ["openPairings"]),
  // FIDE mode: a missed round scores zero or the requested-bye value;
  // accepting another value revokes FIDE mode.
  LATE_ENTRY_FIDE_BYE: fideBreakGlass("LATE_ENTRY_FIDE_BYE"),
  // ─── Player move (Phase 4) ─────────────────────────────────────────
  // The source started: accepting withdraws the player there (games kept)
  // and enters a new player in the target (a late entrant if it started).
  MOVE_SOURCE_STARTED: classI("MOVE_SOURCE_STARTED"),
  // Only the target started: accepting moves the player into it as a late entrant.
  MOVE_DEST_STARTED: classI("MOVE_DEST_STARTED"),
  // A game of the player in the source's current round has no result yet.
  MOVE_OPEN_GAME: classII("MOVE_OPEN_GAME", ["openPairings"]),
  // The person is active in the target already (a move repeated after the
  // start): moving again would enter them twice. The target's player list.
  MOVE_ALREADY_IN_TARGET: classII("MOVE_ALREADY_IN_TARGET", ["openPlayers"]),
  // The target is finished: a new participant would change its final
  // standings. Reopen it first (its overview), then move.
  MOVE_DEST_COMPLETED: classII("MOVE_DEST_COMPLETED", ["reopenTournament", "copyTournament"]),
  // An add / import / approval into a finished tournament (F-A2): reopen first;
  // a knockout (no "Reopen", its bracket decides) offers a copy instead.
  ENTRY_TOURNAMENT_COMPLETED: classII("ENTRY_TOURNAMENT_COMPLETED", ["reopenTournamentToAdd", "copyTournament"]),
  // ─── Player / team refusals (Phase 4 sweep) ───────────────────────
  // Deleting cascades the games away: never overridable.
  DELETE_PLAYER_WITH_GAMES: classII("DELETE_PLAYER_WITH_GAMES", ["withdrawPlayer"]),
  DELETE_ALL_PLAYERS_WITH_GAMES: classII("DELETE_ALL_PLAYERS_WITH_GAMES", ["withdrawAllPlayers", "openPairings"]),
  DELETE_TEAM_WITH_GAMES: classII("DELETE_TEAM_WITH_GAMES", ["withdrawTeam"]),
  // Pairing editor: accepting reinstates the withdrawn player(s).
  PLAYER_WITHDRAWN: classI("PLAYER_WITHDRAWN", ["openPlayers"]),
  // Round robin / WAM / knockout: the schedule or bracket was drawn from the
  // starting ranks; re-sorting would not re-draw it.
  RESORT_SCHEDULE_BOUND: classII("RESORT_SCHEDULE_BOUND", ["openPairings", "copyTournament"]),
  // Manual knockout seeding once the bracket's first round exists.
  KO_SEEDING_AFTER_START: classII("KO_SEEDING_AFTER_START", ["openPairings"]),
  // Check-in "mark absent" withdraws everyone not checked in — only before a round was played.
  MARK_ABSENT_AFTER_ROUND: classII("MARK_ABSENT_AFTER_ROUND", ["openPlayers"]),
  // Exclusions (announced byes) are read when a Swiss round is paired.
  EXCLUSIONS_ROUND_STARTED: classII("EXCLUSIONS_ROUND_STARTED", ["openPairings"]),
  EXCLUSIONS_NOT_SWISS: classII("EXCLUSIONS_NOT_SWISS", ["openPairings"]),
  // Team lineup: a board with a result keeps its players.
  LINEUP_AFTER_RESULT: classII("LINEUP_AFTER_RESULT", ["enterResults"]),
  // Pairing editors on a round under way: a game (team match) with an entered
  // result stays as it is; everything else can still be changed.
  PAIRING_HAS_RESULT: classII("PAIRING_HAS_RESULT", ["enterResults"]),
  // ─── Pairing preview (Phase 5) ─────────────────────────────────────
  // The commit of a previewed round found the tournament changed since the
  // preview: nothing is created; the arbiter looks at the new preview.
  PREVIEW_STALE: classII("PREVIEW_STALE", ["previewAgain"]),
  // ─── Test copies (Phase 6) ─────────────────────────────────────────
  // Never overridable: a test copy holds random results and practice data;
  // publishing it, rating it or mailing from it would present invented games
  // as real ones. The way out is a real tournament (a normal copy, or the
  // original).
  TEST_COPY_NOT_PUBLIC: classII("TEST_COPY_NOT_PUBLIC", ["copyAsRealTournament"]),
  TEST_COPY_RATING_EXPORT: classII("TEST_COPY_RATING_EXPORT", ["openOriginal"]),
  TEST_COPY_NO_MAIL: classII("TEST_COPY_NO_MAIL", ["openOriginal"]),
  // Played rounds are copied only into a test copy: a normal copy with the
  // original's games would count every game twice (ratings, profiles, rankings).
  COPY_ROUNDS_NEEDS_TEST: classII("COPY_ROUNDS_NEEDS_TEST", ["createTestCopy"]),
  // Random results protect real tournaments: only a test copy takes them,
  // whatever acknowledgement or alias a request carries.
  FILL_RANDOM_NOT_TEST_COPY: classII("FILL_RANDOM_NOT_TEST_COPY", ["createTestCopy"]),
  // A test copy's backup carries its random results: restored over a real
  // tournament they would become real games. Never overridable, whatever
  // acknowledgement or alias a request carries; the backup imports as a new
  // tournament (a test copy) instead.
  RESTORE_TEST_COPY_OVER_REAL: classII("RESTORE_TEST_COPY_OVER_REAL", ["importAsNewTournament"]),
  // An uploaded backup of another tournament (its id, or for an older backup
  // its type / name, differ): restoring it replaces this tournament with that
  // one. The arbiter may accept (the BEFORE_RESTORE snapshot undoes it) or
  // import the backup as a new tournament instead.
  RESTORE_OTHER_TOURNAMENT: classI("RESTORE_OTHER_TOURNAMENT", ["importAsNewTournament"]),
  // Two generations of the same round at once (two tabs, a double click, two
  // arbiters): the other one created it first, this one wrote nothing. The
  // arbiter looks at the round that exists.
  ROUND_ALREADY_CREATED: classII("ROUND_ALREADY_CREATED", ["reloadRounds", "openPairings"]),
  // FIDE mode (C.04.2): a Swiss round 1 is paired from the list sorted by
  // rating. No break-glass here (FIDE mode is revoked only by the break-glass
  // of another blocked action, never in the settings): sort the list first.
  FIDE_UNSORTED_START: classII("FIDE_UNSORTED_START", ["openPlayers"]),
  // FIDE mode (C.04.2 §2.1): every unrated player needs an estimated rating;
  // a lottery would seed them at random. Enter the estimates instead.
  FIDE_UNRATED_LOTTERY: classII("FIDE_UNRATED_LOTTERY", ["openPlayers"]),
  // The lottery lifts the "rating required" policy for round 1 of a Swiss
  // tournament only; anywhere else the round is generated without it.
  UNRATED_LOTTERY_NOT_APPLICABLE: classII("UNRATED_LOTTERY_NOT_APPLICABLE", ["generateWithoutLottery"]),
  // ─── Type and stage system disagree (final review) ─────────────────
  // A started tournament whose type says one system while its single
  // implicit stage pairs by another: no engine round until both agree. The
  // repair is a type conversion planned from the stage's system; a round
  // made by hand is not stopped by it.
  STAGE_TYPE_MISMATCH: classII("STAGE_TYPE_MISMATCH", ["repairTypeMismatch", "pairManually"]),
  // Accepting sets the type to the system that paired every round: nothing is deleted.
  CONVERT_KEEP_PAIRING_SYSTEM: classI("CONVERT_KEEP_PAIRING_SYSTEM", ["openPairings"]),
  // ─── Settings PUT and the conversion before round 1 (final review) ─
  // Knockout bracket format / games per match / seeding once round 1 exists:
  // the paired rounds depend on them. Reset (every round goes) or a copy.
  KO_BRACKET_LOCKED: classII("KO_BRACKET_LOCKED", ["resetTournament", "copyTournament"]),
  // Chess960 settings once a round exists: the drawn positions depend on
  // them. A round's position can still be overridden on the pairings page.
  CHESS960_LOCKED: classII("CHESS960_LOCKED", ["resetTournament", "copyTournament", "openPairings"]),
  // Encounter settings (several games per Swiss round) once a round exists:
  // the rounds were paired on the points they give.
  ENCOUNTER_SETTINGS_LOCKED: classII("ENCOUNTER_SETTINGS_LOCKED", ["resetTournament", "copyTournament"]),
  ROUND_PHASES_LOCKED: classII("ROUND_PHASES_LOCKED", ["resetTournament", "copyTournament"]),
  // Online play or its time control while an online game runs or is paused:
  // its clocks were set from them. Finish, adjudicate or abort the games first.
  ONLINE_SETTINGS_LOCKED: classII("ONLINE_SETTINGS_LOCKED", ["openOnline"]),
  // Deleting a round (or the schedule) takes its online games with it: while
  // one runs or is paused its players are at the board. Finish, adjudicate or
  // abort the games first.
  ONLINE_GAMES_RUNNING: classII("ONLINE_GAMES_RUNNING", ["openOnline"]),
  // The tournament is checked out to the offline app (one writer = the
  // laptop). Never overridable, whatever acknowledgement or alias a request
  // carries: only the check-in, or the owner's / an admin's release on the
  // overview (DELETE …/offline/checkout), ends it.
  TOURNAMENT_CHECKED_OUT: classII("TOURNAMENT_CHECKED_OUT", ["openCheckout"]),
  // The offline app (finding 73). Class ii: nothing to accept, only a way out.
  SYNC_CHECKOUT_RELEASED: classII("SYNC_CHECKOUT_RELEASED", ["uploadAsNew"]),
  SYNC_APP_OUTDATED: classII("SYNC_APP_OUTDATED", ["openDownload"]),
  SYNC_UNIT_BUSY: classII("SYNC_UNIT_BUSY", ["retrySyncAction"]),
  SYNC_REVISION_MISMATCH: classII("SYNC_REVISION_MISMATCH", ["fetchSyncStatus", "uploadAsNew"]),
  OFFLINE_DELETE_LINKED: classII("OFFLINE_DELETE_LINKED", ["openSync"]),
  OFFLINE_RESTORE_LINKED: classII("OFFLINE_RESTORE_LINKED", ["openSync"]),
  OFFLINE_MOVE_OTHER_UNIT: classII("OFFLINE_MOVE_OTHER_UNIT", ["openSync"]),
  OFFLINE_EVENT_LINKED: classII("OFFLINE_EVENT_LINKED", ["openSync"]),
  OFFLINE_ATTACH_LINKED: classII("OFFLINE_ATTACH_LINKED", ["openSync"]),
  // `rounds` below a round that exists: delete the rounds above it first.
  ROUNDS_BELOW_EXISTING: classII("ROUNDS_BELOW_EXISTING", ["openPairings", "resetTournament"]),
  // `rounds` below a PENDING round that holds a bye request, an exclusion
  // (or a restored placeholder's rows): remove them first (review F6).
  ROUNDS_BELOW_PENDING_ROUND: classII("ROUNDS_BELOW_PENDING_ROUND", ["openPairings"]),
  // A conversion before round 1 of a multi-stage tournament: accepting
  // replaces the stage plan by the new type's single stage (nothing played).
  CONVERT_REPLACES_STAGE_PLAN: classI("CONVERT_REPLACES_STAGE_PLAN"),
  // ─── Final review ──────────────────────────────────────────────────
  // Reinstating a row a move withdrew while the person is active in another
  // tournament of the event: accepting enters them in both (backup first);
  // the way out is moving them back from the other tournament.
  PLAYER_ACTIVE_ELSEWHERE: classI("PLAYER_ACTIVE_ELSEWHERE", ["moveBackInstead"]),
  // ─── Readiness notices (final review, finding 12) ─────────────────
  // A team short of boards is paired; each board it cannot staff is lost by
  // forfeit. Ways out: add a reserve (team list) or reinstate a member.
  TEAM_SHORT_OF_BOARDS: classII("TEAM_SHORT_OF_BOARDS", ["openTeams", "openPlayers"]),
  // Swiss / round-robin team without any active player: not paired.
  TEAM_NO_ACTIVE_PLAYERS: classII("TEAM_NO_ACTIVE_PLAYERS", ["openTeams", "openPlayers"]),
  // ─── Team options a team system does not have (altbach-day FINDING-17 / 18) ─
  // Stored before the settings refused them (src/lib/team/system-options.ts):
  // a team knockout has no double-elimination bracket, a team round robin no
  // Scheveningen / simultaneous schedule. The way out is the settings.
  KO_TEAM_DOUBLE_ELIMINATION: classII("KO_TEAM_DOUBLE_ELIMINATION", ["openSettings"]),
  RR_TEAM_MODE_UNSUPPORTED: classII("RR_TEAM_MODE_UNSUPPORTED", ["openSettings", "pairManually"]),
  // ─── WAM groups once the schedule paired them (altbach-day FINDING-28) ─
  // The group tables are built from the players' current groups: a move (or
  // clearing the groups) would take the games played out of every table
  // (src/lib/wam/group-change.ts). Ways out: the pairings page (delete the
  // schedule, regroup, generate again) or a copy of the tournament.
  WAM_GROUP_SCHEDULE_BOUND: classII("WAM_GROUP_SCHEDULE_BOUND", ["openPairings", "copyTournament"]),
  // ─── Scheveningen groups once a round is paired (decision 2026-12-13, open-issues A11) ─
  // The schedule was paired from the A / B groups: a new split would no longer
  // say who plays whom. Ways out: the pairings page (delete the rounds, split
  // again) or a copy of the tournament.
  SCHEVENINGEN_GROUPS_SCHEDULE_BOUND: classII("SCHEVENINGEN_GROUPS_SCHEDULE_BOUND", ["openPairings", "copyTournament"]),
  // ─── Updating a tournament from a SwissChess file (jonas-swt-overwrite) ─
  // Never guess a mapping: the arbiter tells the players apart (in SwissChess,
  // or here when this tournament holds an id twice) or imports the file as a
  // new tournament. No acknowledgement lifts these.
  SWT_OVERWRITE_AMBIGUOUS: classII("SWT_OVERWRITE_AMBIGUOUS", ["openPlayers", "importSwtAsNewTournament"]),
  SWT_OVERWRITE_KIND_MISMATCH: classII("SWT_OVERWRITE_KIND_MISMATCH", ["importSwtAsNewTournament"]),
  SWT_OVERWRITE_UNSUPPORTED_TOURNAMENT: classII("SWT_OVERWRITE_UNSUPPORTED_TOURNAMENT", ["importSwtAsNewTournament"]),
  // (The decoder refuses a file without players first; this guards the planner.)
  SWT_OVERWRITE_EMPTY: classII("SWT_OVERWRITE_EMPTY", ["openPlayers"]),
  // The first update of a tournament not created from the file, an update of
  // a finished one, a file that matches few players (another tournament?),
  // a file older than what is entered here, removals that lose account
  // links: each accepted once (the BEFORE_SWT_OVERWRITE backup undoes it).
  SWT_OVERWRITE: classI("SWT_OVERWRITE"),
  SWT_OVERWRITE_COMPLETED: classI("SWT_OVERWRITE_COMPLETED"),
  SWT_OVERWRITE_OTHER_TOURNAMENT: classI("SWT_OVERWRITE_OTHER_TOURNAMENT", ["importSwtAsNewTournament"]),
  SWT_OVERWRITE_FILE_BEHIND: classI("SWT_OVERWRITE_FILE_BEHIND"),
  SWT_OVERWRITE_REMOVES_LINKED: classI("SWT_OVERWRITE_REMOVES_LINKED", ["openPlayers"]),
  // A team league division's own data the update deletes (lineups, match
  // reports, postponement requests; the teams the file drops with their club
  // link and officials) — the match dates, venues and remarks are carried
  // where the file pairs the same two teams in the same round.
  SWT_OVERWRITE_LEAGUE_DATA: classI("SWT_OVERWRITE_LEAGUE_DATA"),
};

/** Every key a block definition or workaround names, for the i18n key test. */
export const BLOCK_MESSAGE_KEYS: readonly string[] = [
  ...Object.values(BLOCKS).flatMap((b) => [
    b.reasonKey,
    ...(b.consequenceKey ? [b.consequenceKey] : []),
    ...(b.manualConsequenceKey ? [b.manualConsequenceKey] : []),
  ]),
  ...WORKAROUND_IDS.map((id) => `workaround.${id}`),
];

export function isBlockCode(value: unknown): value is BlockCode {
  return typeof value === "string" && (BLOCK_CODES as readonly string[]).includes(value);
}
