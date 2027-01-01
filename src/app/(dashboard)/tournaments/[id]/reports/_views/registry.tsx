import type { ReactNode } from "react";
import { getPlayerRating } from "@/lib/pairing/converter";
import type { ReportType } from "@/lib/reports/format";
import type { SortingDisplay } from "@/generated/prisma/client";
import { StartingRankReport } from "@/components/reports/starting-rank-report";
import { AlphabeticalReport } from "@/components/reports/alphabetical-report";
import { PairingsReport } from "@/components/reports/pairings-report";
import { resolveChess960Sp } from "@/lib/chess960";
import { ResultsReport } from "@/components/reports/results-report";
import { StatisticsReport } from "@/components/reports/statistics-report";
import { NameCardsReport } from "@/components/reports/name-cards-report";
import { GameProtocolReport } from "@/components/reports/game-protocol-report";
import { type MatchProtocolData } from "@/components/reports/match-protocol-report";
import { MatchProtocolView } from "./match-protocol-view";
import { teamMatchesWithFacts } from "./team-facts";
import type { ReportViewContext, ReportViewTarget } from "./context";
import { StandingsView } from "./standings-view";
import { Standings2ColView } from "./standings-2col-view";
import { CrosstableView } from "./crosstable-view";
import { ProgressView } from "./progress-view";
import { NormListView } from "./norm-list-view";
import { FideRatingReportSection } from "./fide-rating-report-section";
import { IT1View } from "./it1-view";
import { IT3View } from "./it3-view";
import { ArbiterReportView } from "./arbiter-report-view";
import { PlayerCardsView } from "./player-cards-view";
import { PrizeListView } from "./prize-list-view";
import { OfficialDwzView } from "./official-dwz-view";
import { UpsetsView } from "./upsets-view";
import { LeagueTeamSeasonView, LeagueTopScorersView } from "./league-reports-view";

export type ReportViewDef = {
  /**
   * Bulk print renders a round-specific type (`REPORT_TYPES[].roundSpecific`)
   * only when its entry carries a round; see `renderBulkEntry`. The single
   * path always has a round (`?round=` or the last completed one).
   */
  render: (ctx: ReportViewContext, target: ReportViewTarget) => ReactNode;
  /** Bulk print has no view for this type: the entry's wrapper stays empty. */
  singleOnly?: true;
};

/**
 * The HTML view of every report type, shared by the single-report path
 * (`?type=`) and bulk print (`?bulk=true&reports=…`). Adding a report type to
 * `ReportType` makes this record incomplete until the type gets a view here.
 *
 * Differences between the two paths are explicit: `target.mode`,
 * `target.columns` (undefined in bulk), `singleOnly`, and the round gate of
 * `renderBulkEntry` (driven by `REPORT_TYPES[].roundSpecific`).
 */
export const REPORT_VIEWS: Record<ReportType, ReportViewDef> = {
  "starting-rank": {
    render: ({ tournamentInfo, playerRows, playerListColumns }, { columns }) => (
      <StartingRankReport
        tournament={tournamentInfo}
        players={playerRows}
        columns={columns}
        optionalColumns={playerListColumns}
      />
    ),
  },

  alphabetical: {
    render: ({ tournamentInfo, playerRows, playerListColumns }, { columns }) => (
      <AlphabeticalReport
        tournament={tournamentInfo}
        players={playerRows}
        columns={columns}
        optionalColumns={playerListColumns}
      />
    ),
  },

  pairings: {
    // Bulk print shows no Chess960 position (props left at their defaults).
    render: async ({ id, tournament, tournamentInfo, isTeam }, { mode, round, roundData, columns }) => (
      <PairingsReport
        tournament={tournamentInfo}
        roundNumber={round!}
        pairings={roundData?.pairings ?? []}
        teamPairings={await teamMatchesWithFacts(id, isTeam, roundData)}
        isTeam={isTeam}
        columns={columns}
        chess960Sp={
          mode === "bulk"
            ? undefined
            : tournament.chess960 && tournament.chess960Mode !== "GAME" && roundData
              ? resolveChess960Sp({ tournament, round: roundData })
              : null
        }
        chess960GameMode={
          mode === "bulk"
            ? undefined
            : tournament.chess960 && tournament.chess960Mode === "GAME"
        }
      />
    ),
  },

  results: {
    render: async ({ id, tournamentInfo, isTeam }, { round, roundData, columns }) => (
      <ResultsReport
        tournament={tournamentInfo}
        roundNumber={round!}
        pairings={roundData?.pairings ?? []}
        teamPairings={await teamMatchesWithFacts(id, isTeam, roundData)}
        isTeam={isTeam}
        columns={columns}
      />
    ),
  },

  standings: {
    // A pipeline prints its first stage's table (src/lib/reports/stage-scopes.ts).
    // A league division's table: zones and footnotes (the tournament row's settings).
    render: ({ id, tournament, tournamentInfo, isTeam }, { round, columns }) => (
      <StandingsView
        tournament={tournamentInfo}
        tournamentId={id}
        selectedRound={round!}
        isTeam={isTeam}
        columns={columns}
        rounds={tournament.roundsList}
        league={tournament}
      />
    ),
  },

  "standings-2col": {
    // A pipeline prints its first stage's table (src/lib/reports/stage-scopes.ts).
    render: ({ id, tournament, tournamentInfo, isTeam }, { round, columns }) => (
      <Standings2ColView
        tournament={tournamentInfo}
        tournamentId={id}
        selectedRound={round!}
        isTeam={isTeam}
        columns={columns}
        rounds={tournament.roundsList}
        league={tournament}
      />
    ),
  },

  crosstable: {
    // A pipeline prints one table per score stage (src/lib/reports/stage-scopes.ts).
    render: ({ id, tournament, tournamentInfo, isTeam, wamGroup }) => (
      <CrosstableView
        group={wamGroup}
        tournament={tournamentInfo}
        tournamentId={id}
        isTeam={isTeam}
        rounds={tournament.roundsList}
        league={tournament}
      />
    ),
  },

  progress: {
    // A pipeline prints one table per score stage (src/lib/reports/stage-scopes.ts).
    render: ({ id, tournament, tournamentInfo, isTeam }) => (
      <ProgressView
        tournament={tournamentInfo}
        tournamentId={id}
        isTeam={isTeam}
        rounds={tournament.roundsList}
      />
    ),
  },

  statistics: {
    render: ({ tournamentInfo, allPlayersForStats }) => (
      <StatisticsReport
        tournament={tournamentInfo}
        players={allPlayersForStats}
      />
    ),
  },

  "norm-list": {
    render: ({ id, tournamentInfo }, { columns }) => (
      <NormListView tournament={tournamentInfo} tournamentId={id} columns={columns} />
    ),
  },

  it1: {
    render: ({ id }) => <IT1View tournamentId={id} />,
  },

  it3: {
    render: ({ id }) => <IT3View tournamentId={id} />,
  },

  "arbiter-report": {
    render: ({ id }) => <ArbiterReportView tournamentId={id} />,
  },

  "player-cards": {
    render: ({ id, tournamentInfo }) => (
      <PlayerCardsView tournament={tournamentInfo} tournamentId={id} />
    ),
  },

  "name-cards": {
    singleOnly: true,
    render: ({ tournament, tournamentInfo }) => (
      <NameCardsReport
        tournament={tournamentInfo}
        cards={tournament.players.map((p) => ({
          name: p.name,
          title: p.title,
          ratingInternational: p.ratingInternational,
          ratingNational: p.ratingNational,
          dwzIndex: p.dwzIndex,
          federation: p.federation,
          club: p.club,
          startingRank: p.startingRank,
        }))}
      />
    ),
  },

  "game-protocols": {
    render: ({ tournamentInfo }, { round, roundData }) => (
      <GameProtocolReport
        tournament={tournamentInfo}
        roundNumber={round!}
        pairings={(roundData?.pairings ?? [])
          .filter((p) => p.whitePlayer && p.blackPlayer)
          .map((p) => ({
            boardNumber: p.boardNumber,
            whitePlayer: p.whitePlayer!.name,
            whiteRating: p.whitePlayer!.ratingInternational,
            whiteFederation: p.whitePlayer!.federation,
            blackPlayer: p.blackPlayer!.name,
            blackRating: p.blackPlayer!.ratingInternational,
            blackFederation: p.blackPlayer!.federation,
          }))}
      />
    ),
  },

  "prize-list": {
    render: ({ id, tournament, tournamentInfo }) => (
      <PrizeListView
        tournamentId={id}
        tournament={tournamentInfo}
        prizeCurrency={tournament.prizeCurrency}
        prizeSplitMethod={tournament.prizeSplitMethod}
        prizeDoublePrizes={tournament.prizeDoublePrizes}
        prizeRounding={tournament.prizeRounding}
        rounds={tournament.roundsList}
      />
    ),
  },

  "rating-report": {
    render: ({ id, tournamentInfo }) => (
      <FideRatingReportSection
        tournament={tournamentInfo}
        tournamentId={id}
      />
    ),
  },

  "official-dwz": {
    // SUPER_ADMIN only (the view refuses anyone else). The algorithm is the
    // page's `?algorithm=`: the bulk dialog's URL names none, so bulk print
    // shows Botwinnik.
    render: ({ id, tournamentInfo, viewerIsSuperAdmin, officialDwzAlgorithm }) => (
      <OfficialDwzView
        tournament={tournamentInfo}
        tournamentId={id}
        viewerIsSuperAdmin={viewerIsSuperAdmin}
        algorithm={officialDwzAlgorithm}
      />
    ),
  },

  // Team leagues (Phase 6): a division of a league season only (the views
  // explain the refusal for any other tournament and load nothing).
  "league-top-scorers": {
    render: ({ tournament, tournamentInfo }) => (
      <LeagueTopScorersView tournament={tournament} info={tournamentInfo} />
    ),
  },

  "league-team-season": {
    render: ({ tournament, tournamentInfo }) => (
      <LeagueTeamSeasonView tournament={tournament} info={tournamentInfo} />
    ),
  },

  upsets: {
    render: ({ id, tournamentInfo }) => <UpsetsView tournamentId={id} info={tournamentInfo} />,
  },

  "match-protocols": {
    render: ({ tournament, tournamentInfo }, { round, roundData }) => {
      const playerRatingMap = new Map(
        tournament.players.map((p) => [
          p.id,
          getPlayerRating(p.ratingNational, p.ratingInternational, tournament.sortingDisplay as SortingDisplay),
        ]),
      );
      const playerNameMap = new Map(
        tournament.players.map((p) => [p.id, p.name]),
      );
      // `reportsTournamentInclude` always loads `teamPairings` (an array, empty
      // for individual rounds), so only a missing round falls back to [].
      const matches: MatchProtocolData[] = (roundData?.teamPairings ?? []).map((tp) => ({
        homeTeam: tp.homeTeam?.name ?? "Home",
        awayTeam: tp.awayTeam?.name ?? "Away",
        boards: tp.boardPairings.map((bp) => ({
          boardNumber: bp.boardNumber,
          whitePlayer: bp.whitePlayer ? (playerNameMap.get(bp.whitePlayer.id) ?? bp.whitePlayer.name) : "—",
          whiteRating: bp.whitePlayer ? (playerRatingMap.get(bp.whitePlayer.id) ?? 0) : 0,
          blackPlayer: bp.blackPlayer ? (playerNameMap.get(bp.blackPlayer.id) ?? bp.blackPlayer.name) : "—",
          blackRating: bp.blackPlayer ? (playerRatingMap.get(bp.blackPlayer.id) ?? 0) : 0,
        })),
      }));
      // Team leagues, Phase 3: each match's date and venue on its protocol.
      const factsMatches = (roundData?.teamPairings ?? []).map((tp) => ({
        ...tp,
        roundNumber: roundData!.roundNumber,
        homeClubId: tp.homeTeam?.leagueClubId ?? null,
      }));
      return (
        <MatchProtocolView
          tournamentId={tournament.id}
          tournament={tournamentInfo}
          roundNumber={round!}
          matches={matches}
          factsMatches={factsMatches}
        />
      );
    },
  },
};

/** The view for a `?type=` / bulk-entry value; undefined for unknown types. */
export function getReportView(type: string): ReportViewDef | undefined {
  return Object.hasOwn(REPORT_VIEWS, type) ? REPORT_VIEWS[type as ReportType] : undefined;
}
