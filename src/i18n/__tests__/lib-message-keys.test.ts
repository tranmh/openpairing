import { CLUB_JOIN_ERRORS } from "@/lib/clubs/join-requests";
import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import en from "../../../messages/en.json";
import de from "../../../messages/de.json";
import { RESULT_VALIDATION_CODES } from "@/lib/results/validate";
import { ROUND_DELETION_ERROR_CODES } from "@/lib/rounds/delete-round";
import {
  PARTICIPANTS_CHANGED_DURING_GENERATION_KEY,
  ROUNDS_CHANGED_DURING_GENERATION_KEY,
  TYPE_CHANGED_DURING_GENERATION_KEY,
} from "@/lib/stages/stage-status";
import { STAGE_CLOSE_MESSAGE_KEYS } from "@/lib/stages/close-plan";
import { PRESET_STAGE_NAME_KEYS } from "@/lib/stages/presets";
import { GENERATED_STAGE_NAME_KEYS } from "@/lib/stages/stage-names";
import {
  STAGE_ERROR_MESSAGE_KEYS,
  TRANSITION_GUARD_MESSAGE_KEYS,
} from "@/lib/stages/stage-error-keys";
import { BLOCK_MESSAGE_KEYS } from "@/lib/blocks/definitions";
import { GENERATOR_REFUSAL_KEYS } from "@/lib/blocks/generation";
import { KO_EDIT_ERROR_CODES, PAIRING_EDIT_STRUCTURAL_CODES } from "@/lib/pairing/manual-edit";
import { TEAM_EDIT_ERROR_CODES } from "@/lib/team/manual-pairings";
import { CONVERSION_MESSAGE_KEYS } from "@/lib/tournament-conversion";
import { LATE_ENTRY_MESSAGE_KEYS } from "@/lib/late-entry/missed-rounds";
import { ENTRANTS_CHANGED_KEY } from "@/lib/pairing/round-generation/entrants-check";
import { ROUND_ALREADY_CREATED_KEY } from "@/lib/pairing/round-generation/round-already-created";
import { PUSH_FOLLOW_ERROR_KEYS } from "@/lib/push/follows";
import { PUSH_MESSAGE_KEYS } from "@/lib/push/compose";
import { PUSH_CONFIRM_KEYS } from "@/lib/push/confirm";
import { FIDE_MODE_TRANSITION_KEYS } from "@/lib/tournament-settings/fide-mode-rules";
import { SETTINGS_LOCK_MESSAGE_KEYS } from "@/lib/tournament-settings/settings-locks";
import { AUTO_ASSIGN_GROUPS_REFUSAL } from "@/lib/tournament-settings/scheveningen-groups";
import { SET_STATUS_MESSAGE_KEYS } from "@/lib/tournament-settings/set-status";
import { MOVE_REFUSAL_KEYS } from "@/lib/player-move";
import { DIVISION_SETTINGS_MESSAGE_KEYS } from "@/lib/league/division-settings";
import { ROLLOVER_REFUSAL_CODES } from "@/lib/league/rollover";
import { BID_REFUSALS } from "@/lib/knockout/armageddon-bids";
import { CLUB_RATING_ERRORS } from "@/lib/club-rating/error-keys";

/**
 * Lib functions that return a bare i18n key (`{ code }`, `messageKey`) for a
 * route to translate. The route's `t(key)` call is dynamic, so the literal-key
 * scan of namespaced-key-existence.test.ts cannot see these keys; each lib
 * module exports the list its key type is derived from, and this test checks
 * every listed key against the namespace the route translates it in.
 */
const LIB_KEYS: { source: string; ns: string; keys: readonly string[] }[] = [
  { source: "results/validate.ts", ns: "tournamentApi", keys: RESULT_VALIDATION_CODES },
  { source: "rounds/delete-round.ts", ns: "tournamentApi", keys: ROUND_DELETION_ERROR_CODES },
  // ApiError thrown by markStageActive; route() translates it in tournamentApi.
  // The participants key also answers the rounds POST's FK refusal.
  {
    source: "stages/stage-status.ts",
    ns: "tournamentApi",
    keys: [
      TYPE_CHANGED_DURING_GENERATION_KEY,
      PARTICIPANTS_CHANGED_DURING_GENERATION_KEY,
      ROUNDS_CHANGED_DURING_GENERATION_KEY,
    ],
  },
  { source: "stages/close-plan.ts", ns: "stagesApi", keys: STAGE_CLOSE_MESSAGE_KEYS },
  { source: "stages/stage-error-keys.ts (StageError)", ns: "stagesApi", keys: STAGE_ERROR_MESSAGE_KEYS },
  { source: "stages/stage-error-keys.ts (guards)", ns: "stagesApi", keys: TRANSITION_GUARD_MESSAGE_KEYS },
  // Preset stage names: translated by the from-preset route and the stage builder.
  { source: "stages/presets.ts (stage names)", ns: "stages", keys: PRESET_STAGE_NAME_KEYS },
  // Generated stage names and group labels: groups.ts, playoff.ts, mapping.ts.
  { source: "stages/stage-names.ts (generated names)", ns: "stages", keys: GENERATED_STAGE_NAME_KEYS },
  // Explained blocks: reasons, consequences and workaround labels (blockBody).
  { source: "blocks/definitions.ts", ns: "blocks", keys: BLOCK_MESSAGE_KEYS },
  // Generator refusals keep their tournamentApi message as the block's `error`.
  { source: "blocks/generation.ts (generator refusals)", ns: "tournamentApi", keys: GENERATOR_REFUSAL_KEYS },
  // Knockout pairing edits (pairings PATCH): bracket-slot refusals.
  { source: "pairing/manual-edit.ts (knockout edits)", ns: "tournamentApi", keys: KO_EDIT_ERROR_CODES },
  // Pairing editor (pairings PATCH): structural refusals.
  { source: "pairing/manual-edit.ts (structural checks)", ns: "tournamentApi", keys: PAIRING_EDIT_STRUCTURAL_CODES },
  // Team pairing editor (team-pairings PATCH).
  { source: "team/manual-pairings.ts (team editor)", ns: "tournamentApi", keys: TEAM_EDIT_ERROR_CODES },
  // Type conversion (convertType): block errors and refusals.
  { source: "tournament-conversion.ts", ns: "tournamentApi", keys: CONVERSION_MESSAGE_KEYS },
  // Late entry: missed-round validation and the writer's conflicts under the round lock.
  { source: "late-entry/missed-rounds.ts", ns: "tournamentApi", keys: LATE_ENTRY_MESSAGE_KEYS },
  // ApiError of a Swiss generation that met a withdrawal / move (route() translates it).
  { source: "pairing/round-generation/entrants-check.ts", ns: "tournamentApi", keys: [ENTRANTS_CHANGED_KEY] },
  { source: "pairing/round-generation/round-already-created.ts", ns: "tournamentApi", keys: [ROUND_ALREADY_CREATED_KEY] },
  // Web push: follow-set refusals (the follows route) and the notification texts send.ts renders.
  { source: "push/follows.ts", ns: "push", keys: PUSH_FOLLOW_ERROR_KEYS },
  { source: "push/compose.ts", ns: "push", keys: PUSH_MESSAGE_KEYS },
  // The confirmation push after a save (confirmationBody).
  { source: "push/confirm.ts", ns: "push", keys: PUSH_CONFIRM_KEYS },
  // FIDE-mode transitions of the settings PUT and the create POST (400).
  { source: "tournament-settings/fide-mode-rules.ts", ns: "tournamentApi", keys: FIDE_MODE_TRANSITION_KEYS },
  // Settings PUT: the type-change 400 and the `error` keys of its lock blocks.
  { source: "tournament-settings/settings-locks.ts", ns: "tournamentApi", keys: SETTINGS_LOCK_MESSAGE_KEYS },
  { source: "tournament-settings/scheveningen-groups.ts", ns: "tournamentApi", keys: [AUTO_ASSIGN_GROUPS_REFUSAL.key] },
  // setStatus: COMPLETED without a played round (400).
  { source: "tournament-settings/set-status.ts", ns: "tournamentApi", keys: SET_STATUS_MESSAGE_KEYS },
  // Player move: the refusals of assertMovable (MOVE_REFUSALS), translated in apiError.
  { source: "player-move.ts (move refusals)", ns: "apiError", keys: MOVE_REFUSAL_KEYS },
  // Team leagues: the settings PUT's division-above rule (400).
  { source: "league/division-settings.ts", ns: "tournamentApi", keys: DIVISION_SETTINGS_MESSAGE_KEYS },
  // Season rollover: the plan's refusals, translated by the rollover dialog.
  { source: "league/rollover.ts (refusals)", ns: "leagueRollover", keys: ROLLOVER_REFUSAL_CODES.map((c) => `refusal.${c}`) },
  // Bids for Black in an Armageddon, and the games per knockout round.
  { source: "knockout/armageddon-bids.ts", ns: "tournamentApi", keys: BID_REFUSALS },
  { source: "knockout/round-games-change.ts", ns: "tournamentApi", keys: ["koGamesPlayed"] },
  // The club rating routes' refusals (`refuseClubRating`).
  { source: "club-rating/error-keys.ts", ns: "clubRating", keys: CLUB_RATING_ERRORS.map((c) => `errors.${c}`) },
  { source: "clubs/join-requests.ts", ns: "clubJoin", keys: CLUB_JOIN_ERRORS.map((c) => `errors.${c}`) },
];

const BUNDLES = { en, de } as Record<string, Record<string, unknown>>;

/** `key` may be dotted (`wizard.starterQualifierName`), like a next-intl key. */
function message(bundle: Record<string, unknown>, ns: string, key: string): unknown {
  let node: unknown = bundle[ns];
  for (const segment of key.split(".")) {
    node = node && typeof node === "object" ? (node as Record<string, unknown>)[segment] : undefined;
  }
  return node;
}

describe("i18n keys returned by lib functions exist", () => {
  for (const { source, ns, keys } of LIB_KEYS) {
    it(`${source}: every key is a message in ${ns} (en, de)`, () => {
      expect(keys.length).toBeGreaterThan(0);
      const missing: string[] = [];
      for (const [locale, bundle] of Object.entries(BUNDLES)) {
        for (const key of keys) {
          if (typeof message(bundle, ns, key) !== "string") missing.push(`${locale}: ${ns}.${key}`);
        }
      }
      expect(missing).toEqual([]);
    });
  }
});

/**
 * Stage names written into `Stage.name` (and the wizard's starter cards that
 * show the same kind of name) are proper names, capitalised like their
 * siblings in every bundle. Caseless scripts (ar, ja, zh, …) pass trivially:
 * their first character upper-cases to itself.
 */
describe("generated stage names are capitalised in every bundle", () => {
  const MESSAGES_DIR = join(__dirname, "../../../messages");
  const STAGE_NAME_KEYS = [
    ...new Set<string>([
      ...PRESET_STAGE_NAME_KEYS,
      ...GENERATED_STAGE_NAME_KEYS,
      "wizard.starterQualifierName",
      "wizard.starterFinalName",
    ]),
  ];
  const files = readdirSync(MESSAGES_DIR).filter((f) => f.endsWith(".json"));

  it("covers all 31 bundles", () => {
    expect(files).toHaveLength(31);
  });

  for (const file of files) {
    const locale = file.replace(/\.json$/, "");
    it(`${locale}: every stage name starts with an upper-case letter`, () => {
      const bundle = JSON.parse(readFileSync(join(MESSAGES_DIR, file), "utf-8"));
      const lowercase: string[] = [];
      for (const key of STAGE_NAME_KEYS) {
        const text = message(bundle, "stages", key);
        expect(typeof text, `${locale}: stages.${key}`).toBe("string");
        const first = (text as string).charAt(0);
        // "Lower-case" = has a distinct upper-case form and is its own
        // lower-case form (an accented Greek capital like "Ό" upper-cases to
        // "Ο", so comparing with the upper-case form alone misfires).
        const isLower =
          first === first.toLocaleLowerCase(locale) && first !== first.toLocaleUpperCase(locale);
        if (isLower) lowercase.push(`stages.${key}: ${text}`);
      }
      expect(lowercase).toEqual([]);
    });
  }
});
