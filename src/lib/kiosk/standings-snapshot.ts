import { loadScoreStandings } from "@/lib/standings/score-standings";
import { loadBracketRanks, rankRowsByBracket } from "@/lib/standings/bracket-ranks";
import { calculateWamStandings } from "@/lib/wam/wam-calculator";
import { isSystem, isTeamTournament, isTeamSystem } from "@/lib/tournament-types";
import { divisionZones, showsDivisionZones } from "@/lib/league/zones";
import { leagueTableNotes, rowHasDeduction } from "@/lib/league/table-notes";
import { loadTeamPenalties } from "@/lib/league/penalties";
import { loadIsLeagueDivision } from "@/lib/league/played-matches-load";
import { filterRowsByCategoryId } from "@/lib/category/load-filter";
import type { TiebreakType, TournamentType } from "@/generated/prisma/client";
import type { StandingsRow } from "@/lib/tiebreak/types";
import type { TeamStandingsRow } from "@/lib/tiebreak/team-types";
import { loadCompletedRounds } from "@/lib/stages/completed-rounds";
import type {
  KioskStageContext,
  KioskStandingsRowIndividual,
  KioskStandingsRowTeam,
  KioskStandingsSnapshot,
  KioskTiebreakColumn,
} from "./types";
import { fetchTournamentMeta, now } from "./shared";
import { loadKioskStages } from "./stage-pipeline";
import { loadKioskFinalRanking } from "./final-ranking";

/** The kiosk and the public JSON are public surfaces (Phase 5 review M1). */
const PUBLIC_VIEW = { publicView: true } as const;

/** A standings row shaped for the kiosk's individual/WAM variant (both use the same `StandingsRow` source). */
function mapIndividualStandingsRow(row: StandingsRow): KioskStandingsRowIndividual {
  return {
    rank: row.rank,
    playerId: row.playerId,
    name: row.name,
    rating: row.rating,
    score: row.score,
    tiebreaks: row.tiebreaks.map((tb) => ({ type: tb.type, value: tb.value })),
    withdrawn: !!row.withdrawn,
  };
}

/** A standings row shaped for the kiosk's team variant. */
function mapTeamStandingsRow(row: TeamStandingsRow): KioskStandingsRowTeam {
  return {
    rank: row.rank,
    teamId: row.teamId,
    name: row.name,
    shortName: row.shortName,
    averageRating: row.averageRating,
    matchPoints: row.matchPoints,
    gamePoints: row.gamePoints,
    tiebreaks: row.tiebreaks.map((tb) => ({ type: tb.type, value: tb.value })),
    ...(rowHasDeduction(row) ? { deducted: true } : {}),
  };
}

/** Tiebreak column headers, shared verbatim across every standings variant. */
function mapTiebreakColumns(
  columns: { type: TiebreakType; abbreviation: string }[],
): KioskTiebreakColumn[] {
  return columns.map((c) => ({ type: c.type, abbreviation: c.abbreviation }));
}

/** Fields every `KioskStandingsSnapshot` variant carries, regardless of shape. */
type StandingsCommonFields = {
  tournamentName: string;
  tournamentType: TournamentType;
  ratedFide: boolean;
  fideRatingType: string;
  updatedAt: string;
};

/**
 * Assemble one standings snapshot: the fields every variant shares (name,
 * type, FIDE meta, timestamp), the variant's own fields (rows/groups/round…),
 * and the additive stage context — in that order, collapsing the three
 * near-identical object literals `getStandingsSnapshot` used to build inline.
 */
function buildStandingsSnapshot<T extends object>(
  t: { name: string; type: TournamentType },
  fideMeta: { ratedFide: boolean; fideRatingType: string },
  variantFields: T,
  stageMeta: KioskStageContext,
): StandingsCommonFields & T & KioskStageContext {
  return {
    tournamentName: t.name,
    tournamentType: t.type,
    ...fideMeta,
    ...variantFields,
    updatedAt: now(),
    ...stageMeta,
  };
}

export async function getStandingsSnapshot(
  tournamentId: string,
  upToRound?: number,
  categoryId?: string,
): Promise<KioskStandingsSnapshot> {
  const t = await fetchTournamentMeta(tournamentId);
  const pipeline = await loadKioskStages(tournamentId, { groups: true });
  const finalRanking = await loadKioskFinalRanking(tournamentId, pipeline);
  const stageMeta: KioskStageContext = {
    ...pipeline.context,
    ...(finalRanking ? { finalRanking } : {}),
  };
  // In a pipeline the STAGE decides the table's flavour; `tournament.type` is pinned
  // to stage 0's system, so a KNOCKOUT stage of a SWISS pipeline would otherwise be
  // ranked as Swiss.
  const isTeam = pipeline.activeStage
    ? isTeamSystem(pipeline.activeStage.pairingSystem)
    : isTeamTournament(t.type);
  const isWam = pipeline.activeStage
    ? isSystem(pipeline.activeStage.pairingSystem, "WAM")
    : isSystem(t.type, "WAM");
  const fideMeta = {
    ratedFide: t.ratedFide,
    fideRatingType: t.fideRatingType,
  };

  if (isWam) {
    const wam = await calculateWamStandings(tournamentId);
    return buildStandingsSnapshot(
      t,
      fideMeta,
      {
        variant: "wam" as const,
        groups: wam.groups.map((g) => ({
          groupName: g.groupName,
          completedRounds: g.completedRounds,
          totalRounds: g.totalRounds,
          rows: g.standings.rows.map(mapIndividualStandingsRow),
          tiebreakColumns: mapTiebreakColumns(g.standings.tiebreakColumns),
          tiebreaksDroppedUnrated: (g.standings.droppedTiebreaks?.length ?? 0) > 0,
        })),
      },
      stageMeta,
    );
  }

  // The kiosk is public (Phase 5 review M1): captain reports the division
  // does not release before approval are held back on every table.
  const completedRounds = await loadCompletedRounds(tournamentId, pipeline.activeStage?.id, undefined, {
    type: pipeline.activeStage?.pairingSystem ?? t.type,
    ...(isTeam ? { publicView: true } : {}),
  });
  const lastCompleted = completedRounds.length
    ? completedRounds[completedRounds.length - 1].roundNumber
    : null;
  const round = upToRound ?? lastCompleted;

  if (round === null) {
    return isTeam
      ? buildStandingsSnapshot(
          t,
          fideMeta,
          {
            variant: "team" as const,
            round: null,
            totalRounds: t.rounds,
            rows: [] as KioskStandingsRowTeam[],
            tiebreakColumns: [] as KioskTiebreakColumn[],
          },
          stageMeta,
        )
      : buildStandingsSnapshot(
          t,
          fideMeta,
          {
            variant: "individual" as const,
            round: null,
            totalRounds: t.rounds,
            rows: [] as KioskStandingsRowIndividual[],
            tiebreakColumns: [] as KioskTiebreakColumn[],
          },
          stageMeta,
        );
  }

  // A grouped round-robin stage: one independent table per group, the groups
  // and scopes `loadStageStandings` ranks (open issues A12); no bracket ranks.
  // `?category=` filters each group's rows as it does the ungrouped table
  // (re-ranked within the group); a group left without a row is omitted
  // (review finding 5). Categories classify players, not teams.
  if (pipeline.groups) {
    if (isTeam) {
      const groups = [];
      for (const group of pipeline.groups) {
        const r = await loadScoreStandings(tournamentId, true, round, group.scope, PUBLIC_VIEW);
        groups.push({
          groupId: group.id,
          index: group.index,
          label: group.label,
          rows: r.rows.map(mapTeamStandingsRow),
          tiebreakColumns: mapTiebreakColumns(r.tiebreakColumns),
        });
      }
      return buildStandingsSnapshot(
        t,
        fideMeta,
        { variant: "grouped" as const, kind: "team" as const, round, totalRounds: t.rounds, groups },
        stageMeta,
      );
    }
    const groups = [];
    for (const group of pipeline.groups) {
      const r = await loadScoreStandings(tournamentId, false, round, group.scope);
      const rows = await filterRowsByCategoryId(
        r.rows.map(mapIndividualStandingsRow),
        tournamentId,
        categoryId,
        t.sortingDisplay,
      );
      if (rows.length === 0 && r.rows.length > 0) continue;
      groups.push({
        groupId: group.id,
        index: group.index,
        label: group.label,
        rows,
        tiebreakColumns: mapTiebreakColumns(r.tiebreakColumns),
        tiebreaksDroppedUnrated: (r.droppedTiebreaks?.length ?? 0) > 0,
      });
    }
    return buildStandingsSnapshot(
      t,
      fideMeta,
      { variant: "grouped" as const, kind: "individual" as const, round, totalRounds: t.rounds, groups },
      stageMeta,
    );
  }

  // A knockout (a bracket stage of a pipeline) is ranked by its bracket, not by
  // points (follow-up F-A8, `bracket-ranks.ts`): the score table's rows, the
  // arbiter standings' ranks.
  const bracketRanks = await loadBracketRanks(
    tournamentId,
    pipeline.activeStage?.pairingSystem ?? t.type,
    // Public: a team match whose captain report the division holds back has
    // no winner yet (team leagues, Phase 6 item 7); an individual bracket
    // has no captain reports.
    { stageId: pipeline.activeStage?.id, upToRound: round, ...(isTeam ? PUBLIC_VIEW : {}) },
  );

  if (isTeam) {
    const r = await loadScoreStandings(tournamentId, true, round, pipeline.scope, PUBLIC_VIEW);
    // Team leagues: a division's table (one table, ranked by points) carries its zones.
    const zones =
      showsDivisionZones({ type: t.type, multiStage: pipeline.multiStage, grouped: false, bracketRanked: Boolean(bracketRanks) })
        ? divisionZones(r.rows, t)
        : null;
    // Team leagues, Phase 6 item 8: a division of a league season also sends
    // what its public division table shows beyond zones and notes (withdrawn
    // rows, the flag the view keys its tiebreak legend on). No query for a
    // tournament outside an event; every other snapshot is unchanged.
    const leagueDivision = await loadIsLeagueDivision({ type: t.type, eventId: t.eventId ?? null, remoteLeagueSeason: t.remoteLeagueSeason });
    const teamRows = r.rows.map((row, i): KioskStandingsRowTeam => {
      const mapped: KioskStandingsRowTeam = mapTeamStandingsRow(row);
      const mark = zones?.[i];
      const zoned = mark?.zone
        ? {
            ...mapped,
            zone: mark.zone,
            ...(mark.undecided ? { zoneUndecided: true } : {}),
            ...(mark.playoff ? { zonePlayoff: true } : {}),
          }
        : mapped;
      return leagueDivision && row.withdrawn ? { ...zoned, withdrawn: true } : zoned;
    });
    // Team leagues (Phase 2b): the table's footnotes, as the public page shows them.
    const penalties = r.rows.some((row) => row.penalty) ? await loadTeamPenalties(tournamentId) : [];
    const notes = leagueTableNotes(r.rows, penalties, { withdrawnLast: t.leagueWithdrawnLast, upToRound: round, reports: r.reportCounts });
    return buildStandingsSnapshot(
      t,
      fideMeta,
      {
        variant: "team" as const,
        round,
        totalRounds: t.rounds,
        rows: bracketRanks ? rankRowsByBracket(teamRows, (row) => row.teamId, bracketRanks) : teamRows,
        tiebreakColumns: mapTiebreakColumns(r.tiebreakColumns),
        ...(notes.length > 0 ? { notes } : {}),
        ...(leagueDivision ? { leagueDivision: true as const } : {}),
      },
      stageMeta,
    );
  }

  const r = await loadScoreStandings(tournamentId, false, round, pipeline.scope);
  const scoreRows = r.rows.map(mapIndividualStandingsRow);
  const mappedRows = bracketRanks ? rankRowsByBracket(scoreRows, (row) => row.playerId, bracketRanks) : scoreRows;
  // Same lookup as the public page: an omitted, unknown or foreign category id
  // leaves the rows unchanged; a match is filtered and re-ranked 1..n.
  const rows = await filterRowsByCategoryId(
    mappedRows,
    tournamentId,
    categoryId,
    t.sortingDisplay,
  );
  return buildStandingsSnapshot(
    t,
    fideMeta,
    {
      variant: "individual" as const,
      round,
      totalRounds: t.rounds,
      rows,
      tiebreakColumns: mapTiebreakColumns(r.tiebreakColumns),
      tiebreaksDroppedUnrated: (r.droppedTiebreaks?.length ?? 0) > 0,
    },
    stageMeta,
  );
}
