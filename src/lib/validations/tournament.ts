import { roundPhasesSchema } from "./round-phases";
import { ROUND_PHASE_ISSUES, roundPhaseIssues } from "@/lib/round-phases/phases";
import { isAccommodationsText } from "@/lib/accommodation/schema";
import { isTiersText } from "@/lib/fees/tiers";
import { REGISTRATION_FIELDS } from "@/lib/registration/requirements";
import { z } from "zod";
import { divisionLineupRulesSchema } from "./lineup-rules";
import { isValidSquadRulesText } from "./league-squad-rules";
import { contactEmail } from "./email";
import { isEmptyOrParseableDateString, isEndBeforeStart } from "./date-string";
import { isKnockoutSystem, isLeagueDivisionType, isRoundRobinSystem, isSystem, isTeamSystem, TOURNAMENT_TYPES } from "@/lib/tournament-types";
import { isValidTeamByeMatchPoints, matchPointValues, teamByeMatchPointChoices } from "@/lib/team/bye-points";
import { rrModesFor, supportsDoubleElimination } from "@/lib/team/system-options";
import { ROUND_ROBIN_LAST_ROUNDS, ROUND_ROBIN_RETURN_LEGS } from "@/lib/pairing/round-robin";
import { publicSlugField, RESERVED_SLUGS } from "./slug";
import { DOUBLE_PRIZES, PRIZE_ROUNDINGS } from "@/lib/prizes/calculator";
import { ONLINE_SETTINGS_DEFAULTS, onlineSettingsSchema } from "./online";
import { ENCOUNTER_DEFAULTS, ENCOUNTER_MODES, ENCOUNTER_SCORINGS, MAX_ENCOUNTER_GAMES } from "@/lib/encounter/config";
import { ENCOUNTER_ISSUES, encounterIssues } from "@/lib/encounter/settings";
import { ARMAGEDDON_SECONDS } from "@/lib/knockout/armageddon-bid";
import { MAX_KO_GAMES, ROUND_GAMES_KEY } from "@/lib/knockout/round-games";
import { MIN_PER_BRACKET } from "@/lib/knockout/split-start";
import { MATCH_FIRST_WHITE, sectionsTotal } from "@/lib/match-format/sections";
import { koRoundSectionsSchema, matchSectionsSchema } from "./match-sections";

// Date inputs arrive as strings (date / datetime-local inputs or API JSON) and
// are converted with `new Date(...)` in toTournamentDbData. An unparseable
// value becomes an Invalid Date, which Prisma rejects with a
// PrismaClientValidationError → 500. Reject it here (400) instead.
const INVALID_DATE_MESSAGE = "Invalid date";


/** The points a bye can be worth: 0, ½ or 1 (scaled by the scoring system). */
export const BYE_POINT_VALUES = [0, 0.5, 1] as const;
const byePointsSchema = z
  .number()
  .refine((v) => (BYE_POINT_VALUES as readonly number[]).includes(v), {
    message: "A bye is worth 0, 0.5 or 1 point",
  });

/**
 * `Tournament.sortingDisplay` ("Sortierung/Anzeige"): the rating criterion for
 * seeding, the pre-R1 sort check and display. Mirrors the Prisma enum.
 */
export const SORTING_DISPLAY_VALUES = [
  "NATIONAL_RATING",
  "INTERNATIONAL_RATING",
  "INT_THEN_NAT_RATING",
  "NAT_THEN_INT_RATING",
  "RATING_MAX",
  "NATIONAL_RATING_ONLY",
  "INTERNATIONAL_RATING_ONLY",
] as const;
export const sortingDisplaySchema = z.enum(SORTING_DISPLAY_VALUES);

/**
 * The bounds of a division's numbers (team leagues): one definition for the
 * settings form, the Ligenplan editor (`divisionEditorSchema`) and the PUT.
 */
export const DIVISION_NUMBER_FIELDS = {
  leagueLevel: z.number().int().min(1).max(20).nullable(),
  promotionSlots: z.number().int().min(0).max(50).nullable(),
  relegationSlots: z.number().int().min(0).max(50).nullable(),
} as const;

/**
 * Phase 2b (league regulations): a division's match points per outcome
 * (null = the scoring system's value; halves allowed, negative for a forfeit
 * loss as some regulations deduct) and its size next season.
 */
/** Round key → games per match (src/lib/knockout/round-games.ts). */
export const koRoundGamesSchema = z.record(z.string().regex(ROUND_GAMES_KEY), z.number().int().min(1).max(MAX_KO_GAMES));

/** Players starting in one bracket of a double elimination; null = half of the field. */
const startCountSchema = z.number().int().min(MIN_PER_BRACKET).max(500).nullable().optional();

/** The points of a won / drawn / lost game or encounter, in half points. */
/** Cycles of a round robin (`replays`) and the rounds they may make: technical bounds, no rule of the format. */
export const MAX_CYCLES = 1000;
const MAX_ROUND_ROBIN_ROUNDS = 1_000_000;

const encounterPoints = z.number().min(0).max(99).multipleOf(0.5).optional();
const leagueMatchPoints = z.number().min(-10).max(10).multipleOf(0.5).nullable().optional();

/** The regulation fields of a division (Phase 2b), each `null` / `false` when off. */
export const DIVISION_REGULATION_FIELDS = [
  "leagueMatchPointsWin",
  "leagueMatchPointsDraw",
  "leagueMatchPointsLoss",
  "leagueMatchPointsForfeitLoss",
  "leagueOutcomeHalfBoards",
  "leagueWithdrawnLast",
  "leagueForfeitDeduction",
  "leagueDeductionTitle",
  "promotionPlayoff",
  "relegationPlayoff",
  "targetSize",
  "playoffDivisionId",
  "relegationMax",
] as const;

/** The form's fields; {@link tournamentFormSchema} adds the cross-field rules. */
export const tournamentFormObject = z.object({
  name: z.string().trim().min(1, "Tournament name is required"),
  type: z.enum(TOURNAMENT_TYPES),
  // DRAFT hides the tournament from every public surface; PUBLISHED (default)
  // preserves the historical "public the moment it is created" behaviour.
  visibility: z.enum(["DRAFT", "PUBLISHED"]).default("PUBLISHED"),
  remarks: z.string().optional(),
  descriptionDe: z.string().max(2_000_000).optional().nullable(),
  descriptionEn: z.string().max(2_000_000).optional().nullable(),
  organizer: z.string().optional(),
  website: z.string().optional(),
  email: contactEmail().optional().or(z.literal("")),
  timeControl: z.string().optional(),
  timeControlType: z.enum(["STANDARD", "RAPID", "BLITZ"]),
  director: z.string().optional(),
  chiefArbiter: z.string().optional(),
  chiefArbiterFideId: z.string().optional(),
  deputyChiefArbiter: z.string().optional(),
  arbiters: z.string().optional(),
  // FIDE-assigned event/registration code received when a tournament is
  // pre-registered with FIDE. Surfaced in the TRF16 export header, so it is
  // length-bounded to keep the comment line sane.
  fideEventCode: z.string().max(100).optional(),
  // FIDE/national federation code: exactly three letters (e.g. GER, FRA),
  // stored upper-cased. Surfaced verbatim in the TRF16 `032` line, which the
  // FIDE Rating Server rejects for anything that is not a 3-letter code.
  // Empty is allowed; the TRF import path sanitizes malformed values upstream
  // so importing a non-conformant file is never blocked by this rule.
  federation: z
    .string()
    .trim()
    .regex(/^[A-Za-z]{3}$/, "Country must be a 3-letter code (e.g. GER)")
    .transform((v) => v.toUpperCase())
    .optional()
    .or(z.literal("")),
  location: z.string().optional(),
  // More than 99 only for a round robin, whose number follows from its cycles (superRefine).
  rounds: z.number().int().min(1).max(MAX_ROUND_ROBIN_ROUNDS),
  boardCount: z.number().int().min(1).max(99).optional(),
  dateFrom: z
    .string()
    .optional()
    .refine(isEmptyOrParseableDateString, { message: INVALID_DATE_MESSAGE }),
  dateTo: z
    .string()
    .optional()
    .refine(isEmptyOrParseableDateString, { message: INVALID_DATE_MESSAGE }),
  // Age classes ("U18,U12", src/lib/category/age-class.ts) and their cutoff
  // date (Stichtag; empty = 1 January of the start year). The player table's
  // optional age-class column reads both; the DWZ export writes ageGroups.
  ageGroups: z.string().optional(),
  cutoffDate: z
    .string()
    .optional()
    .refine(isEmptyOrParseableDateString, { message: INVALID_DATE_MESSAGE }),
  sortingDisplay: sortingDisplaySchema,
  colorForHome: z.enum(["WHITE", "BLACK"]),
  pairingsAccordingTo: z.enum([
    "GAME_POINTS_1_HALF_0",
    "MATCH_POINTS_2_1_0",
    "GAME_POINTS_3_1_0",
  ]),
  ratedFide: z.boolean(),
  ratedNational: z.boolean(),
  fideRatingType: z
    .enum(["FIDE_STANDARD", "FIDE_RAPID", "FIDE_BLITZ"])
    .default("FIDE_STANDARD"),
  // A bye is worth a loss, a draw or a win (FIDE C.04.1 art. 3: a
  // pairing-allocated bye scores "as many points as are rewarded for a win,
  // unless the rules of the tournament state otherwise"; a requested bye is
  // usually a half point). The stored bye is a result bucket (BYE /
  // HALF_POINT_BYE / ZERO_POINT_BYE, `getByeResult`), so a value between
  // them (0.3) cannot be scored the same in individual and team tables.
  pointsForBye: byePointsSchema,
  pointsForRequestedBye: byePointsSchema,
  // Team types: the match points of a team bye (altbach-day FINDING-16). The
  // team standings and the Swiss team engine both count it
  // (src/lib/team/bye-points.ts); the values a scoring system allows are
  // checked in the superRefine below. Absent = keep the stored value (column
  // default 0).
  matchPointsForBye: z.number().int().min(0).max(99).optional(),
  rrSortOrder: z.enum(["rank", "rating", "random"]).optional(),
  // No limit of the format; the bound keeps one request from filling the database.
  replays: z.number().int().min(1).max(MAX_CYCLES).optional(),
  rrMode: z.enum(["standard", "scheveningen", "simultaneous", "manual"]).optional(),
  rrHostPlayerId: z.string().optional(),
  // The public slug rule shared with the event (./slug.ts, D5.5). A stored
  // slug sent back unchanged keeps saving (`parseTournamentSettingsUpdate`,
  // the form's `keepStoredValueErrors`).
  publicSlug: publicSlugField(RESERVED_SLUGS.tournament),
  pairingEngine: z.enum(["BBP_PAIRINGS", "JAVAFO"]).optional(),
  pairingAlgorithm: z.enum(["DUTCH", "BURSTEIN"]).optional(),
  accelerationType: z.enum(["NONE", "BAKU", "STANDARD"]).optional(),
  initialColor: z.enum(["AUTO", "WHITE", "BLACK"]).optional(),
  clubProtection: z.boolean().optional(),
  // Vereinsschutz thresholds (additive). NULL = "no limit"; preserves
  // historical all-rounds behavior. Either non-null requires
  // clubProtection=true — enforced in the superRefine below.
  clubProtectionUntilRound: z.number().int().min(1).max(99).optional().nullable(),
  clubProtectionMinScore: z.number().min(0).optional().nullable(),
  // FIDE Mode (docs/plans/fide-endorsement.md, Workstream A). The schema only
  // pins the type-level rule (ACTIVE requires SWISS — see superRefine); the
  // stateful enable rules (no rounds generated yet, Dutch pairing algorithm)
  // and every transition rule (ACTIVE never returns to NONE, REVOKED is
  // permanent, REVOKED is only ever set server-side by a break-glass) live in
  // the tournament routes. They must NOT be modeled here: the same schema
  // validates the settings form client-side, and a cross-field rejection of
  // e.g. ACTIVE + BURSTEIN would block the break-glass resend that is the
  // sanctioned way to make exactly that change.
  fideMode: z.enum(["NONE", "ACTIVE", "REVOKED"]).optional(),
  chess960: z.boolean().optional(),
  chess960Mode: z.enum(["TOURNAMENT", "ROUND", "GAME"]).optional(),
  // Preset Scharnagl number; only meaningful when chess960=true and
  // chess960Mode=TOURNAMENT — enforced in the superRefine below.
  chess960Sp: z.number().int().min(0).max(959).optional().nullable(),
  prizeCurrency: z.string().min(1).max(10).optional(),
  prizeSplitMethod: z.enum(["HORT", "NO_SPLIT", "EQUAL_SPLIT"]).optional(),
  // D6.3: NONE = one prize per player, the higher one; ALLOWED = independent.
  prizeDoublePrizes: z.enum(DOUBLE_PRIZES).optional(),
  // D6.2: CENT = shares in cents; WHOLE = shares in whole currency units.
  prizeRounding: z.enum(PRIZE_ROUNDINGS).optional(),
  registrationOpen: z.boolean().optional(),
  isInviteOnly: z.boolean().optional(),
  // What a self-registration must state, and how many players fit
  // (docs/plans/self-registration-v2.md). The arbiter's own entry is free.
  registrationRequiredFields: z.array(z.enum(REGISTRATION_FIELDS)).max(REGISTRATION_FIELDS.length).optional(),
  registrationMaxPlayers: z.number().int().min(1).max(10000).nullable().optional(),
  // Entry fees, the organiser's address of the receipts, the venue's postal
  // code and the hotels (docs/plans/waitlist-fees-nearby-hotels.md).
  entryFeeAmount: z.number().min(0).max(100_000).multipleOf(0.01).nullable().optional(),
  entryFeeTiers: z.string().max(8000).refine(isTiersText, { message: "Invalid entry fees" }).nullable().optional(),
  organizerAddress: z.string().max(500).nullable().optional(),
  postalCode: z.string().regex(/^\d{5}$/, { message: "Postal code: five digits" }).nullable().optional(),
  accommodations: z.string().max(20_000).refine(isAccommodationsText, { message: "Invalid hotels" }).nullable().optional(),
  // Team tournaments only: captains may submit whole teams via the public
  // register page. Server routes additionally require registrationOpen and a
  // team tournament type — see docs/plans/team-captain-registration.md.
  allowTeamRegistration: z.boolean().optional(),
  // School tournament (Schülerturnier / SSGT). Gates the Klassenstufe field
  // + the "Verein / Schule" relabel on the player surfaces.
  isSchoolTournament: z.boolean().optional(),
  registrationDeadline: z
    .string()
    .optional()
    .or(z.literal(""))
    .refine(isEmptyOrParseableDateString, { message: INVALID_DATE_MESSAGE }),
  checkInEnabled: z.boolean().optional(),
  resultEntryMode: z.enum(["ARBITER_APPROVE", "BOTH_CONFIRM", "DIRECT_SUBMIT"]).optional(),
  // Online play (docs/plans/online-play.md): every game is played in the
  // browser with one time control. The bounds live in `onlineSettingsSchema`;
  // the lock while a game runs is a settings lock (settings-locks.ts).
  onlinePlay: onlineSettingsSchema.shape.onlinePlay.optional(),
  onlineBaseMinutes: onlineSettingsSchema.shape.onlineBaseMinutes.optional(),
  onlineIncrementSeconds: onlineSettingsSchema.shape.onlineIncrementSeconds.optional(),
  onlineChatEnabled: onlineSettingsSchema.shape.onlineChatEnabled.optional(),
  // Encounters: several games per pairing of an individual
  // Swiss, round robin or WAM
  // (docs/plans/swiss-encounters.md). 1 = one game, everything below unused;
  // the cross-field rules are in `encounterIssues`, the lock once a round
  // exists is a settings lock (settings-locks.ts).
  encounterGames: z.number().int().min(1).max(MAX_ENCOUNTER_GAMES).optional(),
  encounterMode: z.enum(ENCOUNTER_MODES).optional(),
  encounterDrawsAllowed: z.boolean().optional(),
  encounterPointsWin: encounterPoints,
  encounterPointsDraw: encounterPoints,
  encounterPointsLoss: encounterPoints,
  encounterScoring: z.enum(ENCOUNTER_SCORINGS).optional(),
  autoBackup: z.boolean().optional(),
  koBracketFormat: z.enum(["SINGLE_ELIMINATION", "DOUBLE_ELIMINATION"]).optional(),
  // Grand-final variant for DOUBLE_ELIMINATION. Only meaningful when
  // koBracketFormat === DOUBLE_ELIMINATION; ignored otherwise.
  //   SINGLE_FINAL  — GF1 winner is champion (no rematch).
  //   BRACKET_RESET — if the loser-bracket player wins GF1, schedule a
  //                   single reset round (GF2); reset winner is champion.
  koGrandFinalMode: z.enum(["SINGLE_FINAL", "BRACKET_RESET"]).optional(),
  koGamesPerMatch: z.number().int().min(1).max(6).optional(),
  koSeedingMethod: z.enum(["BY_RATING", "RANDOM", "MANUAL"]).optional(),
  koThirdPlaceMatch: z.boolean().optional(),
  koTiebreakPolicy: z.enum(["MANUAL", "ARMAGEDDON", "BLITZ_ARMAGEDDON", "FIDE_FULL", "DRAW"]).optional(),
  koTiebreakRapidTime: z.string().min(1).max(32).optional(),
  koTiebreakBlitzTime: z.string().min(1).max(32).optional(),
  koTiebreakArmageddonWhiteTime: z.string().min(1).max(32).optional(),
  koTiebreakArmageddonBlackTime: z.string().min(1).max(32).optional(),
  // Games per match of single rounds, every regular game played, bidding for
  // Black in the Armageddon (docs/plans/knockout-live-tree.md).
  koRoundGames: koRoundGamesSchema.nullable().optional(),
  koPlayAllGames: z.boolean().optional(),
  // A 1-against-1 match and the sections of a match (docs/plans/match-formats.md).
  isMatch: z.boolean().optional(),
  matchFirstWhite: z.enum(MATCH_FIRST_WHITE).optional(),
  matchSections: matchSectionsSchema.nullable().optional(),
  koRoundSections: koRoundSectionsSchema.nullable().optional(),
  encounterSections: matchSectionsSchema.nullable().optional(),
  // Sections of rounds with their own format and weight.
  roundPhases: roundPhasesSchema.nullable().optional(),
  // Double elimination: false = part of the field starts in the lower bracket,
  // as many as set below (both null: half and half).
  koAllStartUpper: z.boolean().optional(),
  // WAM: a round robin or a small bracket in every group.
  wamGameForm: z.enum(["ROUND_ROBIN", "KNOCKOUT"]).optional(),
  koUpperStartCount: startCountSchema,
  koLowerStartCount: startCountSchema,
  koArmageddonBidding: z.boolean().optional(),
  koArmageddonMaxSeconds: z.number().int().min(ARMAGEDDON_SECONDS.min).max(ARMAGEDDON_SECONDS.max).optional(),
  unratedHandling: z
    .enum(["ESTIMATE_REQUIRED", "SORT_TO_END", "BLANKET_DEFAULT"])
    .optional(),
  // Default rating substituted for unrated players when unratedHandling is
  // BLANKET_DEFAULT. Outside that policy the value is ignored. Realistic
  // bounds: 100 (well below any real floor) — 3500 (well above any real
  // strength).
  unratedDefaultRating: z.number().int().min(100).max(3500).nullable().optional(),
  // Optional Event (Veranstaltung) the tournament belongs to. Null/empty =
  // standalone tournament (the default and behavior identical to pre-event).
  eventId: z.string().optional().nullable().or(z.literal("")),
  // Team leagues (docs/plans/team-leagues.md, Phase 2): a team tournament of a
  // league season is a division — its level (1 = top), how many teams go up
  // and down, the division above it (same season; checked by the settings
  // PUT, src/lib/league/division-settings.ts) and the regulation option of a
  // withdrawn team's struck matches (SVW WTO § 8 (2), percent). The team
  // types only (`isLeagueDivisionType`, the superRefine below).
  leagueLevel: DIVISION_NUMBER_FIELDS.leagueLevel.optional(),
  promotionSlots: DIVISION_NUMBER_FIELDS.promotionSlots.optional(),
  relegationSlots: DIVISION_NUMBER_FIELDS.relegationSlots.optional(),
  parentDivisionId: z.string().max(64).nullable().optional().or(z.literal("")),
  leagueStrikeWithdrawnPercent: z.number().int().min(1).max(100).nullable().optional(),
  // Phase 2b (league regulations; docs/plans/team-leagues.md, "Taken from
  // Portal64"): per-division scoring (`TeamScoringSettings`,
  // src/lib/team/bye-points.ts), withdrawn teams last, the SVW § 15 (6)
  // deduction, the play-off places, the play-off division (same season:
  // `playoffDivisionRefusal`) and the target size of the season rollover.
  leagueMatchPointsWin: leagueMatchPoints,
  leagueMatchPointsDraw: leagueMatchPoints,
  leagueMatchPointsLoss: leagueMatchPoints,
  leagueMatchPointsForfeitLoss: leagueMatchPoints,
  leagueOutcomeHalfBoards: z.boolean().optional(),
  leagueWithdrawnLast: z.boolean().optional(),
  leagueForfeitDeduction: z.boolean().optional(),
  leagueDeductionTitle: z.boolean().optional(),
  promotionPlayoff: z.boolean().optional(),
  relegationPlayoff: z.boolean().optional(),
  targetSize: z.number().int().min(2).max(100).nullable().optional(),
  // League WTO port, phase 1: the most teams relegated from the division
  // (SVW WTO § 11 (1a): "maximal …"); null = no maximum. Read by the
  // rollover in a later phase.
  relegationMax: z.number().int().min(0).max(100).nullable().optional(),
  playoffDivisionId: z.string().max(64).nullable().optional().or(z.literal("")),
  // Team leagues, Phase 3: the Berger schedule options of a team round robin
  // (src/lib/pairing/round-robin.ts, `RoundRobinScheduleOptions`; findings P3)
  // and the postponement rules of the division (src/lib/league/postponement.ts).
  scheduleSwapHomeAway: z.boolean().optional(),
  scheduleLastRounds: z.enum(ROUND_ROBIN_LAST_ROUNDS).optional(),
  scheduleReturnLeg: z.enum(ROUND_ROBIN_RETURN_LEGS).optional(),
  postponeOnlyEarlier: z.boolean().optional(),
  postponeNoticeDays: z.number().int().min(0).max(365).nullable().optional(),
  // Phase 5: the captains' result workflow (league mode).
  leagueReportEntrySide: z.enum(["EITHER", "HOME"]).optional(),
  // League WTO port, phase 1: who decides a captain's entry — DIRECT (SVW
  // WTO § 13 (1) e: the home captain's report counts), CONFIRM (the other
  // side confirms), DIRECTOR (the director approves). Until phase 4 every
  // mode behaves as CONFIRM.
  leagueReportMode: z.enum(["DIRECT", "CONFIRM", "DIRECTOR"]).optional(),
  leagueEntryWindowHours: z.number().int().min(1).max(24 * 60).nullable().optional(),
  leagueReleaseLineups: z.boolean().optional(),
  leagueReleaseResults: z.boolean().optional(),
  // Phase 6: the minimum games of the public statistics' percentage lists (null = the default rule).
  leagueStatsMinGames: z.number().int().min(1).max(100).nullable().optional(),
  // Team leagues, Phase 4: lineups from the season's squad lists (the
  // switch; fixed once round 1 exists) and the division's lineup rules as
  // JSON text (`divisionLineupRulesSchema`, src/lib/league/lineup-rules.ts).
  leagueLineups: z.boolean().optional(),
  // League WTO port, phase 1: the squad-list rules as JSON text
  // (`divisionSquadRulesSchema`, src/lib/league/squad-rules.ts); null = the WTO.
  leagueSquadRules: z
    .string()
    .max(4000)
    .refine((v) => isValidSquadRulesText(v), { message: "Invalid squad-list rules" })
    .nullable()
    .optional(),
  leagueLineupRules: z
    .string()
    .max(4000)
    .refine((v) => {
      try {
        return divisionLineupRulesSchema.safeParse(JSON.parse(v)).success;
      } catch {
        return false;
      }
    }, { message: "Invalid lineup rules" })
    .nullable()
    .optional(),
});

/** The division fields of the form (team types only). */
export const DIVISION_FIELDS = [
  "leagueLevel",
  "promotionSlots",
  "relegationSlots",
  "parentDivisionId",
  "leagueStrikeWithdrawnPercent",
  ...DIVISION_REGULATION_FIELDS,
] as const;

/**
 * The division fields a type switch leaves behind: none for a team type, all
 * of them (null) for an individual type — the refine below refuses them there,
 * on fields the form no longer shows (team leagues, review finding 13). The
 * create form's type chips and the wizard's type picker apply it.
 */
export function divisionFieldsClearedFor(
  type: string,
): Partial<Record<(typeof DIVISION_FIELDS)[number] | keyof typeof DIVISION_SCHEDULE_DEFAULTS, null | boolean | string>> {
  if (isLeagueDivisionType(type as (typeof TOURNAMENT_TYPES)[number])) return {};
  return {
    ...Object.fromEntries(DIVISION_FIELDS.map((f) => [f, BOOLEAN_DIVISION_FIELDS.has(f) ? false : null])),
    ...DIVISION_SCHEDULE_DEFAULTS,
  };
}

/** The schedule options and postponement rules of a division (Phase 3) at their defaults (= off). */
export const DIVISION_SCHEDULE_DEFAULTS = {
  scheduleSwapHomeAway: false,
  scheduleLastRounds: "standard",
  scheduleReturnLeg: "fide",
  postponeOnlyEarlier: false,
  postponeNoticeDays: null,
  leagueLineups: false,
  leagueLineupRules: null,
  leagueReportEntrySide: "EITHER",
  leagueReportMode: "DIRECT",
  leagueSquadRules: null,
  leagueEntryWindowHours: null,
  leagueReleaseLineups: false,
  leagueReleaseResults: true,
  leagueStatsMinGames: null,
} as const;

/** The on / off regulation options (false = off). */
const BOOLEAN_DIVISION_FIELDS: ReadonlySet<string> = new Set([
  "leagueOutcomeHalfBoards",
  "leagueWithdrawnLast",
  "leagueForfeitDeduction",
  "leagueDeductionTitle",
  "promotionPlayoff",
  "relegationPlayoff",
]);

type TournamentFormFields = z.infer<typeof tournamentFormObject>;

/**
 * The cross-field rules of the tournament form. Exported for the settings PUT,
 * which runs them on the stored record merged with the body
 * (`parseTournamentSettingsUpdate`, src/lib/validations/tournament-settings.ts).
 */
export function refineTournamentForm(
  data: TournamentFormFields,
  ctx: { addIssue: (issue: { code: "custom"; path: PropertyKey[]; message: string }) => void },
): void {
  // KNOCKOUT / KNOCKOUT_TEAM require explicit bracket format + seeding method.
  // Without them the bracket can't be generated; we'd silently default and
  // produce a tournament that doesn't match the user's intent.
  if (isKnockoutSystem(data.type)) {
    if (!data.koBracketFormat) {
      ctx.addIssue({
        code: "custom",
        path: ["koBracketFormat"],
        message: "Bracket format is required for knockout tournaments",
      });
    }
    if (!data.koSeedingMethod) {
      ctx.addIssue({
        code: "custom",
        path: ["koSeedingMethod"],
        message: "Seeding method is required for knockout tournaments",
      });
    }
  }
  // A 1-against-1 match: one final of two players, made of its sections.
  if (data.isMatch) {
    if (!isSystem(data.type, "KNOCKOUT") || data.koBracketFormat === "DOUBLE_ELIMINATION") {
      ctx.addIssue({ code: "custom", path: ["isMatch"], message: "A 1-against-1 match is a single knockout match of two players" });
    }
    if (!data.matchSections) {
      ctx.addIssue({ code: "custom", path: ["matchSections"], message: "A 1-against-1 match needs at least one section" });
    }
  } else if (data.koTiebreakPolicy === "DRAW") {
    ctx.addIssue({ code: "custom", path: ["koTiebreakPolicy"], message: "Only a 1-against-1 match can end level" });
  }
  if (data.encounterSections && sectionsTotal(data.encounterSections) !== (data.encounterGames ?? 1)) {
    ctx.addIssue({ code: "custom", path: ["encounterSections"], message: "The sections must have as many games as an encounter" });
  }
  // KNOCKOUT_TEAM is single elimination only, RR_TEAM has the standard and
  // the manual round robin only (src/lib/team/system-options.ts, altbach-day
  // FINDING-17 / FINDING-18): refused here instead of at round generation.
  if (data.koBracketFormat === "DOUBLE_ELIMINATION" && !supportsDoubleElimination(data.type)) {
    ctx.addIssue({
      code: "custom",
      path: ["koBracketFormat"],
      message: "Double elimination is only available for individual knockout tournaments",
    });
  }
  if (data.rrMode && !(rrModesFor(data.type) as readonly string[]).includes(data.rrMode)) {
    ctx.addIssue({
      code: "custom",
      path: ["rrMode"],
      message: `A team round robin is paired as a standard schedule or by hand (${rrModesFor(data.type).join(", ")})`,
    });
  }
  // A team bye is worth a lost, drawn or won match (match-point systems) or
  // 0..boards board points (1-½-0): the outcome the Swiss team engine counts
  // must be the one the standings show (src/lib/team/bye-points.ts).
  if (
    data.matchPointsForBye !== undefined &&
    isTeamSystem(data.type) &&
    !isValidTeamByeMatchPoints(data.matchPointsForBye, data, data.boardCount ?? 1)
  ) {
    ctx.addIssue({
      code: "custom",
      path: ["matchPointsForBye"],
      message: `Match points for a team bye must be one of ${teamByeMatchPointChoices(data, data.boardCount ?? 1).join(", ")}`,
    });
  }
  // A division's own match points (Phase 2b) belong to a match-point system
  // (under 1-½-0 a match is worth its board points) and keep the order of
  // the outcomes: a win above a draw, a draw not below a loss, a loss by
  // forfeit not above a loss.
  const mp = {
    win: data.leagueMatchPointsWin,
    draw: data.leagueMatchPointsDraw,
    loss: data.leagueMatchPointsLoss,
    forfeitLoss: data.leagueMatchPointsForfeitLoss,
  };
  const anyMp = Object.values(mp).some((v) => v !== undefined && v !== null);
  if (anyMp && data.pairingsAccordingTo === "GAME_POINTS_1_HALF_0") {
    ctx.addIssue({
      code: "custom",
      path: ["leagueMatchPointsWin"],
      message: "A division's match points need a match-point scoring system",
    });
  } else if (anyMp) {
    const values = matchPointValues(data);
    const forfeit = mp.forfeitLoss ?? values?.loss ?? 0;
    if (values && !(values.win > values.draw && values.draw >= values.loss && forfeit <= values.loss)) {
      ctx.addIssue({
        code: "custom",
        path: ["leagueMatchPointsWin"],
        message: "Match points must rank a win above a draw, a draw not below a loss, a loss by forfeit not above a loss",
      });
    }
  }
  // Division settings belong to a team tournament: an individual tournament
  // has no teams, so no club, promotion or relegation.
  if (!isLeagueDivisionType(data.type)) {
    for (const field of DIVISION_FIELDS) {
      const value = data[field];
      if (value !== undefined && value !== null && value !== "" && value !== false) {
        ctx.addIssue({
          code: "custom",
          path: [field],
          message: "Division settings are only available for team tournaments",
        });
      }
    }
    // Phase 3: the schedule options and postponement rules belong to a
    // division too (an individual round robin keeps FIDE C.05 as it is).
    const scheduleChanged =
      data.scheduleSwapHomeAway === true ||
      (data.scheduleLastRounds !== undefined && data.scheduleLastRounds !== "standard") ||
      (data.scheduleReturnLeg !== undefined && data.scheduleReturnLeg !== "fide") ||
      data.postponeOnlyEarlier === true ||
      (data.postponeNoticeDays !== undefined && data.postponeNoticeDays !== null) ||
      data.leagueLineups === true ||
      (data.leagueLineupRules !== undefined && data.leagueLineupRules !== null) ||
      (data.leagueReportEntrySide !== undefined && data.leagueReportEntrySide !== "EITHER") ||
      (data.leagueReportMode !== undefined && data.leagueReportMode !== "DIRECT") ||
      (data.leagueSquadRules !== undefined && data.leagueSquadRules !== null) ||
      (data.leagueEntryWindowHours !== undefined && data.leagueEntryWindowHours !== null) ||
      data.leagueReleaseLineups === true ||
      data.leagueReleaseResults === false ||
      (data.leagueStatsMinGames !== undefined && data.leagueStatsMinGames !== null);
    if (scheduleChanged) {
      ctx.addIssue({
        code: "custom",
        path: ["scheduleLastRounds"],
        message: "Division settings are only available for team tournaments",
      });
    }
  }
  if (data.rounds > 99 && !isRoundRobinSystem(data.type)) {
    ctx.addIssue({ code: "custom", path: ["rounds"], message: "Too big: expected number to be <=99" });
  }
  // A mirrored return leg (Phase 3) is the second cycle of a double round robin.
  if (data.scheduleReturnLeg === "mirrored" && (data.replays ?? 1) !== 2) {
    ctx.addIssue({
      code: "custom",
      path: ["scheduleReturnLeg"],
      message: "A mirrored return leg needs a double round robin (two cycles)",
    });
  }
  // FIDE mode targets C.04 individual Dutch Swiss only (SWISS_TEAM is a
  // separate C.04.6 track, deliberately excluded in v1; RR/KO/WAM carry no
  // override surface FIDE rules care about). Every other enable rule is
  // enforced route-side — see the field comment above.
  if (data.fideMode === "ACTIVE" && !isSystem(data.type, "SWISS")) {
    ctx.addIssue({
      code: "custom",
      path: ["fideMode"],
      message: "FIDE mode is only available for individual Swiss tournaments",
    });
  }
  // Several games per Swiss round: draws and an odd number of games, the order
  // of the points, and the options built on one game per round.
  for (const issue of encounterIssues(data)) {
    ctx.addIssue({
      code: "custom",
      path: [issue === "pointsOrder" ? "encounterPointsWin" : "encounterGames"],
      message: ENCOUNTER_ISSUES[issue],
    });
  }
  for (const issue of roundPhaseIssues(data)) {
    ctx.addIssue({ code: "custom", path: ["roundPhases"], message: ROUND_PHASE_ISSUES[issue] });
  }
  // Vereinsschutz thresholds are meaningful only when clubProtection is on
  // — otherwise the user has saved dead config that silently does nothing.
  if (!data.clubProtection) {
    if (data.clubProtectionUntilRound != null) {
      ctx.addIssue({
        code: "custom",
        path: ["clubProtectionUntilRound"],
        message: "Threshold requires Club Protection to be enabled",
      });
    }
    if (data.clubProtectionMinScore != null) {
      ctx.addIssue({
        code: "custom",
        path: ["clubProtectionMinScore"],
        message: "Threshold requires Club Protection to be enabled",
      });
    }
  }
  // A preset starting position only exists in TOURNAMENT mode — anywhere
  // else it would be dead config that silently does nothing.
  if (data.chess960Sp != null && !(data.chess960 && data.chess960Mode === "TOURNAMENT")) {
    ctx.addIssue({
      code: "custom",
      path: ["chess960Sp"],
      message: "A preset starting position requires Chess960 with tournament-wide mode",
    });
  }
  // A tournament ends on or after the day it starts (the event form's rule;
  // the same day is a one-day tournament). The importers drop a reversed end
  // date before they get here (`validateImportTournament`).
  if (isEndBeforeStart(data.dateFrom, data.dateTo)) {
    ctx.addIssue({
      code: "custom",
      path: ["dateTo"],
      message: "End date must be on or after start date",
    });
  }
  // BLANKET_DEFAULT requires a positive default rating — otherwise the
  // policy is misconfigured and the preflight would block at round 1.
  if (data.unratedHandling === "BLANKET_DEFAULT") {
    if (data.unratedDefaultRating == null || data.unratedDefaultRating <= 0) {
      ctx.addIssue({
        code: "custom",
        path: ["unratedDefaultRating"],
        message: "A default rating is required when policy is \"uniform default rating\"",
      });
    }
  }
}

export const tournamentFormSchema = tournamentFormObject.superRefine(refineTournamentForm);

export type TournamentFormValues = z.infer<typeof tournamentFormSchema>;

/**
 * Body of `PUT /api/tournaments/:id {action:"convertType"}`. `targetType` is
 * optional: without it the historical toggle applies (SWISS<->ROUND_ROBIN,
 * SWISS_TEAM<->RR_TEAM). Which targets are allowed for the current type is
 * decided by `planTypeConversion` (src/lib/tournament-conversion.ts).
 */
export const tournamentConvertTypeSchema = z.object({
  action: z.literal("convertType"),
  targetType: tournamentFormSchema.shape.type.optional(),
  applyRecommendedTiebreaks: z.boolean().optional(),
  // After rounds were played (docs/plans/arbiter-flexibility.md, Phase 3):
  // the planned rounds of a Swiss / round-robin target, the knockout cut of an
  // appended knockout stage, and the explained blocks the arbiter accepted.
  totalRounds: z.number().int().min(1).max(99).optional(),
  cutSize: z.number().int().min(2).max(500).optional(),
  acknowledge: z.array(z.string().max(64)).max(20).optional(),
});
export type TournamentConvertTypeBody = z.infer<typeof tournamentConvertTypeSchema>;

export const tournamentDefaults: TournamentFormValues = {
  name: "",
  type: "SWISS",
  visibility: "PUBLISHED",
  timeControlType: "STANDARD",
  rounds: 7,
  sortingDisplay: "NAT_THEN_INT_RATING",
  colorForHome: "WHITE",
  pairingsAccordingTo: "GAME_POINTS_1_HALF_0",
  ratedFide: false,
  ratedNational: false,
  fideRatingType: "FIDE_STANDARD",
  pointsForBye: 1,
  pointsForRequestedBye: 0.5,
  matchPointsForBye: 0,
  rrSortOrder: "rank",
  replays: 1,
  rrMode: "standard",
  scheduleSwapHomeAway: false,
  scheduleLastRounds: "standard",
  scheduleReturnLeg: "fide",
  postponeOnlyEarlier: false,
  postponeNoticeDays: null,
  leagueLineups: false,
  leagueLineupRules: null,
  leagueSquadRules: null,
  leagueReportEntrySide: "EITHER",
  leagueReportMode: "DIRECT",
  leagueEntryWindowHours: null,
  leagueReleaseLineups: false,
  leagueReleaseResults: true,
  leagueStatsMinGames: null,
  pairingEngine: "BBP_PAIRINGS",
  pairingAlgorithm: "DUTCH",
  accelerationType: "NONE",
  initialColor: "AUTO",
  clubProtection: false,
  clubProtectionUntilRound: null,
  clubProtectionMinScore: null,
  fideMode: "NONE",
  chess960: false,
  chess960Mode: "ROUND",
  chess960Sp: null,
  prizeCurrency: "EUR",
  prizeSplitMethod: "HORT",
  prizeDoublePrizes: "NONE",
  prizeRounding: "CENT",
  registrationOpen: true,
  registrationRequiredFields: [],
  registrationMaxPlayers: null,
  entryFeeAmount: null,
  entryFeeTiers: null,
  organizerAddress: null,
  postalCode: null,
  accommodations: null,
  isInviteOnly: false,
  allowTeamRegistration: false,
  isSchoolTournament: false,
  checkInEnabled: false,
  resultEntryMode: "ARBITER_APPROVE",
  ...ONLINE_SETTINGS_DEFAULTS,
  ...ENCOUNTER_DEFAULTS,
  autoBackup: true,
  koBracketFormat: "SINGLE_ELIMINATION",
  koGrandFinalMode: "SINGLE_FINAL",
  koGamesPerMatch: 1,
  koSeedingMethod: "BY_RATING",
  koThirdPlaceMatch: false,
  // For new tournaments default to BLITZ_ARMAGEDDON (chain always converges
  // because Armageddon decides). Existing rows keep MANUAL via DB default.
  koTiebreakPolicy: "BLITZ_ARMAGEDDON",
  koTiebreakRapidTime: "15+10",
  koTiebreakBlitzTime: "5+3",
  koTiebreakArmageddonWhiteTime: "5+0",
  koTiebreakArmageddonBlackTime: "4+0",
  koPlayAllGames: false,
  isMatch: false,
  matchFirstWhite: "FIRST",
  matchSections: null,
  koRoundSections: null,
  encounterSections: null,
  roundPhases: null,
  koAllStartUpper: true,
  wamGameForm: "ROUND_ROBIN",
  koUpperStartCount: null,
  koLowerStartCount: null,
  koArmageddonBidding: false,
  koArmageddonMaxSeconds: 300,
  unratedHandling: "ESTIMATE_REQUIRED",
  unratedDefaultRating: null,
  descriptionDe: null,
  descriptionEn: null,
};
