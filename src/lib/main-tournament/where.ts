/**
 * A tournament with further stages is one tournament outside
 * (docs/plans/one-tournament-stages-weights-profile.md): lists, counts and
 * searches name the main tournament, never its further stages.
 */
import type { Prisma } from "@/generated/prisma/client";
import { PUBLISHED_TOURNAMENT_WHERE } from "@/lib/public/published-filter";

/** A tournament of its own or the main one; not a further stage. */
export const MAIN_TOURNAMENT = { followUpOf: { is: null } } satisfies Prisma.TournamentWhereInput;

/** What a public list shows: published, no test copy, no further stage. */
export const LISTED_TOURNAMENT_WHERE = { ...PUBLISHED_TOURNAMENT_WHERE, ...MAIN_TOURNAMENT } satisfies Prisma.TournamentWhereInput;

/** {@link MAIN_TOURNAMENT} for raw queries; `alias`: the alias of the Tournament table. */
export function mainSqlFragment(alias: string): string {
  return `NOT EXISTS (SELECT 1 FROM "TournamentFollowUp" "stage_link" WHERE "stage_link"."targetId" = "${alias}"."id")`;
}

/** A further stage is not over yet. */
const STAGE_OPEN = { stageLinks: { some: { target: { status: { not: "COMPLETED" } } } } } satisfies Prisma.TournamentWhereInput;

/** Ended as a whole: the first stage and every further one. */
export const ALL_STAGES_COMPLETED = { status: "COMPLETED", NOT: STAGE_OPEN } satisfies Prisma.TournamentWhereInput;

/** First stage over, a further one is not: under way. */
export const BETWEEN_STAGES = { status: "COMPLETED", ...STAGE_OPEN } satisfies Prisma.TournamentWhereInput;

/** The `where` of a status filter, by the state of the whole tournament. */
export function wholeStatusWhere(statuses: readonly ("SETUP" | "IN_PROGRESS" | "COMPLETED")[]): Prisma.TournamentWhereInput {
  return {
    OR: statuses.flatMap((status): Prisma.TournamentWhereInput[] =>
      status === "COMPLETED" ? [ALL_STAGES_COMPLETED] : status === "IN_PROGRESS" ? [{ status }, BETWEEN_STAGES] : [{ status }],
    ),
  };
}

/** Prisma `select` for {@link wholeStatus}. */
export const WHOLE_STATUS_SELECT = { stageLinks: { select: { target: { select: { status: true } } } } } satisfies Prisma.TournamentSelect;

/** The state of the whole tournament from its own and its stages'. */
export function wholeStatus<S extends string>(t: { status: S; stageLinks?: readonly { target: { status: string } }[] }): S | "IN_PROGRESS" {
  return t.status === "COMPLETED" && t.stageLinks?.some((l) => l.target.status !== "COMPLETED") ? "IN_PROGRESS" : t.status;
}
