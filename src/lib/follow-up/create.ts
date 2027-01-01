/** A further stage: a row of its own inside the main tournament, with the source's event data, the same owner and collaborators. */
import { lockTournamentRow } from "@/lib/rounds/lock";
import { stageSlug } from "@/lib/main-tournament/address";
import type { Prisma, Tournament } from "@/generated/prisma/client";
import { TOURNAMENT_CONFIG_INCLUDE } from "@/lib/tournament-copy-config";
import { recommendedTiebreaksFor } from "@/lib/tiebreak/types";
import { isKnockoutSystem, isSystem, isTeamTournament } from "@/lib/tournament-types";
import { tournamentDefaults, tournamentFormSchema } from "@/lib/validations/tournament";
import { toTournamentDbData } from "@/lib/validations/tournament-data";
import type { followUpCreateSchema } from "@/lib/validations/follow-up";
import { WAM_GROUP_SIZE } from "@/lib/wam/group-size-solver";
import type { z } from "zod";

/** What a further stage takes over; everything about the format starts at the defaults of its type. */
const EVENT_FIELDS = [
  "organizer", "website", "email", "timeControl", "timeControlType", "director", "chiefArbiter", "chiefArbiterFideId",
  "deputyChiefArbiter", "arbiters", "federation", "location", "latitude", "longitude", "ageGroups", "sortingDisplay",
  "ratingMinForRtg0", "ratedFide", "ratedNational", "fideRatingType", "visibility",
] as const satisfies readonly (keyof Tournament)[];

const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "");

/** The new tournament's columns; a Zod error for a combination the forms refuse too. */
export function followUpTournamentData(source: Tournament, input: z.infer<typeof followUpCreateSchema>) {
  const data = toTournamentDbData(
    tournamentFormSchema.parse({
      ...tournamentDefaults,
      ...Object.fromEntries(EVENT_FIELDS.map((k) => [k, source[k] ?? undefined])),
      name: `${source.name} – ${input.name}`,
      type: input.type,
      dateFrom: day(source.dateFrom),
      dateTo: day(source.dateTo),
      cutoffDate: day(source.cutoffDate),
      registrationOpen: false,
      rounds: input.rounds ?? tournamentDefaults.rounds,
      boardCount: isTeamTournament(input.type) ? source.boardCount : isSystem(input.type, "WAM") ? WAM_GROUP_SIZE.default : tournamentDefaults.boardCount,
      // The seeding is the order of the places in the stage before.
      ...(isKnockoutSystem(input.type) ? { koSeedingMethod: "MANUAL", koBracketFormat: input.doubleElimination && isSystem(input.type, "KNOCKOUT") ? "DOUBLE_ELIMINATION" : "SINGLE_ELIMINATION" } : {}),
    }),
  );
  return { ...data, createdById: source.createdById, isTestCopy: source.isTestCopy, testCopyOfId: source.testCopyOfId, ...(source.isTestCopy ? { visibility: "DRAFT" as const } : {}) };
}

export async function createFollowUp(
  tx: Prisma.TransactionClient,
  source: Tournament,
  data: ReturnType<typeof followUpTournamentData>,
  /** Attached to the source's event (not a league season: its divisions have rules of their own). */
  eventId: string | null,
): Promise<Tournament> {
  // The stage's number and address in the main tournament; the row lock keeps two additions apart.
  const mainId = (await tx.tournamentFollowUp.findUnique({ where: { targetId: source.id }, select: { mainId: true } }))?.mainId ?? source.id;
  await lockTournamentRow(tx, mainId);
  const main = await tx.tournament.findUniqueOrThrow({ where: { id: mainId }, select: { publicSlug: true } });
  const number = ((await tx.tournamentFollowUp.aggregate({ where: { mainId }, _max: { number: true } }))._max.number ?? 1) + 1;
  const target = await tx.tournament.create({ data: { ...data, publicSlug: main.publicSlug && stageSlug(main.publicSlug, number), eventId } as Prisma.TournamentUncheckedCreateInput });
  const same = source.type === target.type;
  const { tiebreakConfigs } = await tx.tournament.findUniqueOrThrow({ where: { id: source.id }, select: { tiebreakConfigs: TOURNAMENT_CONFIG_INCLUDE.tiebreakConfigs } });
  await tx.tiebreakConfig.createMany({
    data:
      same && tiebreakConfigs.length > 0
        ? tiebreakConfigs.map((t) => ({ tournamentId: target.id, tiebreakType: t.tiebreakType, priority: t.priority, parameters: t.parameters ?? undefined }))
        : recommendedTiebreaksFor(target.type).map((tiebreakType, i) => ({ tournamentId: target.id, tiebreakType, priority: i + 1 })),
  });
  const collaborators = await tx.tournamentCollaborator.findMany({ where: { tournamentId: source.id }, select: { userId: true, permission: true } });
  await tx.tournamentCollaborator.createMany({ data: collaborators.map((c) => ({ ...c, tournamentId: target.id })) });
  const last = await tx.tournamentFollowUp.aggregate({ where: { sourceId: source.id }, _max: { position: true } });
  await tx.tournamentFollowUp.create({ data: { mainId, number, sourceId: source.id, targetId: target.id, position: (last._max.position ?? 0) + 1 } });
  return target;
}
