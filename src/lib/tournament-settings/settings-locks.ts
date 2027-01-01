/**
 * The locks of the plain settings update (PUT /api/tournaments/[id] without
 * `action`): what the generic settings form may not change, given the stored
 * row and the rounds that exist.
 *
 * - a test copy stays a private draft outside every event
 *   (docs/plans/arbiter-flexibility.md, Phase 6);
 * - no type change (convertType does that, with its type-pair-specific reset);
 * - `rounds` never below a round that exists;
 * - the knockout bracket shape, the Chess960 settings and the encounter
 *   settings (several games per Swiss round) are frozen once a
 *   round exists that is not a PENDING placeholder (round-facts.ts);
 * - online play and its time control are frozen while an online game is
 *   running or paused (docs/plans/online-play.md).
 *
 * The FIDE-mode rules, checked between the round-count rule and the bracket
 * lock, are in `fide-mode-rules.ts`.
 *
 * Pure. A refusal is a bare `tournamentApi` key (`{ code }`, the route's 400)
 * or an explained block (`BlockInstance`, the route's `blocked()`). The
 * `is…Locked` predicates are what the settings form greys out on, so form and
 * server decide alike. Type-only imports: client components import this module.
 */
import { roundPhasesText } from "@/lib/round-phases/phases";
import { readRoundSections, readSections } from "@/lib/match-format/sections";
import { readRoundGames } from "@/lib/knockout/round-games";
import type { Tournament } from "@/generated/prisma/client";
import type { BlockInstance } from "@/lib/blocks/response";
import type { TournamentFormValues } from "@/lib/validations/tournament";
import { testCopyNotPublicBlock } from "@/lib/test-copy";
import { ENCOUNTER_DEFAULTS, ENCOUNTER_FIELDS, type EncounterColumns } from "@/lib/encounter/config";
import { isKnockoutSystem } from "@/lib/tournament-types";
import { isGroupKnockout } from "@/lib/wam/game-form";

/**
 * Every `tournamentApi` key this module hands to the route: the bare 400 key
 * of a type change and the `error` keys of its blocks.
 */
export const SETTINGS_LOCK_MESSAGE_KEYS = [
  "typeChangeUseConvert",
  "cannotShrinkRoundsBelowExisting",
  "knockoutConfigLockedAfterRound1",
  "chess960ConfigLockedAfterRound1",
  "onlinePlayLockedWhileGamesRun",
  "encounterSettingsLockedAfterRound1",
  "roundPhasesLockedAfterRound1",
] as const;

// ── Predicates shared with the settings form ──

/** A test copy's visibility is DRAFT and cannot be changed (TEST_COPY_NOT_PUBLIC). */
export function isTestCopyVisibilityLocked(isTestCopy: boolean): boolean {
  return isTestCopy;
}

/**
 * The bracket shape (`koGamesPerMatch`, `koBracketFormat`,
 * `koSeedingMethod`) is locked (KO_BRACKET_LOCKED) once a round of the
 * bracket exists: for a knockout type any round; for every other type (a
 * WAM / Swiss / round robin with an appended knockout stage, review
 * finding 5 of the WAM knockout on stages) a round paired by a bracket
 * system (`hasBracketRounds`, the round's own system or its stage's).
 */
export function isKoBracketShapeLocked(hasRounds: boolean, hasBracketRounds = hasRounds): boolean {
  return hasRounds && hasBracketRounds;
}

/** Whether the request changes the bracket shape (a field it does not name is no change). */
export function changesKoBracketShape(
  current: Pick<Tournament, "koGamesPerMatch" | "koBracketFormat" | "koSeedingMethod"> & {
    koRoundGames?: unknown;
    isMatch?: boolean;
    matchFirstWhite?: string;
    matchSections?: unknown;
    koRoundSections?: unknown;
    koAllStartUpper?: boolean;
    koUpperStartCount?: number | null;
    koLowerStartCount?: number | null;
    koGrandFinalMode?: string | null;
  },
  next: Pick<TournamentFormValues, "koGamesPerMatch" | "koBracketFormat" | "koSeedingMethod" | "koRoundGames"> &
    Partial<Pick<TournamentFormValues, "koAllStartUpper" | "koUpperStartCount" | "koLowerStartCount" | "koGrandFinalMode" | "isMatch" | "matchFirstWhite" | "matchSections" | "koRoundSections">>,
): boolean {
  return (
    (next.koGamesPerMatch !== undefined && next.koGamesPerMatch !== current.koGamesPerMatch) ||
    (next.koBracketFormat !== undefined && next.koBracketFormat !== current.koBracketFormat) ||
    (next.koSeedingMethod !== undefined && next.koSeedingMethod !== current.koSeedingMethod) ||
    // Double elimination: who starts where and whether the grand final may be played twice.
    (next.koAllStartUpper !== undefined && next.koAllStartUpper !== (current.koAllStartUpper ?? true)) ||
    (next.koUpperStartCount !== undefined && next.koUpperStartCount !== (current.koUpperStartCount ?? null)) ||
    (next.koLowerStartCount !== undefined && next.koLowerStartCount !== (current.koLowerStartCount ?? null)) ||
    (current.koBracketFormat === "DOUBLE_ELIMINATION" &&
      next.koGrandFinalMode !== undefined &&
      (next.koGrandFinalMode ?? "SINGLE_FINAL") !== (current.koGrandFinalMode ?? "SINGLE_FINAL")) ||
    (next.isMatch !== undefined && next.isMatch !== (current.isMatch ?? false)) ||
    (next.matchFirstWhite !== undefined && next.matchFirstWhite !== (current.matchFirstWhite ?? "FIRST")) ||
    // The sections of a paired round change on the same route as its number of games.
    (next.matchSections !== undefined && sectionsText(next.matchSections) !== sectionsText(current.matchSections)) ||
    (next.koRoundSections !== undefined && roundSectionsText(next.koRoundSections) !== roundSectionsText(current.koRoundSections)) ||
    // Once paired, a round's own number changes on its own route (knockout-games), which adds and drops the games.
    (next.koRoundGames !== undefined && roundGamesText(next.koRoundGames) !== roundGamesText(current.koRoundGames))
  );
}

function sectionsText(value: unknown): string {
  return JSON.stringify(readSections(value));
}

function roundSectionsText(value: unknown): string {
  return JSON.stringify(Object.entries(readRoundSections(value)).sort(([a], [b]) => a.localeCompare(b)));
}

function roundGamesText(value: unknown): string {
  return JSON.stringify(Object.entries(readRoundGames(value)).sort(([a], [b]) => a.localeCompare(b)));
}

/**
 * Once any round exists, the Chess960 flag, mode and preset position are
 * locked (CHESS960_LOCKED).
 */
export function isChess960SettingsLocked(hasRounds: boolean): boolean {
  return hasRounds;
}

/**
 * The encounter settings (several games per Swiss round,
 * docs/plans/swiss-encounters.md) are locked (ENCOUNTER_SETTINGS_LOCKED) once
 * a round exists: the rounds were paired on the points they give, and the
 * single games entered belong to that number of games.
 */
export function isEncounterSettingsLocked(hasRounds: boolean): boolean {
  return hasRounds;
}

/** Whether the request changes an encounter setting (a field it does not name is no change). */
export function changesEncounterSettings(
  current: Partial<EncounterColumns>,
  next: Partial<EncounterColumns>,
): boolean {
  return (
    ENCOUNTER_FIELDS.some((field) => next[field] !== undefined && next[field] !== (current[field] ?? ENCOUNTER_DEFAULTS[field])) ||
    // Once paired, the formats and weights change on the route of the games (knockout-games), after a warning.
    (next.encounterSections !== undefined && sectionsText(next.encounterSections) !== sectionsText(current.encounterSections))
  );
}

/**
 * Online play, its base time and increment are locked (ONLINE_SETTINGS_LOCKED)
 * while a game of the tournament is ACTIVE or PAUSED: its clocks were set from
 * them, and switching online play off would strand the game. The chat switch
 * stays free.
 */
export function isOnlineSettingsLocked(runningOnlineGames: number): boolean {
  return runningOnlineGames > 0;
}

/** Whether the request changes online play or its time control (a field it does not name is no change). */
export function changesOnlineSettings(
  current: Pick<Tournament, "onlinePlay" | "onlineBaseMinutes" | "onlineIncrementSeconds">,
  next: Pick<TournamentFormValues, "onlinePlay" | "onlineBaseMinutes" | "onlineIncrementSeconds">,
): boolean {
  return (
    (next.onlinePlay !== undefined && next.onlinePlay !== current.onlinePlay) ||
    (next.onlineBaseMinutes !== undefined && next.onlineBaseMinutes !== current.onlineBaseMinutes) ||
    (next.onlineIncrementSeconds !== undefined && next.onlineIncrementSeconds !== current.onlineIncrementSeconds)
  );
}

/** The block of a change to online play or its time control while games run. */
export function onlineSettingsLockedBlock(runningOnlineGames: number): BlockInstance {
  return {
    code: "ONLINE_SETTINGS_LOCKED",
    error: { ns: "tournamentApi", key: "onlinePlayLockedWhileGamesRun", params: { count: runningOnlineGames } },
    params: { count: runningOnlineGames },
  };
}

// ── Server-side checks ──

/** The stored row's fields the locks compare against. */
export type SettingsLockCurrent = Pick<
  Tournament,
  | "type"
  | "rounds"
  | "isTestCopy"
  | "eventId"
  | "koGamesPerMatch"
  | "koBracketFormat"
  | "wamGameForm"
  | "koSeedingMethod"
  | "chess960"
  | "chess960Mode"
  | "chess960Sp"
  | "onlinePlay"
  | "onlineBaseMinutes"
  | "onlineIncrementSeconds"
> &
  Partial<EncounterColumns> & { roundPhases?: unknown };

/** The validated request (the stored row with the body's fields over it). */
export type SettingsLockNext = Pick<
  TournamentFormValues,
  | "type"
  | "rounds"
  | "koGamesPerMatch"
  | "koBracketFormat"
  | "wamGameForm"
  | "koSeedingMethod"
  | "chess960"
  | "chess960Mode"
  | "chess960Sp"
  | "onlinePlay"
  | "onlineBaseMinutes"
  | "onlineIncrementSeconds"
> &
  Partial<EncounterColumns> & { roundPhases?: unknown };

/** What the rounds of the tournament say, read once by the route. */
export interface SettingsRoundFacts {
  /** The rounds that are not PENDING placeholders (`readSettingsRoundFacts`). */
  roundCount: number;
  /**
   * The highest round number of those rounds (`null`: none). The structure
   * rule reads it only when the request lowers `rounds` (`lowersRounds`).
   */
  latestRoundNumber: number | null;
  /**
   * Rounds paired by a bracket system (the round's own, or its stage's).
   * Read only for a type that is no knockout type when the request changes
   * the bracket shape; absent otherwise.
   */
  bracketRoundCount?: number;
  /**
   * The tournament's online games that are ACTIVE or PAUSED. Read only when
   * the request changes online play or its time control; absent otherwise.
   */
  runningOnlineGames?: number;
}

/**
 * The test-copy rule. A body without `visibility` keeps a test copy DRAFT
 * (`forceDraft`: the form schema defaults a missing visibility to PUBLISHED);
 * any other visibility, or moving it into another event, is the block.
 */
export function checkTestCopySettings(
  current: Pick<SettingsLockCurrent, "isTestCopy" | "eventId">,
  next: { visibility?: string | null; eventId?: string | null },
  visibilitySent: boolean,
): { forceDraft: boolean; block: BlockInstance | null } {
  if (!isTestCopyVisibilityLocked(current.isTestCopy)) return { forceDraft: false, block: null };
  let forceDraft = false;
  let block: BlockInstance | null = null;
  if (!visibilitySent) {
    // The form schema defaults a missing visibility to PUBLISHED.
    forceDraft = true;
  } else if (next.visibility !== "DRAFT") {
    block = testCopyNotPublicBlock();
  }
  if (!block && next.eventId && next.eventId !== current.eventId) {
    block = testCopyNotPublicBlock();
  }
  return { forceDraft, block };
}

/** The request lowers `rounds`: the route reads the latest round number. */
export function lowersRounds(current: Pick<SettingsLockCurrent, "rounds">, next: Pick<SettingsLockNext, "rounds">): boolean {
  return next.rounds < current.rounds;
}

/**
 * The structure rules, before the FIDE-mode rules: a type change is the 400
 * `typeChangeUseConvert`; `rounds` below the latest existing round is the
 * block ROUNDS_BELOW_EXISTING (delete the rounds above first, or reset).
 */
export function checkSettingsStructure(
  current: Pick<SettingsLockCurrent, "type" | "rounds">,
  next: Pick<SettingsLockNext, "type" | "rounds">,
  facts: Pick<SettingsRoundFacts, "latestRoundNumber">,
): { code: "typeChangeUseConvert" } | { block: BlockInstance } | null {
  if (next.type !== current.type) {
    return { code: "typeChangeUseConvert" };
  }
  if (lowersRounds(current, next)) {
    const latest = facts.latestRoundNumber;
    if (latest !== null && next.rounds < latest) {
      // Explained (final review): delete the rounds above first, or reset.
      return {
        block: {
          code: "ROUNDS_BELOW_EXISTING",
          error: { ns: "tournamentApi", key: "cannotShrinkRoundsBelowExisting" },
          params: { rounds: next.rounds, latest },
        },
      };
    }
  }
  return null;
}

/**
 * The locks after the FIDE-mode rules, in order: the knockout bracket shape
 * (a knockout type, or a round of an appended bracket stage), then Chess960,
 * then the encounter settings, then online play (running games). A field the request does not name
 * never counts as a change.
 */
export function checkSettingsLocks(
  current: SettingsLockCurrent,
  next: SettingsLockNext,
  facts: Pick<SettingsRoundFacts, "roundCount" | "bracketRoundCount" | "runningOnlineGames">,
): BlockInstance | null {
  const hasRounds = facts.roundCount > 0;

  // Lock KO bracket-shape fields once any Round exists. Round 1 generation
  // snapshots ratings and creates pairings tied to koGamesPerMatch /
  // koBracketFormat / koSeedingMethod; mid-tournament changes would
  // corrupt aggregation, advancement, and the bracket structure.
  // koTiebreakPolicy and the per-stage time controls intentionally stay
  // editable — they only affect tiebreak rounds that haven't been
  // generated yet, so editing them carries no historical-data risk.
  // A knockout type: any round. Every other type: a round of an appended
  // bracket stage (review finding 5), by the round's stage system.
  const hasBracketRounds = isKnockoutSystem(next.type) || isGroupKnockout({ type: next.type, wamGameForm: next.wamGameForm ?? current.wamGameForm }) ? hasRounds : (facts.bracketRoundCount ?? 0) > 0;
  // How the groups of a WAM play: the rounds were paired for it.
  const changesGameForm = next.wamGameForm !== undefined && next.wamGameForm !== (current.wamGameForm ?? "ROUND_ROBIN");
  if ((changesKoBracketShape(current, next) && isKoBracketShapeLocked(hasRounds, hasBracketRounds)) || (changesGameForm && hasRounds)) {
    // Explained (final review): reset (every round goes) or a copy.
    return { code: "KO_BRACKET_LOCKED", error: { ns: "tournamentApi", key: "knockoutConfigLockedAfterRound1" } };
  }

  // Lock Chess960 variant + mode once any round exists. Drawn starting
  // positions are stored at the level the mode dictates (tournament /
  // round / game); flipping the flag or mode mid-tournament would orphan
  // them. SP changes go through the audited override endpoint instead.
  const wantsChess960Change =
    (next.chess960 !== undefined &&
      next.chess960 !== current.chess960) ||
    (next.chess960Mode !== undefined &&
      next.chess960Mode !== current.chess960Mode) ||
    (next.chess960Sp !== undefined &&
      (next.chess960Sp ?? null) !== current.chess960Sp);
  if (wantsChess960Change && isChess960SettingsLocked(hasRounds)) {
    // Explained (final review): reset, a copy, or a round's position
    // overridden on the pairings page.
    return { code: "CHESS960_LOCKED", error: { ns: "tournamentApi", key: "chess960ConfigLockedAfterRound1" } };
  }

  // Encounters: the rounds paired so far depend on their points, and the
  // single games on their number. Explained: reset or a copy.
  if (changesEncounterSettings(current, next) && isEncounterSettingsLocked(hasRounds)) {
    return {
      code: "ENCOUNTER_SETTINGS_LOCKED",
      error: { ns: "tournamentApi", key: "encounterSettingsLockedAfterRound1" },
    };
  }

  // The sections of rounds: the rounds played were stamped with their format
  // and paired on their weight.
  if (hasRounds && next.roundPhases !== undefined && roundPhasesText(next.roundPhases) !== roundPhasesText(current.roundPhases)) {
    return { code: "ROUND_PHASES_LOCKED", error: { ns: "tournamentApi", key: "roundPhasesLockedAfterRound1" } };
  }

  // Online play and its time control while a game runs (or is paused): its
  // clocks were set from them. Explained: finish, adjudicate or abort the
  // running games first (the Online tab). The chat switch is never locked.
  const running = facts.runningOnlineGames ?? 0;
  if (changesOnlineSettings(current, next) && isOnlineSettingsLocked(running)) {
    return onlineSettingsLockedBlock(running);
  }
  return null;
}
