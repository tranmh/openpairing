/**
 * The reads behind a round's push notifications
 * (docs/plans/web-push-notifications.md §2): the round as `compose.ts` needs
 * it, and the follows of its tournament. Names are read here, at send time,
 * so an erased player ("Anonym-…") is never named by a later push.
 */
import { db } from "@/lib/db";
import { TEAM_MATCH_ORDER } from "@/lib/team/match-order";
import type { PushFollowView, PushPlayerView, PushRoundView } from "./compose";

/** The round view plus the gates `notify-round.ts` checks. */
export interface LoadedPushRound {
  view: PushRoundView;
  status: string;
  visibility: string;
  isTestCopy: boolean;
}

const PLAYER_SELECT = { id: true, name: true, ratingNational: true, ratingInternational: true } as const;

function playerView(p: { id: string; name: string; ratingNational: number; ratingInternational: number }): PushPlayerView {
  return { id: p.id, name: p.name, rating: p.ratingInternational || p.ratingNational };
}

/** The round with its games / team matches and boards, or null when it does not exist. */
export async function loadPushRoundView(roundId: string): Promise<LoadedPushRound | null> {
  const round = await db.round.findUnique({
    where: { id: roundId },
    select: {
      id: true,
      roundNumber: true,
      status: true,
      pairingSystem: true,
      koBracketType: true,
      koRoundIndex: true,
      koTiebreakStage: true,
      wamPhase: true,
      tournament: {
        select: {
          id: true,
          name: true,
          publicSlug: true,
          type: true,
          koTotalRounds: true,
          visibility: true,
          isTestCopy: true,
          _count: { select: { stages: true } },
        },
      },
      stage: {
        select: {
          id: true,
          name: true,
          pairingSystem: true,
          isPlayoff: true,
          roundsList: { select: { roundNumber: true }, orderBy: { roundNumber: "asc" } },
        },
      },
      pairings: {
        orderBy: [{ boardNumber: "asc" }, { koMatchNumber: "asc" }],
        select: {
          boardNumber: true,
          whitePlayer: { select: PLAYER_SELECT },
          blackPlayer: { select: PLAYER_SELECT },
        },
      },
      teamPairings: {
        orderBy: TEAM_MATCH_ORDER,
        select: {
          matchNumber: true,
          homeTeam: { select: { id: true, name: true } },
          awayTeam: { select: { id: true, name: true } },
          boardPairings: {
            orderBy: { boardNumber: "asc" },
            select: { boardNumber: true, whitePlayerId: true, blackPlayerId: true },
          },
        },
      },
    },
  });
  if (!round) return null;

  const { tournament, stage } = round;
  return {
    status: round.status,
    visibility: tournament.visibility,
    isTestCopy: tournament.isTestCopy,
    view: {
      roundId: round.id,
      roundNumber: round.roundNumber,
      tournament: {
        id: tournament.id,
        name: tournament.name,
        publicSlug: tournament.publicSlug,
        type: tournament.type,
        koTotalRounds: tournament.koTotalRounds,
      },
      round: {
        pairingSystem: round.pairingSystem,
        koBracketType: round.koBracketType,
        koRoundIndex: round.koRoundIndex,
        koTiebreakStage: round.koTiebreakStage,
        wamPhase: round.wamPhase,
      },
      stage: stage
        ? {
            id: stage.id,
            name: stage.name,
            pairingSystem: stage.pairingSystem,
            isPlayoff: stage.isPlayoff,
            roundNumbers: stage.roundsList.map((r) => r.roundNumber),
          }
        : null,
      multiStage: tournament._count.stages > 1,
      pairings: round.pairings.map((p) => ({
        boardNumber: p.boardNumber,
        white: playerView(p.whitePlayer),
        black: p.blackPlayer ? playerView(p.blackPlayer) : null,
      })),
      teamMatches: round.teamPairings.map((tp) => ({
        matchNumber: tp.matchNumber,
        home: tp.homeTeam,
        away: tp.awayTeam,
        boards: tp.boardPairings,
      })),
    },
  };
}

/** Every follow of a tournament, with the subscription's locale and the target's current name. */
export async function loadPushFollows(tournamentId: string): Promise<PushFollowView[]> {
  const rows = await db.pushFollow.findMany({
    where: { tournamentId },
    orderBy: { createdAt: "asc" },
    select: {
      subscriptionId: true,
      subscription: { select: { locale: true } },
      player: { select: { id: true, name: true, teamMember: { select: { teamId: true } } } },
      team: { select: { id: true, name: true } },
    },
  });
  return rows.map((row) => ({
    subscriptionId: row.subscriptionId,
    locale: row.subscription.locale,
    player: row.player
      ? { id: row.player.id, name: row.player.name, teamId: row.player.teamMember?.teamId ?? null }
      : null,
    team: row.team,
  }));
}
