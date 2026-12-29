/**
 * The read of a public match card (`match-card.ts`): one team match of a
 * division with its boards, players, facts and report status, and the
 * division's release flags. Queries: the match; its facts
 * (`resolveMatchFacts`: round days, the host club's first venue, live venues);
 * the release flag only when its report awaits approval
 * (`loadPublicResultView`); the rosters only when a board has no recorded
 * side.
 */
import type { SortingDisplay } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { getPlayerRating } from "@/lib/pairing/converter";
import { boardWhiteIsHome } from "@/lib/pairing/team-score";
import { MATCH_FACT_SELECT, resolveMatchFacts } from "./match-facts-load";
import { matchFactsJson } from "./match-facts";
import { isMatchDecided } from "./match-decided";
import { loadPublicResultView } from "./report-display-load";
import { isLineupDivision } from "./lineup-mode";
import { isStruckMatch, loadStruckTeamsOf } from "./struck-matches";
import { buildMatchCard, type CardPlayer, type MatchCard } from "./match-card";
import { TEAM_MATCH_ORDER } from "@/lib/team/match-order";

const CARD_PLAYER_SELECT = { id: true, name: true, title: true, ratingNational: true, ratingInternational: true } as const;
const CARD_TEAM_SELECT = { id: true, name: true, active: true, leagueClubId: true, leagueClub: { select: { name: true } } } as const;

export interface MatchCardDivision {
  id: string;
  type: string;
  sortingDisplay: string;
  leagueLineups: boolean;
  leagueReleaseLineups: boolean;
}

/** The public card of `matchId` in `division`; null: no such match there. */
export async function loadPublicMatchCard(division: MatchCardDivision, matchId: string): Promise<MatchCard | null> {
  const cards = await loadPublicMatchCards(division, { matchId });
  return cards[0] ?? null;
}

/**
 * The public cards of a division's matches: one match (`matchId`) or a
 * match day (`roundNumber`, the matches in `TEAM_MATCH_ORDER`). The same
 * reads for one match or a round: the matches, their facts, the release flag
 * only when a report awaits approval, the rosters only when a board has no
 * recorded side.
 */
export async function loadPublicMatchCards(
  division: MatchCardDivision,
  which: { matchId: string } | { roundNumber: number },
): Promise<MatchCard[]> {
  const rows = await db.teamPairing.findMany({
    where:
      "matchId" in which
        ? { id: which.matchId, round: { tournamentId: division.id } }
        : { round: { tournamentId: division.id, roundNumber: which.roundNumber } },
    orderBy: TEAM_MATCH_ORDER,
    select: {
      id: true,
      homeScore: true,
      awayScore: true,
      reportStatus: true,
      withdrawalForfeit: true,
      ...MATCH_FACT_SELECT,
      round: { select: { roundNumber: true, status: true } },
      homeTeam: { select: CARD_TEAM_SELECT },
      awayTeam: { select: CARD_TEAM_SELECT },
      boardPairings: {
        orderBy: { boardNumber: "asc" },
        select: {
          boardNumber: true,
          result: true,
          officialResult: true,
          whiteIsHome: true,
          whitePlayerId: true,
          blackPlayerId: true,
          whitePlayer: { select: CARD_PLAYER_SELECT },
          blackPlayer: { select: CARD_PLAYER_SELECT },
        },
      },
    },
  });
  if (rows.length === 0) return [];
  const facts = await resolveMatchFacts(
    division.id,
    rows.map((m) => ({
      id: m.id,
      roundNumber: m.round.roundNumber,
      homeClubId: m.homeTeam.leagueClubId,
      scheduledAt: m.scheduledAt,
      venueId: m.venueId,
      venueNumber: m.venueNumber,
      venueName: m.venueName,
      venueAddress: m.venueAddress,
      hostClubId: m.hostClubId,
      postponedFrom: m.postponedFrom,
      clubRemark: m.clubRemark,
      directorRemark: m.directorRemark,
      factsChangedAt: m.factsChangedAt,
    })),
  );
  const view = await loadPublicResultView(division.id, rows);
  // League WTO port, phase 5: a struck team's match is shown struck (read only with a withdrawn team on show).
  const struck = await loadStruckTeamsOf(db, division.id, rows);
  const rosterOf = new Map<string, Set<string>>();
  if (rows.some((m) => m.boardPairings.some((b) => b.whiteIsHome === null))) {
    const teamIds = rows.flatMap((m) => [m.homeTeam.id, ...(m.awayTeam ? [m.awayTeam.id] : [])]);
    const members = await db.teamMember.findMany({ where: { teamId: { in: teamIds } }, select: { teamId: true, playerId: true } });
    for (const x of members) rosterOf.set(x.teamId, (rosterOf.get(x.teamId) ?? new Set()).add(x.playerId));
  }
  const sorting = division.sortingDisplay as SortingDisplay;
  const player = (p: { id: string; name: string; title: string | null; ratingNational: number; ratingInternational: number }): CardPlayer => ({
    playerId: p.id,
    name: p.name,
    title: p.title,
    rating: getPlayerRating(p.ratingNational, p.ratingInternational, sorting),
  });
  type Row = (typeof rows)[number];
  const team = (t: Row["homeTeam"]) => ({ id: t.id, name: t.name, clubId: t.leagueClubId, clubName: t.leagueClub?.name ?? null });
  const none = new Set<string>();
  return rows.map((m) =>
    buildMatchCard(
      {
        id: m.id,
        roundNumber: m.round.roundNumber,
        home: team(m.homeTeam),
        away: m.awayTeam ? team(m.awayTeam) : null,
        homeScore: m.homeScore,
        awayScore: m.awayScore,
        reportStatus: m.reportStatus,
        boards: m.boardPairings.map((b) => ({
          boardNumber: b.boardNumber,
          result: b.result,
          officialResult: b.officialResult,
          homeWhite: boardWhiteIsHome(b, rosterOf.get(m.homeTeam.id) ?? none, m.awayTeam ? (rosterOf.get(m.awayTeam.id) ?? none) : none, m.awayTeam === null),
          white: player(b.whitePlayer),
          black: b.blackPlayer ? player(b.blackPlayer) : null,
        })),
        lineupDivision: isLineupDivision(division),
        releaseLineups: division.leagueReleaseLineups,
        facts: matchFactsJson(facts.get(m.id)!, { remarks: "public" }),
        decided: m.awayTeam === null || isMatchDecided(m, m.round.status),
        struck: isStruckMatch({ homeTeamId: m.homeTeam.id, awayTeamId: m.awayTeam?.id ?? null }, struck),
        withdrawalForfeit: m.withdrawalForfeit,
      },
      view,
    ),
  );
}
