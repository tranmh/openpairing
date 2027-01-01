import { describe, expect, test } from "vitest";
import en from "../../../../messages/en.json";
import de from "../../../../messages/de.json";
import {
  BLOCKS,
  BLOCK_CODES,
  BLOCK_MESSAGE_KEYS,
  WORKAROUNDS,
  WORKAROUND_IDS,
  effectiveDefinition,
  isBlockCode,
} from "../definitions";

function message(bundle: Record<string, unknown>, key: string): unknown {
  let node: unknown = bundle.blocks;
  for (const part of key.split(".")) {
    node = node && typeof node === "object" ? (node as Record<string, unknown>)[part] : undefined;
  }
  return node;
}

/** The classification of docs/plans/arbiter-flexibility.md (Phase 1). */
const EXPECTED_CLASS: Record<string, "i" | "ii"> = {
  TOURNAMENT_COMPLETED: "i",
  STAGES_ALL_COMPLETED: "ii",
  STAGE_SYSTEM_NOT_WIRED: "ii",
  STAGE_TRANSITION_PENDING: "ii",
  PREVIOUS_ROUND_INCOMPLETE: "ii",
  PARTICIPANTS_NOT_SORTED: "i",
  ROUNDS_LIMIT_REACHED: "i",
  SCHEDULE_ALREADY_GENERATED: "ii",
  NOT_ENOUGH_PARTICIPANTS: "ii",
  // Team leagues, Phase 3: postponing a match.
  POSTPONEMENT_LATER_DATE: "i",
  POSTPONEMENT_SHORT_NOTICE: "i",
  POSTPONEMENT_WITHOUT_CONSENT: "i",
  // League WTO port, phase 7 (SVW WTO § 14 (6)).
  POSTPONEMENT_LAST_ROUND: "i",
  POSTPONEMENT_PAST_NEXT_ROUND: "i",
  // League WTO port, phase 5 (SVW WTO § 8 (2)).
  TEAM_WITHDRAWAL_STRUCK: "i",
  TEAM_WITHDRAWAL_FORFEIT_REST: "i",
  TEAM_REINSTATE_RESULTS_CHANGED: "i",
  MATCH_STRUCK: "ii",
  // League WTO port, phase 6: moving a team between divisions.
  TEAM_MOVE_STARTED: "ii",
  TEAM_MOVE_OTHER_SEASON: "ii",
  // Team leagues, Phase 2b review: a regulation preset.
  REGULATION_PRESET_AFTER_RESULTS: "i",
  REGULATION_PRESET_BYE_RESET: "i",
  // Team leagues, Phase 4: lineup rules and squad lists.
  LINEUP_BOARD_ORDER: "i",
  LINEUP_TOO_HIGH: "i",
  LINEUP_EMPTY_NOT_LAST: "i",
  LINEUP_EMPTY_NOT_FORFEIT: "i",
  LINEUP_DUPLICATE_PLAYER: "ii",
  LINEUP_MIN_PLAYERS: "i",
  LINEUP_NOT_IN_SQUAD: "i",
  LINEUP_NOT_APPROVED: "i",
  LINEUP_NOT_VALID: "i",
  LINEUP_NOT_ON_TEAM_LIST: "i",
  LINEUP_GUEST_QUOTA: "i",
  LINEUP_FORFEIT_CAP: "i",
  LINEUP_LOCK_IN: "i",
  LINEUP_SAME_DAY: "i",
  LINEUP_PLAYER_OTHER_TEAM: "ii",
  DELETE_PLAYER_IN_LINEUP: "ii",
  SQUAD_AFTER_DEADLINE: "i",
  SQUAD_LIST_TOO_LONG: "i",
  SQUAD_TOO_MANY_TEAMS: "i",
  SQUAD_RESERVE_NOT_HIGHER: "i",
  SQUAD_TOO_MANY_GUESTS: "i",
  SQUAD_TOP_BOARDS_RATING: "i",
  SQUAD_TOO_FEW_REGULARS: "i",
  SQUAD_JOINT_TEAM_NOT_ALLOWED: "i",
  SQUAD_WINDOW_CLOSED: "i",
  SQUAD_MOVE_AFTER_START: "i",
  TEAM_PARTICIPATION_UNCONFIRMED: "ii",
  PARTICIPATION_AFTER_DEADLINE: "i",
  SQUAD_ENTRY_FIELDED: "ii",
  GROUPS_INCOMPLETE: "ii",
  RR_HOST_REQUIRED: "ii",
  STAGE_ROSTER_UNUSABLE: "ii",
  KO_MATCH_TIED: "ii",
  ENGINE_FAILED: "ii",
  KO_MANUAL_LAYOUT: "ii",
  FORCE_COMPLETE_ROUND: "i",
  FORCE_COMPLETE_MISSING_LINEUPS: "i",
  // Phase 2 — the hand-made round and its editors.
  ROUND_NOT_PAIRED: "ii",
  TEAM_WITHDRAWN: "i",
  WAM_CROSS_GROUP_GAME: "i",
  REGENERATE_HAND_MADE_ROUND: "i",
  DELETE_SCHEDULE_WITH_RESULTS: "i",
  // Phase 3 — conversion after rounds were played.
  CONVERT_AFTER_ROUNDS: "i",
  CONVERT_ROUND_IN_PROGRESS: "ii",
  CONVERT_FROM_KNOCKOUT: "ii",
  CONVERT_TO_WAM: "ii",
  CONVERT_WAM_KNOCKOUT_STARTED: "ii",
  CONVERT_WAM_GROUPS_UNEVEN: "i",
  CONVERT_MULTI_STAGE: "ii",
  // Final review, finding 10: the FIDE break-glass (accepting revokes FIDE mode).
  CONVERT_FIDE_MODE: "i",
  RR_SCHEDULE_FORCES_REMATCHES: "ii",
  // Phase 4 — late entry, player move, the player / team sweep.
  LATE_ENTRY_NOT_PAIRED: "ii",
  LATE_ENTRY_OPEN_ROUND: "ii",
  LATE_ENTRY_FIDE_BYE: "i",
  MOVE_SOURCE_STARTED: "i",
  MOVE_DEST_STARTED: "i",
  MOVE_OPEN_GAME: "ii",
  DELETE_PLAYER_WITH_GAMES: "ii",
  DELETE_ALL_PLAYERS_WITH_GAMES: "ii",
  DELETE_TEAM_WITH_GAMES: "ii",
  PLAYER_WITHDRAWN: "i",
  RESORT_SCHEDULE_BOUND: "ii",
  // Decision 2026-12-13: the Scheveningen auto-assign once a round is paired.
  SCHEVENINGEN_GROUPS_SCHEDULE_BOUND: "ii",
  KO_SEEDING_AFTER_START: "ii",
  MARK_ABSENT_AFTER_ROUND: "ii",
  EXCLUSIONS_ROUND_STARTED: "ii",
  EXCLUSIONS_NOT_SWISS: "ii",
  LINEUP_AFTER_RESULT: "ii",
  // Final review, finding 5: a game with a result in a round under way.
  PAIRING_HAS_RESULT: "ii",
  // Final review: the type disagrees with its single stage's system.
  STAGE_TYPE_MISMATCH: "ii",
  CONVERT_KEEP_PAIRING_SYSTEM: "i",
  // Final review, finding 10: the settings PUT / pre-start conversion refusals.
  KO_BRACKET_LOCKED: "ii",
  // Double elimination: a correction recalculates both brackets once accepted.
  KO_RESULT_RECALCULATE: "i",
  CHESS960_LOCKED: "ii",
  ENCOUNTER_SETTINGS_LOCKED: "ii",
  ROUND_PHASES_LOCKED: "ii",
  // Online play: its settings while a game runs.
  ONLINE_SETTINGS_LOCKED: "ii",
  ROUNDS_BELOW_EXISTING: "ii",
  ROUNDS_BELOW_PENDING_ROUND: "ii",
  STAGE_FIDE_MODE: "i",
  CONVERT_REPLACES_STAGE_PLAN: "i",
  // Final review: reinstating a row whose person a move made active elsewhere.
  PLAYER_ACTIVE_ELSEWHERE: "i",
  // altbach-day FINDING-26: another tournament's backup over this one.
  RESTORE_OTHER_TOURNAMENT: "i",
  // jonas-swt-overwrite: what an update from a SwissChess file replaces.
  SWT_OVERWRITE: "i",
  SWT_OVERWRITE_COMPLETED: "i",
  SWT_OVERWRITE_OTHER_TOURNAMENT: "i",
  SWT_OVERWRITE_FILE_BEHIND: "i",
  SWT_OVERWRITE_REMOVES_LINKED: "i",
  // Team leagues, final review M4: a league division's own data the update deletes.
  SWT_OVERWRITE_LEAGUE_DATA: "i",
};

/** Class-i blocks whose acceptance is the FIDE-mode break-glass (ack FIDE_MODE_LOCKED). */
const FIDE_BREAK_GLASS = ["LATE_ENTRY_FIDE_BYE", "CONVERT_FIDE_MODE", "STAGE_FIDE_MODE"];

/**
 * Phase 2: for a hand-made round (`?manual=1`) these class-ii blocks become
 * acknowledgeable, each with its own consequence text. Nothing else changes
 * class — in particular STAGE_TRANSITION_PENDING never does.
 */
const MANUAL_CLASS_I = [
  "PREVIOUS_ROUND_INCOMPLETE",
  "SCHEDULE_ALREADY_GENERATED",
  // Final review, finding 11: a cut-seeded stage takes a round made by hand.
  "STAGE_SYSTEM_NOT_WIRED",
];

describe("block definitions", () => {
  test("every code has exactly one definition keyed by itself", () => {
    expect(Object.keys(BLOCKS).sort()).toEqual([...BLOCK_CODES].sort());
    for (const code of BLOCK_CODES) expect(BLOCKS[code].code).toBe(code);
  });

  test.each(BLOCK_CODES)("%s has the planned class", (code) => {
    expect(BLOCKS[code].overridable).toBe(EXPECTED_CLASS[code] === "i");
  });

  test.each(BLOCK_CODES)("%s: ack and consequence exist exactly when overridable", (code) => {
    const def = BLOCKS[code];
    if (def.overridable) {
      expect(def.ack).toBe(FIDE_BREAK_GLASS.includes(code) ? "FIDE_MODE_LOCKED" : code);
      expect(def.consequenceKey).toBe(`consequence.${code}`);
    } else {
      expect(def.ack).toBeNull();
      expect(def.consequenceKey).toBeNull();
    }
    expect(def.reasonKey).toBe(`reason.${code}`);
  });

  test.each(BLOCK_CODES)("%s: a class-ii block always names a workaround", (code) => {
    const def = BLOCKS[code];
    if (!def.overridable) expect(def.workarounds.length).toBeGreaterThan(0);
    for (const id of def.workarounds) expect(WORKAROUND_IDS).toContain(id);
  });

  test("the stuck-round workarounds: enter results, force-complete, or a round made by hand", () => {
    expect(BLOCKS.PREVIOUS_ROUND_INCOMPLETE.workarounds).toEqual([
      "enterResults",
      "forceCompleteRound",
      "pairManually",
    ]);
  });

  test.each(BLOCK_CODES)("%s: class for a hand-made round", (code) => {
    const manual = effectiveDefinition({ code, manual: true });
    const plain = effectiveDefinition({ code });
    expect(plain.overridable).toBe(BLOCKS[code].overridable);
    if (MANUAL_CLASS_I.includes(code)) {
      expect(BLOCKS[code].overridable).toBe(false);
      expect(manual).toEqual({
        overridable: true,
        ack: code,
        consequenceKey: `consequenceManual.${code}`,
      });
    } else {
      expect(manual).toEqual(plain);
    }
  });

  test("every generation failure a hand-made round can get past offers pairing by hand", () => {
    for (const code of [
      "PREVIOUS_ROUND_INCOMPLETE",
      "SCHEDULE_ALREADY_GENERATED",
      "GROUPS_INCOMPLETE",
      "RR_HOST_REQUIRED",
      "KO_MATCH_TIED",
      "ENGINE_FAILED",
      "KO_MANUAL_LAYOUT",
    ] as const) {
      expect(BLOCKS[code].workarounds).toContain("pairManually");
    }
    // Never past a stage boundary or with nobody to pair.
    expect(BLOCKS.STAGE_TRANSITION_PENDING.workarounds).not.toContain("pairManually");
    expect(BLOCKS.NOT_ENOUGH_PARTICIPANTS.workarounds).not.toContain("pairManually");
  });

  test("engine failure offers pairing by hand and the other engine", () => {
    expect(BLOCKS.ENGINE_FAILED.workarounds).toEqual(
      expect.arrayContaining(["pairManually", "tryOtherEngine"]),
    );
  });

  test("link workarounds carry a tournament-scoped href, actions none", () => {
    for (const id of WORKAROUND_IDS) {
      const w = WORKAROUNDS[id];
      expect(w.id).toBe(id);
      if (w.kind === "link") expect(w.href).toMatch(/^\/tournaments\/\{id\}(\/|\?|$)/);
      else expect(w.href).toBeUndefined();
    }
  });

  test("every message key exists in en and de", () => {
    const missing: string[] = [];
    for (const [locale, bundle] of Object.entries({ en, de })) {
      for (const key of BLOCK_MESSAGE_KEYS) {
        if (typeof message(bundle as Record<string, unknown>, key) !== "string") {
          missing.push(`${locale}: blocks.${key}`);
        }
      }
    }
    expect(missing).toEqual([]);
  });

  test("deleting a player or team with games is never overridable and offers withdrawal", () => {
    expect(BLOCKS.DELETE_PLAYER_WITH_GAMES.workarounds).toEqual(["withdrawPlayer"]);
    expect(BLOCKS.DELETE_TEAM_WITH_GAMES.workarounds).toEqual(["withdrawTeam"]);
    expect(BLOCKS.DELETE_ALL_PLAYERS_WITH_GAMES.workarounds).toContain("withdrawAllPlayers");
  });

  test("a late entrant of a fixed schedule: by hand, convert to Swiss, a knockout bye slot", () => {
    expect(BLOCKS.LATE_ENTRY_NOT_PAIRED.workarounds).toEqual(["createRoundByHand", "convertToSwiss", "placeInByeSlot"]);
  });

  test("reinstating a player who is active in another tournament of the event: accept, or move them back from there", () => {
    expect(BLOCKS.PLAYER_ACTIVE_ELSEWHERE).toMatchObject({ overridable: true, workarounds: ["moveBackInstead"] });
    // A link to the other tournament (the instance names it as `tournamentId`).
    expect(WORKAROUNDS.moveBackInstead).toEqual({ id: "moveBackInstead", kind: "link", href: "/tournaments/{id}/players" });
  });

  test("isBlockCode", () => {
    expect(isBlockCode("ROUNDS_LIMIT_REACHED")).toBe(true);
    expect(isBlockCode("NOPE")).toBe(false);
    expect(isBlockCode(42)).toBe(false);
  });
});

describe("PAIRING_HAS_RESULT (final review, finding 5)", () => {
  test("is a class-ii block whose way out is clearing the result", () => {
    expect(BLOCK_CODES).toContain("PAIRING_HAS_RESULT");
    expect(BLOCKS.PAIRING_HAS_RESULT.overridable).toBe(false);
    expect(BLOCKS.PAIRING_HAS_RESULT.workarounds).toEqual(["enterResults"]);
  });
});
