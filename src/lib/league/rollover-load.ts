/**
 * The reads of the season rollover (docs/plans/team-leagues.md, Phase 2):
 * the season, its divisions with their teams and final tables — the input of
 * `planSeasonRollover`.
 */
import { db } from "@/lib/db";
import { loadFinalRanking } from "@/lib/stages/final-ranking";
import { calculateTeamStandings } from "@/lib/tiebreak/team-calculator";
import { hasLeagueTableZones, isLeagueDivisionType, isRoundRobinSystem } from "@/lib/tournament-types";
import type { RolloverDivisionInput, RolloverInput, RolloverStandingsRow } from "./rollover";
import { readDivisionSquadRules } from "./squad-rules";

/**
 * The final table of a division the zones are read from:
 * - one stage: the team standings over every round (stage 0 is the whole
 *   tournament) — unless that stage is played in groups (no overall places:
 *   `GROUPED`);
 * - several stages (e.g. a knockout appended to the round robin): the
 *   pipeline's final ranking (`loadFinalRanking`, as the prize list awards
 *   from), once it is FINAL; a pipeline still being played, or one ending in a
 *   grouped stage, has none (`UNDECIDED` / `GROUPED`). Never the whole
 *   tournament's score table: it would fold the knockout's match points in.
 * - `ranking: true` (a team knockout as a play-off division, Phase 2b): the
 *   final ranking for one stage as well — the bracket's places.
 */
export async function loadDivisionFinalTable(
  tournamentId: string,
  options: { ranking?: boolean } = {},
): Promise<{ rows: RolloverStandingsRow[]; problem?: undefined } | { rows: []; problem: "UNDECIDED" | "GROUPED" }> {
  const stages = await db.stage.findMany({
    where: { tournamentId },
    orderBy: { index: "asc" },
    select: { id: true, pairingSystem: true, _count: { select: { groups: true } } },
  });
  const terminal = stages[stages.length - 1];
  if (terminal && isRoundRobinSystem(terminal.pairingSystem) && terminal._count.groups > 0) {
    return { rows: [], problem: "GROUPED" };
  }
  if (stages.length > 1 || options.ranking) {
    const tournament = await db.tournament.findUnique({ where: { id: tournamentId } });
    const ranking = tournament ? await loadFinalRanking(tournament) : null;
    if (!ranking || ranking.status !== "FINAL") return { rows: [], problem: "UNDECIDED" };
    return {
      rows: [...ranking.entries]
        .filter((e) => e.teamId)
        .sort((a, b) => a.rank - b.rank)
        .map((e) => ({ teamId: e.teamId as string, rank: e.rank, ...(e.withdrawn ? { withdrawn: true } : {}) })),
    };
  }
  return {
    rows: (await calculateTeamStandings(tournamentId)).rows.map((r) => ({
      teamId: r.teamId,
      rank: r.rank,
      ...(r.withdrawn ? { withdrawn: true } : {}),
    })),
  };
}

export interface RolloverSeason {
  id: string;
  name: string;
  kind: string;
  seasonLabel: string | null;
  nextSeasonId: string | null;
}

/** The season and the plan's input; null when the event does not exist. */
export async function loadRolloverInput(
  eventId: string,
  choices: Pick<
    RolloverInput,
    "relegationTargets" | "declinedPromotions" | "declinedReprieves" | "relegatedIn" | "placements" | "tieDecisions"
  > = {},
): Promise<{ season: RolloverSeason; input: RolloverInput } | null> {
  const event = await db.event.findUnique({
    where: { id: eventId },
    select: {
      id: true,
      name: true,
      kind: true,
      seasonLabel: true,
      nextSeason: { select: { id: true } },
      tournaments: {
        select: {
          id: true,
          name: true,
          type: true,
          status: true,
          leagueLevel: true,
          promotionSlots: true,
          relegationSlots: true,
          parentDivisionId: true,
          promotionPlayoff: true,
          relegationPlayoff: true,
          playoffDivisionId: true,
          targetSize: true,
          relegationMax: true,
          leagueSquadRules: true,
          isTestCopy: true,
          teams: {
            select: {
              id: true,
              name: true,
              shortName: true,
              leagueClubId: true,
              secondLeagueClubId: true,
              clubTeamNumber: true,
              clubAdminsDelegated: true,
              active: true,
              withdrawnAfterRound: true,
            },
            orderBy: { startingRank: "asc" },
          },
        },
      },
    },
  });
  if (!event) return null;

  const divisions: RolloverDivisionInput[] = [];
  // The play-off divisions (Phase 2b): a team knockout among them is read for its bracket's places.
  const playoffIds = new Set(event.tournaments.map((t) => t.playoffDivisionId).filter(Boolean));
  for (const t of event.tournaments) {
    if (!isLeagueDivisionType(t.type) || t.isTestCopy) continue;
    // The final table of a league division (a cup has none: its teams stay).
    const table = hasLeagueTableZones(t.type)
      ? await loadDivisionFinalTable(t.id)
      : playoffIds.has(t.id) && t.status === "COMPLETED"
        ? await loadDivisionFinalTable(t.id, { ranking: true })
        : { rows: [] };
    // § 11 (3) S. 4: a team withdrawn before round 1 (the director named round 0).
    const beforeStart = new Set(t.teams.filter((team) => !team.active && team.withdrawnAfterRound === 0).map((team) => team.id));
    divisions.push({
      id: t.id,
      name: t.name,
      type: t.type,
      status: t.status,
      leagueLevel: t.leagueLevel,
      promotionSlots: t.promotionSlots,
      relegationSlots: t.relegationSlots,
      parentDivisionId: t.parentDivisionId,
      promotionPlayoff: t.promotionPlayoff,
      relegationPlayoff: t.relegationPlayoff,
      playoffDivisionId: t.playoffDivisionId,
      targetSize: t.targetSize,
      relegationMax: t.relegationMax,
      // § 7 (3): a joint team is promoted only where the division allows it.
      jointTeamsPromote: readDivisionSquadRules(t.leagueSquadRules).jointTeamsPromote,
      teams: t.teams.map((team) => ({
        id: team.id,
        name: team.name,
        shortName: team.shortName,
        leagueClubId: team.leagueClubId,
        secondLeagueClubId: team.secondLeagueClubId,
        clubTeamNumber: team.clubTeamNumber,
        clubAdminsDelegated: team.clubAdminsDelegated,
      })),
      standings: table.rows.map((r) => (r.withdrawn && beforeStart.has(r.teamId) ? { ...r, withdrawnBeforeStart: true } : r)),
      ...(table.problem ? { finalTableProblem: table.problem } : {}),
    });
  }

  return {
    season: {
      id: event.id,
      name: event.name,
      kind: event.kind,
      seasonLabel: event.seasonLabel,
      nextSeasonId: event.nextSeason?.id ?? null,
    },
    input: {
      season: { id: event.id, kind: event.kind, hasNextSeason: event.nextSeason !== null },
      divisions,
      ...choices,
    },
  };
}
