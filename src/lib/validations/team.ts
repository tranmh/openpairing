import { missedRoundsSchema } from "@/lib/late-entry/missed-rounds";
import { z } from "zod";
import { sortingDisplaySchema } from "./tournament";

export const teamFormSchema = z.object({
  name: z.string().trim().min(1, "Team name is required").max(200),
  shortName: z.string().max(50).optional(),
});

export type TeamFormValues = z.infer<typeof teamFormSchema>;

/**
 * Body of `POST /api/tournaments/[id]/teams`: the form plus, once a Swiss team
 * tournament has started, the rounds the late team missed (a zero-point
 * missed round is no row, a full one the pairing bye;
 * docs/plans/arbiter-flexibility.md Phase 4). Not columns: the route strips them.
 */
export const teamCreateSchema = teamFormSchema.extend({
  missedRounds: missedRoundsSchema.optional(),
});

/**
 * Body of `PATCH /api/tournaments/[id]/teams/[teamId]`: any form field, and
 * `active` — false withdraws the team (never paired again, played matches
 * stay), true reinstates it (docs/plans/arbiter-flexibility.md, Phase 2).
 */
export const teamPatchSchema = teamFormSchema.partial().extend({
  active: z.boolean().optional(),
  /**
   * The last round whose results stand for the withdrawn team (Team leagues,
   * Phase 2b, finding P7; SVW WTO § 8 (2)). Stored only when given (on the
   * withdrawal or later, null = back to the inference from the last
   * appearance); cleared on a reinstatement.
   */
  withdrawnAfterRound: z.number().int().min(0).max(1000).nullable().optional(),
  /**
   * League WTO port, phase 5: the explained blocks accepted (SVW WTO § 8 (2):
   * TEAM_WITHDRAWAL_STRUCK / TEAM_WITHDRAWAL_FORFEIT_REST /
   * TEAM_REINSTATE_RESULTS_CHANGED); `?ack=` works as well.
   */
  acknowledge: z.array(z.string().max(64)).max(20).optional().describe("Explained blocks accepted (e.g. TEAM_WITHDRAWAL_FORFEIT_REST)"),
});

export const teamDefaults: TeamFormValues = {
  name: "",
};

export const memberAssignmentSchema = z.object({
  members: z.array(
    z.object({
      playerId: z.string().min(1),
      boardNumber: z.number().int().min(1),
    })
  ),
});

export type MemberAssignmentValues = z.infer<typeof memberAssignmentSchema>;

/**
 * Body for `POST /api/tournaments/[id]/teams/sort` (MCP `sort_teams`).
 * `order` (team ids) is only consulted for `mode: "manual"`.
 * `sortingDisplay` (only with `mode: "rating_avg"`, only before round 1) sorts
 * by that rating criterion AND persists it as the tournament's
 * `sortingDisplay`, so the seeding and the pairing engine stay consistent.
 */
export const teamSortSchema = z.object({
  mode: z.enum(["alphabetical", "rating_avg", "manual", "random"]),
  order: z.array(z.string()).optional(),
  sortingDisplay: sortingDisplaySchema.optional(),
});
export type TeamSortValues = z.infer<typeof teamSortSchema>;
