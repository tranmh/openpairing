import type { Prisma } from "@/generated/prisma/client";
import type { LayoutColumn } from "@/lib/reports/column-defaults";
import type { ReportTournamentInfo } from "@/lib/reports/types";
import type { PlayerListExtras, PlayerListOptionalColumns } from "@/lib/reports/player-list-extras";
import { TEAM_MATCH_ORDER } from "@/lib/team/match-order";
import type { OfficialDwzAlgorithm } from "@/lib/dwz/official/evaluate-tournament";

/**
 * Shared types of the reports page and its views. The include is the page's
 * one tournament query (active players, teams, rounds with pairings); the
 * views receive its result through `ReportViewContext`.
 */
export const reportsTournamentInclude = {
  // The table rule (team leagues, Phase 3 review finding 2): a league season's kind
  // (the offline binary's `remoteLeagueSeason` comes through the query's `omit`, an include takes relations only).
  event: { select: { kind: true } },
  players: {
    where: { active: true },
    orderBy: { startingRank: "asc" },
    select: {
      id: true,
      name: true,
      title: true,
      ratingNational: true,
      ratingInternational: true,
      dwzIndex: true,
      fideId: true,
      nationalId: true,
      federation: true,
      club: true,
      startingRank: true,
      birthDate: true,
      sex: true,
      kFactor: true,
      group: true,
      clubNumber: true,
      // The public remark only: start lists are printed and handed out.
      publicRemark: true,
    },
  },
  teams: {
    orderBy: { startingRank: "asc" },
    include: {
      members: {
        orderBy: { boardNumber: "asc" },
        include: { player: { select: { id: true, name: true } } },
      },
    },
  },
  roundsList: {
    orderBy: { roundNumber: "asc" },
    include: {
      pairings: {
        orderBy: [{ boardNumber: "asc" }, { koMatchNumber: "asc" }],
        include: {
          whitePlayer: {
            select: { id: true, name: true, startingRank: true, title: true, federation: true, ratingInternational: true },
          },
          blackPlayer: {
            select: { id: true, name: true, startingRank: true, title: true, federation: true, ratingInternational: true },
          },
        },
      },
      teamPairings: {
        orderBy: TEAM_MATCH_ORDER,
        include: {
          // leagueClubId: the home club's venue of a league match (match protocols, Phase 3).
          homeTeam: { select: { id: true, name: true, leagueClubId: true } },
          awayTeam: { select: { id: true, name: true } },
          boardPairings: {
            orderBy: { boardNumber: "asc" },
            include: {
              whitePlayer: { select: { id: true, name: true } },
              blackPlayer: { select: { id: true, name: true } },
            },
          },
        },
      },
    },
  },
} satisfies Prisma.TournamentInclude;

export type ReportsTournament = Prisma.TournamentGetPayload<{ include: typeof reportsTournamentInclude; omit: { remoteLeagueSeason: false } }>;
export type ReportsPlayer = ReportsTournament["players"][number] & { rating: number } & PlayerListExtras;
export type StatsPlayer = Prisma.PlayerGetPayload<{
  select: {
    title: true;
    ratingInternational: true;
    ratingNational: true;
    federation: true;
    sex: true;
    active: true;
  };
}>;

export type ReportViewContext = {
  id: string;
  tournament: ReportsTournament;
  tournamentInfo: ReportTournamentInfo;
  playerRows: ReportsPlayer[];
  /** The start lists' optional columns without a saved layout. */
  playerListColumns: PlayerListOptionalColumns;
  isTeam: boolean;
  allPlayersForStats: StatsPlayer[];
  /** The viewer is a SUPER_ADMIN by DB role (the DWZ engine test). */
  viewerIsSuperAdmin: boolean;
  /** `?algorithm=` of the official DWZ evaluation (Botwinnik by default). */
  officialDwzAlgorithm: OfficialDwzAlgorithm;
  /** The crosstable of this WAM group only (`?group=`). */
  wamGroup?: string | null;
};

/**
 * Where one report is rendered. `single` is `?type=` (one report),
 * `bulk` is one entry of `?bulk=true&reports=type[:round],…`.
 */
export type ReportViewTarget = {
  mode: "single" | "bulk";
  /**
   * single: `?round=` or else the last completed round (or 1).
   * bulk: the entry's `:round` suffix, undefined when it has none.
   */
  round: number | undefined;
  /** The tournament's round with that number, if it exists. */
  roundData: ReportsTournament["roundsList"][number] | undefined;
  /**
   * single: the tournament's default saved layout for the report type (null
   * when none or the type is not customizable). bulk: undefined — bulk print
   * never applies a saved layout, the components fall back to their defaults.
   */
  columns: LayoutColumn[] | null | undefined;
};
