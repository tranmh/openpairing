/**
 * Zod schemas of the league match facts (docs/plans/team-leagues.md, Phase 3):
 * a match's date, venue, host and remarks, a round's match day (central
 * venue), a division's calendar and a season's, draw numbers, postponement
 * requests and their decisions. Forms reuse them through `@hookform/resolvers`.
 */
import { z } from "zod";
import { POSTPONEMENT_ACTIONS } from "@/lib/league/postponement";

/**
 * An ISO 8601 date-time with its offset (`Z` or `±hh:mm`): what
 * `Date#toISOString` gives, and what the forms send after reading the league
 * time zone's wall clock (`leagueWallClockToIso`). A string without an offset
 * or a bare date is refused (review finding 11: it was read in the server's
 * zone).
 */
const ISO_WITH_OFFSET = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})$/;
export const isoDateTime = z
  .string()
  .trim()
  .regex(ISO_WITH_OFFSET, { message: "An ISO date-time with an offset (Z or ±hh:mm)" })
  .refine((v) => !Number.isNaN(Date.parse(v)), { message: "Invalid date" });

const remark = z.string().trim().max(500).nullable().optional();
const acknowledge = z.array(z.string().max(64)).max(20).optional();

/**
 * PATCH of one match's facts. Every field optional: only the fields sent
 * change. `scheduledAt: null` = the round's date again; `postpone: true` =
 * the new date is a postponement (the original date is kept in
 * `postponedFrom`, the division's rules apply); `clearPostponement` drops the
 * postponed marker; `venueId: null` = the round's / home club's venue again.
 */
export const matchFactsPatchSchema = z
  .object({
    scheduledAt: isoDateTime.nullable().optional(),
    postpone: z.boolean().optional(),
    clearPostponement: z.boolean().optional(),
    venueId: z.string().min(1).max(64).nullable().optional(),
    hostClubId: z.string().min(1).max(64).nullable().optional(),
    clubRemark: remark,
    directorRemark: remark,
    acknowledge,
  })
  .refine((v) => !(v.postpone && !v.scheduledAt), {
    message: "A postponement needs the new date",
    path: ["scheduledAt"],
  })
  .refine((v) => !(v.postpone && v.clearPostponement), {
    message: "Postpone or clear the postponement, not both",
    path: ["clearPostponement"],
  });
export type MatchFactsPatch = z.infer<typeof matchFactsPatchSchema>;

/** One match day of a division: the round's date, central or not, its central venue. */
export const matchDaySchema = z.object({
  roundNumber: z.number().int().min(1).max(500),
  dateTime: isoDateTime,
  isCentral: z.boolean().optional(),
  centralVenueId: z.string().min(1).max(64).nullable().optional(),
});
export type MatchDayInput = z.infer<typeof matchDaySchema>;

/**
 * PUT of one round's match day (`/api/tournaments/[id]/match-days/[roundNumber]`):
 * the date of every match of the round; `clearMatchDates` also drops the own
 * date of matches that are not postponed (a postponed match keeps its date).
 */
export const matchDayPutSchema = matchDaySchema.omit({ roundNumber: true }).extend({
  clearMatchDates: z.boolean().optional(),
});
export type MatchDayPut = z.infer<typeof matchDayPutSchema>;

const uniqueRounds = (days: readonly { roundNumber: number }[]) => new Set(days.map((d) => d.roundNumber)).size === days.length;

/**
 * PUT of a season's calendar (`/api/league/seasons/[id]/calendar`): the match
 * days of each listed division. Patch semantics (review finding 18): a listed
 * round's day is written, a round not listed keeps its day; `replace: true`
 * makes the list the division's whole calendar (a round not listed loses its
 * day). A division not listed is untouched.
 */
export const seasonCalendarPutSchema = z.object({
  replace: z.boolean().optional(),
  divisions: z
    .array(
      z.object({
        tournamentId: z.string().min(1).max(64),
        matchDays: z.array(matchDaySchema).max(500).refine(uniqueRounds, { message: "One match day per round" }),
      }),
    )
    .min(1)
    .max(100),
});
export type SeasonCalendarPut = z.infer<typeof seasonCalendarPutSchema>;

/** PUT of a division's draw numbers: set them (null = none), or draw them by lot. */
export const drawNumbersPutSchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("set"),
    drawNumbers: z
      .array(z.object({ teamId: z.string().min(1).max(64), drawNumber: z.number().int().min(1).max(500).nullable() }))
      .max(500),
  }),
  z.object({ mode: z.literal("lot") }),
  z.object({ mode: z.literal("clear") }),
]);
export type DrawNumbersPut = z.infer<typeof drawNumbersPutSchema>;

/** POST of a postponement request. */
export const postponementRequestSchema = z.object({
  proposedAt: isoDateTime,
  reason: z.string().trim().max(1000).nullable().optional(),
  acknowledge,
});
export type PostponementRequestInput = z.infer<typeof postponementRequestSchema>;

/** PATCH of a postponement request: the opponent's answer, the director's decision, a withdrawal. */
export const postponementActionSchema = z.object({
  action: z.enum(POSTPONEMENT_ACTIONS),
  note: z.string().trim().max(1000).nullable().optional(),
  acknowledge,
});
export type PostponementActionInput = z.infer<typeof postponementActionSchema>;

/** The client form of a match's facts (the dialog): local date-time strings, empty = none. */
export const matchFactsFormSchema = z.object({
  date: z.string().max(20),
  time: z.string().max(10),
  postpone: z.boolean(),
  venueId: z.string().max(64),
  clubRemark: z.string().max(500),
  directorRemark: z.string().max(500),
});
export type MatchFactsFormValues = z.infer<typeof matchFactsFormSchema>;

/** The client form of a postponement request. */
export const postponementFormSchema = z.object({
  date: z.string().min(1, "required").max(20),
  time: z.string().max(10),
  reason: z.string().max(1000),
});
export type PostponementFormValues = z.infer<typeof postponementFormSchema>;
