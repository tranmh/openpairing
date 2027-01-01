/**
 * A tournament created inside a club (docs/plans/club-rating.md, "Club
 * tournaments"): the tournament, its players from the chosen members and its
 * link to the club in one transaction.
 */
import { db } from "@/lib/db";
import { getRoundRobinRoundCount } from "@/lib/pairing/round-robin";
import { recommendedTiebreaksFor } from "@/lib/tiebreak/types";
import { isRoundRobinSystem, isSwissSystem } from "@/lib/tournament-types";
import type { ClubEventValues } from "@/lib/validations/club-rating";
import { MATCH_PRESET } from "@/lib/match-format/preset";
import { tournamentDefaults, tournamentFormSchema } from "@/lib/validations/tournament";
import { toTournamentDbData } from "@/lib/validations/tournament-data";
import { fideRatingTypeForTimeControl } from "@/lib/rating-lists/fide-fallback";
import { rankMembers, type ClubRatings } from "./elo";
import { scopeOf, type ClubRatingConfig } from "./settings";

export interface ClubEntrant {
  id: string;
  name: string;
  userId: string | null;
  fideId: string | null;
  nationalId: string | null;
}

/** Swiss: as entered; a round robin and a bracket follow from the field (recomputed when round 1 is paired). */
export function plannedRounds(values: Pick<ClubEventValues, "type" | "rounds">, entrants: number): number {
  const n = Math.max(2, entrants);
  if (isSwissSystem(values.type)) return values.rounds;
  return isRoundRobinSystem(values.type) ? getRoundRobinRoundCount(n, 1) : Math.ceil(Math.log2(n));
}

/** The chosen members, strongest club rating first (members without a game keep the start value). */
export function seededEntrants<T extends ClubEntrant>(config: ClubRatingConfig, ratings: ClubRatings, mode: ClubEventValues["timeControlType"], chosen: readonly T[]): T[] {
  const byId = new Map(chosen.map((m) => [m.id, m]));
  return rankMembers(ratings.get(scopeOf(mode, config)) ?? new Map(), chosen)
    .sort((a, b) => b.rating - a.rating)
    .map((r) => byId.get(r.memberId)!);
}

/**
 * The club rating seeds the field through the starting rank, never as a
 * national or FIDE rating: those columns feed the DWZ and FIDE reports.
 * Players without a rating are therefore allowed (`SORT_TO_END`), and a
 * bracket is seeded by the starting rank (`MANUAL`).
 */
export function createClubTournament(input: { clubId: string; clubName: string; createdById: string; values: ClubEventValues; entrants: readonly ClubEntrant[] }) {
  const { clubId, clubName, createdById, values, entrants } = input;
  const data = toTournamentDbData(
    tournamentFormSchema.parse({
      ...tournamentDefaults,
      // The field comes from the club's members.
      registrationOpen: false,
      name: values.name,
      type: values.type,
      timeControlType: values.timeControlType,
      rounds: plannedRounds(values, entrants.length),
      dateFrom: values.dateFrom,
      dateTo: values.dateTo || values.dateFrom,
      organizer: clubName,
      visibility: values.membersOnly ? "DRAFT" : "PUBLISHED",
      unratedHandling: "SORT_TO_END",
      koSeedingMethod: "MANUAL",
      // The match's own format is that of its first section.
      ...(values.match
        ? { ...MATCH_PRESET, ...values.match, timeControlType: values.match.matchSections[0].format, timeControl: values.match.matchSections[0].timeControl, fideRatingType: fideRatingTypeForTimeControl(values.match.matchSections[0].format) }
        : {}),
    }),
  );
  return db.$transaction(async (tx) => {
    const tournament = await tx.tournament.create({ data: { ...data, createdById } as typeof data & { createdById: string } });
    await tx.tiebreakConfig.createMany({
      data: recommendedTiebreaksFor(tournament.type).map((tiebreakType, i) => ({ tournamentId: tournament.id, tiebreakType, priority: i + 1 })),
    });
    const players = await tx.player.createManyAndReturn({
      data: entrants.map((m, i) => ({ tournamentId: tournament.id, name: m.name, userId: m.userId, fideId: m.fideId, nationalId: m.nationalId, club: clubName, startingRank: i + 1 })),
      select: { id: true, startingRank: true },
    });
    await tx.clubTournament.create({
      data: {
        clubId,
        tournamentId: tournament.id,
        countsForRating: values.countsForRating,
        // Fixed here: two members of one name stay two people.
        players: { create: players.map((p) => ({ playerId: p.id, memberId: entrants[p.startingRank - 1].id })) },
      },
    });
    return tournament;
  });
}
