/** Bodies of the club rating routes (docs/plans/club-rating.md). */
import { z } from "zod";
import type { TournamentType } from "@/generated/prisma/client";
import { GAME_CONFIRMATIONS, RATING_MODES, RATING_VARIANTS } from "@/lib/club-rating/settings";
import { leagueDay } from "@/lib/league/league-time";
import { MATCH_FIRST_WHITE } from "@/lib/match-format/sections";
import { isSystem } from "@/lib/tournament-types";
import { matchSectionsSchema } from "./match-sections";

const weight = z.number().min(0).max(10);

export const clubRatingSettingsSchema = z.object({
  startRating: z.number().int().min(100).max(4000),
  kFactor: z.number().min(1).max(200),
  variant: z.enum(RATING_VARIANTS),
  weightStandard: weight,
  weightRapid: weight,
  weightBlitz: weight,
  gameConfirmation: z.enum(GAME_CONFIRMATIONS),
});

const id = z.string().min(1).max(64);
const optionalId = z.string().trim().max(40).nullish();

export const clubMemberSchema = z.object({
  name: z.string().trim().min(1).max(200),
  fideId: optionalId,
  nationalId: optionalId,
  /** Take a member back who had left (leaving is the DELETE). */
  active: z.literal(true).optional(),
});
export type ClubMemberValues = z.infer<typeof clubMemberSchema>;

export const clubJoinRequestSchema = z.object({ message: z.string().trim().max(1000).nullish() });
/** `memberId`: the existing member the account belongs to; without it a new one. */
export const clubJoinDecisionSchema = z.object({ action: z.enum(["accept", "decline"]), memberId: id.nullish() });

export const clubJoinSchema = z.object({ token: z.string().min(16).max(256) });

export const clubTournamentSchema = z.object({ tournamentId: id, countsForRating: z.boolean().default(true) });
export const clubTournamentUpdateSchema = z.object({ countsForRating: z.boolean() });

/** memberId null = no member; assignment "auto" = match again. */
export const clubTournamentPlayerSchema = z.object({
  playerId: id,
  memberId: id.nullable().optional(),
  auto: z.literal(true).optional(),
});

/** A calendar day that exists and is not in the future (club time: Europe/Berlin). */
const playedAt = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((v) => {
    const d = new Date(`${v}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(v) && v >= "1950-01-01";
  }, "Invalid date")
  .refine((v) => v <= leagueDay(new Date()), "The date is in the future");

/** The types a club creates with a list of members; a team or WAM tournament needs teams or groups first (added to the club afterwards). */
export const CLUB_EVENT_TYPES = ["SWISS", "ROUND_ROBIN", "KNOCKOUT"] as const satisfies readonly TournamentType[];
const calendarDay = z.iso.date();
/** A 1-against-1 match between two members (docs/plans/match-formats.md); the first of `memberIds` is the first player. */
const clubMatchSchema = z.object({
  matchSections: matchSectionsSchema,
  matchFirstWhite: z.enum(MATCH_FIRST_WHITE),
  koTiebreakPolicy: z.enum(["DRAW", "MANUAL", "ARMAGEDDON", "BLITZ_ARMAGEDDON", "FIDE_FULL"]),
  koPlayAllGames: z.boolean(),
});
export const clubEventSchema = z
  .object({
    name: z.string().trim().min(1).max(200),
    type: z.enum(CLUB_EVENT_TYPES),
    timeControlType: z.enum(RATING_MODES),
    /** Of a Swiss; the other types follow from the field. */
    rounds: z.number().int().min(1).max(99).default(5),
    dateFrom: calendarDay,
    dateTo: calendarDay.optional(),
    memberIds: z.array(id).min(2).max(500),
    countsForRating: z.boolean().default(true),
    /** Not on any public page; the club's members see it in the club area. */
    membersOnly: z.boolean().default(true),
    match: clubMatchSchema.optional(),
  })
  .refine((v) => !v.match || (isSystem(v.type, "KNOCKOUT") && v.memberIds.length === 2 && v.memberIds[0] !== v.memberIds[1]), { path: ["memberIds"], message: "A match needs exactly two members" })
  .refine((v) => !v.dateTo || v.dateTo >= v.dateFrom, { path: ["dateTo"], message: "The end is before the start" });
export type ClubEventValues = z.infer<typeof clubEventSchema>;

const gameFacts = {
  mode: z.enum(RATING_MODES),
  result: z.enum(["WHITE_WIN", "BLACK_WIN", "DRAW"]),
  playedAt,
};
export const clubGameSchema = z.object({ ...gameFacts, opponentId: id, colour: z.enum(["WHITE", "BLACK"]) });
export type ClubGameValues = z.infer<typeof clubGameSchema>;

const revision = z.number().int().min(1);
export const clubGameEditSchema = z.object({ ...gameFacts, whiteMemberId: id, revision });
export const clubGameDecisionSchema = z.object({
  action: z.enum(["confirm", "dispute", "reject"]),
  revision,
  reason: z.string().trim().max(500).optional(),
});
