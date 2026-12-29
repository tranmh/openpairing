/**
 * Zod schemas of the team leagues (docs/plans/team-leagues.md, Phase 2):
 * league clubs and their venues, a team's club, the season rollover. The
 * season fields of an event live in `./event.ts`, a division's fields in
 * `./tournament.ts`.
 */
import { z } from "zod";
import { MAX_CLUB_TEAM_NUMBER } from "@/lib/league/clubs";
import { contactEmail } from "./email";
import { publicSlugField, RESERVED_SLUGS } from "./slug";
import { DIVISION_NUMBER_FIELDS } from "./tournament";
import { REGULATION_PRESET_IDS } from "@/lib/league/regulation-presets";

const optionalText = (max: number) => z.string().trim().max(max).optional().or(z.literal(""));

/** The DSB club code (ZPS / Vereinskennziffer): letters and digits, e.g. "C0327". */
export const ZPS_RE = /^[A-Za-z0-9]{1,10}$/;

export const leagueClubSchema = z.object({
  name: z.string().trim().min(1, "Club name is required").max(200),
  shortName: optionalText(60),
  zps: z
    .string()
    .trim()
    .regex(ZPS_RE, "A club code has letters and digits only (e.g. C0327)")
    .optional()
    .or(z.literal("")),
  contactName: optionalText(200),
  contactEmail: contactEmail().optional().or(z.literal("")),
  contactPhone: optionalText(50),
  website: optionalText(500),
});
export type LeagueClubValues = z.infer<typeof leagueClubSchema>;

export const leagueClubDefaults: LeagueClubValues = {
  name: "",
  shortName: "",
  zps: "",
  contactName: "",
  contactEmail: "",
  contactPhone: "",
  website: "",
};

/** The columns of a club: empty strings stored as NULL, the club code upper-cased. */
export function toLeagueClubData(v: LeagueClubValues) {
  return {
    name: v.name,
    shortName: v.shortName || null,
    zps: v.zps ? v.zps.toUpperCase() : null,
    contactName: v.contactName || null,
    contactEmail: v.contactEmail || null,
    contactPhone: v.contactPhone || null,
    website: v.website || null,
  };
}

export const clubVenueSchema = z.object({
  /** The venue's number in the club ("Spiellokal 2"); absent on create: the next free one. */
  number: z.number().int().min(1).max(99).optional(),
  name: z.string().trim().min(1, "Venue name is required").max(200),
  address: optionalText(300),
  city: optionalText(120),
  notes: optionalText(2000),
});
export type ClubVenueValues = z.infer<typeof clubVenueSchema>;

export const clubVenueDefaults: ClubVenueValues = { name: "", address: "", city: "", notes: "" };

export function toClubVenueData(v: ClubVenueValues) {
  return {
    name: v.name,
    address: v.address || null,
    city: v.city || null,
    notes: v.notes || null,
  };
}

/** Body of `PUT /api/tournaments/[id]/teams/[teamId]/club`: the club and the team's number in it. */
export const teamClubSchema = z
  .object({
    leagueClubId: z.string().min(1).nullable(),
    clubTeamNumber: z.number().int().min(1).max(MAX_CLUB_TEAM_NUMBER).nullable(),
    /**
     * Final review B3: the director delegates the team to its club's admins
     * (they manage its officials and the club's squad list of the season).
     * Absent: kept while the club stays, off when the club changes.
     */
    clubAdminsDelegated: z.boolean().optional(),
    /**
     * League WTO port, phase 2 (SVW WTO § 7): a joint team's second club.
     * Absent: kept while the club stays; null = no joint team. The team's
     * number and list belong to the main club (§ 7 (2)).
     */
    secondLeagueClubId: z.string().min(1).nullable().optional(),
    acknowledge: z.array(z.string().max(64)).max(30).optional(),
  })
  .refine((v) => v.leagueClubId !== null || v.clubTeamNumber === null, {
    message: "A team number needs a club",
    path: ["clubTeamNumber"],
  })
  .refine((v) => v.leagueClubId !== null || v.clubAdminsDelegated !== true, {
    message: "A delegation needs a club",
    path: ["clubAdminsDelegated"],
  })
  .refine((v) => !v.secondLeagueClubId || (v.leagueClubId !== null && v.secondLeagueClubId !== v.leagueClubId), {
    message: "A joint team's second club is another club than its main club",
    path: ["secondLeagueClubId"],
  });
export type TeamClubValues = z.infer<typeof teamClubSchema>;

/**
 * The team-club dialog's form: two selects (strings, "" = none), turned into
 * the PUT body and checked by `teamClubSchema` (a number without a club is
 * dropped: the number select is disabled then).
 */
export const teamClubFormSchema = z
  .object({
    leagueClubId: z.string().max(64),
    clubTeamNumber: z.string().max(3),
    clubAdminsDelegated: z.boolean(),
    secondLeagueClubId: z.string().max(64),
  })
  .transform(
    (v): z.input<typeof teamClubSchema> => ({
      leagueClubId: v.leagueClubId || null,
      clubTeamNumber: v.leagueClubId && v.clubTeamNumber ? Number(v.clubTeamNumber) : null,
      clubAdminsDelegated: v.leagueClubId ? v.clubAdminsDelegated : false,
      secondLeagueClubId: v.leagueClubId && v.secondLeagueClubId ? v.secondLeagueClubId : null,
    }),
  )
  .pipe(teamClubSchema);
export type TeamClubFormInput = z.input<typeof teamClubFormSchema>;

/** Body of `POST /api/events/[id]/rollover`. */
export const seasonRolloverSchema = z.object({
  /** Answer the plan only, write nothing. */
  preview: z.boolean().optional(),
  name: z.string().trim().min(1, "Season name is required").max(200),
  seasonLabel: optionalText(50),
  publicSlug: publicSlugField(RESERVED_SLUGS.event),
  /** Team id → the division below it goes to (where its division has several). */
  relegationTargets: z
    .record(z.string().min(1).max(64), z.string().min(1).max(64))
    .refine((r) => Object.keys(r).length <= 500, { message: "Too many relegation targets" })
    .optional(),
  /** Teams that waive their promotion place: it passes to the next eligible team. */
  declinedPromotions: z.array(z.string().min(1).max(64)).max(500).optional(),
  /** Phase 5 review m22: the team officials follow their team into the next season (absent = on). */
  carryOfficials: z.boolean().optional(),
  /** League WTO port, phase 6: the clubs' squad lists are carried as PENDING entries (absent = on). */
  carrySquads: z.boolean().optional(),
  /** SVW WTO § 11 (4) S. 3: teams kept up by a reduction that waive staying. */
  declinedReprieves: z.array(z.string().min(1).max(64)).max(500).optional(),
  /** SVW WTO § 11 (1), (2): division id → teams coming down into it from a league outside the season. */
  relegatedIn: z
    .record(z.string().min(1).max(64), z.number().int().min(0).max(50))
    .refine((r) => Object.keys(r).length <= 200, { message: "Too many divisions" })
    .optional(),
  /** The director's final placements: per team its division of the next season, or null (does not enter). */
  placements: z
    .array(z.object({ teamId: z.string().min(1).max(64), divisionId: z.string().min(1).max(64).nullable() }))
    .max(2000)
    .refine((list) => new Set(list.map((p) => p.teamId)).size === list.length, { message: "A team is placed twice" })
    .optional(),
  /** Division id → its tied teams in the order the director decided (best first). */
  tieDecisions: z
    .record(z.string().min(1).max(64), z.array(z.string().min(1).max(64)).max(100))
    .refine((r) => Object.keys(r).length <= 200, { message: "Too many tie decisions" })
    .optional(),
});
export type SeasonRolloverValues = z.infer<typeof seasonRolloverSchema>;

/**
 * The rollover dialog's form: the request without `preview` and the slug
 * (the server derives one); a blank name means "the season's own name" (the
 * dialog fills it in).
 */
export const rolloverFormSchema = seasonRolloverSchema
  .omit({ preview: true, publicSlug: true })
  .extend({ name: z.string().trim().max(200) });
export type RolloverFormValues = z.infer<typeof rolloverFormSchema>;

/** A number input's text: blank = null, else the number (a non-number fails the inner schema). */
const blankAsNull = <T extends z.ZodType>(inner: T) =>
  z.preprocess((v) => (typeof v === "string" ? (v.trim() === "" ? null : Number(v.trim())) : v), inner);

/**
 * The Ligenplan's division editor (season-panel.tsx): the division's level,
 * promotion / relegation places (the bounds of the settings form,
 * `DIVISION_NUMBER_FIELDS`) and the division above it ("" = none); the
 * output is the partial settings PUT.
 */
export const divisionEditorSchema = z
  .object({
    leagueLevel: blankAsNull(DIVISION_NUMBER_FIELDS.leagueLevel),
    promotionSlots: blankAsNull(DIVISION_NUMBER_FIELDS.promotionSlots),
    relegationSlots: blankAsNull(DIVISION_NUMBER_FIELDS.relegationSlots),
    parentDivisionId: z.string().max(64),
    playoffDivisionId: z.string().max(64),
  })
  .transform((v) => ({ ...v, parentDivisionId: v.parentDivisionId || null, playoffDivisionId: v.playoffDivisionId || null }));
export interface DivisionEditorInput {
  leagueLevel: string;
  promotionSlots: string;
  relegationSlots: string;
  parentDivisionId: string;
  playoffDivisionId: string;
}
export type DivisionEditorValues = z.output<typeof divisionEditorSchema>;

/** The club list query (`GET /api/league/clubs`). */
export const leagueClubListQuerySchema = z.object({
  q: z.string().trim().max(200).optional(),
  page: z.coerce.number().int().min(1).max(10_000).optional(),
  pageSize: z.coerce.number().int().min(1).max(200).optional(),
});

/** Body of `POST /api/tournaments/[id]/league-regulation` (Phase 2b): the preset to apply. */
export const leagueRegulationSchema = z.object({
  preset: z.enum(REGULATION_PRESET_IDS),
  /** The explained blocks the director accepted (REGULATION_PRESET_AFTER_RESULTS / _BYE_RESET). */
  acknowledge: z.array(z.string().max(80)).max(10).optional(),
});

/**
 * A team's point deduction (`TeamPenalty`, Phase 2b, finding P5): the
 * match points and board points taken off (each 0..100, halves allowed; at
 * least one of them), the reason, the date the league decided it, and the
 * first round whose table shows it (empty: every table).
 */
export const teamPenaltySchema = z
  .object({
    teamId: z.string().min(1).max(64),
    matchPoints: z.number().min(0).max(100).multipleOf(0.5),
    boardPoints: z.number().min(0).max(100).multipleOf(0.5),
    reason: z.string().trim().min(1).max(500),
    decidedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    fromRound: z.number().int().min(1).max(1000).nullable().optional(),
  })
  .refine((p) => p.matchPoints > 0 || p.boardPoints > 0, { path: ["matchPoints"], message: "A deduction takes off match points or board points" });
export type TeamPenaltyValues = z.infer<typeof teamPenaltySchema>;

/** The penalty form's fields (the dialog's strings; blank round = every table). */
export const teamPenaltyFormSchema = z.object({
  teamId: z.string().min(1),
  matchPoints: z.string(),
  boardPoints: z.string(),
  reason: z.string(),
  decidedOn: z.string(),
  fromRound: z.string(),
});
export type TeamPenaltyFormValues = z.infer<typeof teamPenaltyFormSchema>;

/** The penalty form's strings as the route's body. */
export function teamPenaltyBody(v: TeamPenaltyFormValues) {
  const n = (x: string) => (x.trim() === "" ? 0 : Number(x.replace(",", ".")));
  return {
    teamId: v.teamId,
    matchPoints: n(v.matchPoints),
    boardPoints: n(v.boardPoints),
    reason: v.reason,
    decidedOn: v.decidedOn,
    fromRound: v.fromRound.trim() === "" ? null : Number(v.fromRound),
  };
}

/** The form's resolver schema: the strings, checked as the body the route checks (`teamPenaltySchema`). */
export const teamPenaltyFormChecked = teamPenaltyFormSchema.superRefine((v, ctx) => {
  const parsed = teamPenaltySchema.safeParse(teamPenaltyBody(v));
  if (parsed.success) return;
  for (const issue of parsed.error.issues) ctx.addIssue({ code: "custom", path: issue.path, message: issue.message });
});

/** Body of `POST /api/tournaments/[id]/teams/[teamId]/move` (league WTO port, phase 6). */
export const teamMoveSchema = z.object({
  /** Another division of the same league season. */
  targetTournamentId: z.string().min(1).max(64),
});
export type TeamMoveValues = z.infer<typeof teamMoveSchema>;
