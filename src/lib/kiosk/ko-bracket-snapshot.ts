import { db } from "@/lib/db";
import { loadPublicResultView } from "@/lib/league/report-display-load";
import { lineupNamesPublicFor } from "@/lib/league/public-lineup-players";
import { kioskTeamMatch } from "./report-marks";
import { isKnockoutSystem, isSystem } from "@/lib/tournament-types";
import { resolveChess960Sp } from "@/lib/chess960";
import {
  buildStageRoundLabelData,
  type StageRoundLabelData,
} from "@/lib/stages/round-label";
import { TEAM_MATCH_ORDER } from "@/lib/team/match-order";
import type { KioskKoBracketSnapshot, KioskStageContext } from "./types";
import { fetchTournamentMeta, liveGameRefsForRound, now } from "./shared";
import { loadKioskStages } from "./stage-pipeline";

/**
 * The stage whose bracket is on show: the active one when it is a bracket,
 * else the last bracket stage (a finished knockout stays the interesting
 * picture while a placement play-off runs). Null for a tournament of one stage.
 */
export function bracketStageOf(pipeline: Awaited<ReturnType<typeof loadKioskStages>>) {
  if (!pipeline.multiStage) return null;
  if (pipeline.activeStage && isKnockoutSystem(pipeline.activeStage.pairingSystem)) return pipeline.activeStage;
  return [...pipeline.stages].reverse().find((stage) => isKnockoutSystem(stage.pairingSystem)) ?? null;
}

export async function getKoBracketSnapshot(
  tournamentId: string,
): Promise<KioskKoBracketSnapshot> {
  const t = await fetchTournamentMeta(tournamentId);
  const pipeline = await loadKioskStages(tournamentId);
  // The bracket to draw is the pipeline's bracket STAGE. `t.type === "KNOCKOUT_TEAM"`
  // is only correct for a classic tournament: a `SWISS_TEAM → KNOCKOUT_TEAM` pipeline
  // reports type SWISS_TEAM, and a team bracket read as individual finds no matches.
  const bracketStage = bracketStageOf(pipeline);
  const isTeam = bracketStage
    ? isSystem(bracketStage.pairingSystem, "KNOCKOUT_TEAM")
    : isSystem(t.type, "KNOCKOUT_TEAM");
  const stageMeta: KioskStageContext = pipeline.multiStage
    ? {
        ...pipeline.context,
        stageId: bracketStage?.id ?? pipeline.context.stageId ?? null,
        stageName: bracketStage?.name ?? pipeline.context.stageName ?? null,
      }
    : {};

  const rounds = await db.round.findMany({
    where: {
      tournamentId,
      ...(bracketStage ? { stageId: bracketStage.id } : {}),
    },
    orderBy: { roundNumber: "asc" },
    select: {
      id: true,
      roundNumber: true,
      status: true,
      chess960Sp: true,
      koBracketType: true,
      koRoundIndex: true,
      koTiebreakStage: true,
    },
  });

  /** Structured bracket label per round ("Viertelfinale", "Halbfinale — Blitz"). */
  const labelFor = (round: {
    roundNumber: number;
    koBracketType: string | null;
    koRoundIndex: number | null;
    koTiebreakStage: string | null;
  }): StageRoundLabelData | null =>
    bracketStage
      ? buildStageRoundLabelData({
          round,
          stage: {
            name: bracketStage.name,
            pairingSystem: bracketStage.pairingSystem,
            isPlayoff: bracketStage.isPlayoff,
          },
          multiStage: true,
          totalRounds: t.koTotalRounds ?? undefined,
          stageRoundNumbers: bracketStage.roundNumbers,
        })
      : null;

  if (rounds.length === 0) {
    return {
      tournamentName: t.name,
      tournamentType: t.type,
      bracketFormat: t.koBracketFormat ?? null,
      grandFinalMode: t.koGrandFinalMode ?? null,
      chess960Mode: t.chess960 ? t.chess960Mode : null,
      rounds: [],
      updatedAt: now(),
      ...stageMeta,
    };
  }

  if (isTeam) {
    const result = await Promise.all(
      rounds.map(async (r) => {
        const teamPairings = await db.teamPairing.findMany({
          where: { roundId: r.id },
          // Bracket order: slot, game, then the round's match order.
          orderBy: [{ koBracketSlot: "asc" }, { koMatchNumber: "asc" }, ...TEAM_MATCH_ORDER],
          include: {
            homeTeam: { select: { name: true } },
            awayTeam: { select: { name: true } },
            boardPairings: {
              orderBy: { boardNumber: "asc" },
              include: {
                whitePlayer: { select: { name: true } },
                blackPlayer: { select: { name: true } },
              },
            },
          },
        });
        const liveRefs = await liveGameRefsForRound(r.id);
        // Team leagues, Phase 5 review M1 / m19 (a team knockout in league
        // mode): a captain's result held back shows open, one awaiting
        // approval is marked, an official score is marked.
        const view = await loadPublicResultView(t.id, teamPairings);
        return {
          roundNumber: r.roundNumber,
          status: r.status,
          chess960Sp: resolveChess960Sp({ tournament: t, round: r }),
          stageRoundLabel: labelFor(r),
          matches: teamPairings.map((raw) => {
            const { match: tp, marks } = kioskTeamMatch(raw, view);
            // Phase 6 review M1: a lineup division names the boards once its lineup rule allows.
            const named = lineupNamesPublicFor(t, tp, marks.report === "held");
            return {
              matchNumber: tp.koMatchNumber ?? 0,
              bracketSlot: tp.koBracketSlot ?? null,
              chess960Sp: null,
              whitePlayerName: null,
              blackPlayerName: null,
              whiteTeamName: tp.homeTeam?.name ?? null,
              blackTeamName: tp.awayTeam?.name ?? null,
              result: `${tp.homeScore}-${tp.awayScore}`,
              boards: tp.boardPairings.map((bp) => ({
                boardNumber: bp.boardNumber,
                whitePlayerName: named ? (bp.whitePlayer?.name ?? "") : "",
                blackPlayerName: named ? (bp.blackPlayer?.name ?? null) : bp.blackPlayerId ? "" : null,
                result: bp.result,
                ...(marks.official && bp.officialResult && bp.officialResult !== bp.result ? { officialResult: bp.officialResult } : {}),
                chess960Sp: bp.chess960Sp,
                liveGame: liveRefs.get(bp.id) ?? null,
              })),
              ...marks,
              ...(named ? {} : { lineupsHidden: true as const }),
            };
          }),
        };
      }),
    );
    return {
      tournamentName: t.name,
      tournamentType: t.type,
      bracketFormat: t.koBracketFormat ?? null,
      grandFinalMode: t.koGrandFinalMode ?? null,
      chess960Mode: t.chess960 ? t.chess960Mode : null,
      rounds: result,
      updatedAt: now(),
      ...stageMeta,
    };
  }

  const result = await Promise.all(
    rounds.map(async (r) => {
      const pairings = await db.pairing.findMany({
        where: { roundId: r.id },
        // `koMatchNumber` is the game of a match (1 in a normal round), so it alone left the round's
        // games in heap order (finding 102: the byes of a double elimination differed between two
        // databases). The board — the generator's write order — then the slot (a tiebreak round:
        // every game on board 1) and `id` make it defined, equal to the insertion order of before.
        orderBy: [{ koMatchNumber: "asc" }, { boardNumber: "asc" }, { koBracketSlot: "asc" }, { id: "asc" }],
        include: {
          whitePlayer: { select: { name: true } },
          blackPlayer: { select: { name: true } },
        },
      });
      const liveRefs = await liveGameRefsForRound(r.id);
      return {
        roundNumber: r.roundNumber,
        status: r.status,
        chess960Sp: resolveChess960Sp({ tournament: t, round: r }),
        stageRoundLabel: labelFor(r),
        matches: pairings.map((p) => ({
          matchNumber: p.koMatchNumber ?? 0,
          bracketSlot: p.koBracketSlot ?? null,
          chess960Sp: p.chess960Sp,
          whitePlayerName: p.whitePlayer?.name ?? null,
          blackPlayerName: p.blackPlayer?.name ?? null,
          whiteTeamName: null,
          blackTeamName: null,
          result: p.result,
          boards: [],
          liveGame: liveRefs.get(p.id) ?? null,
        })),
      };
    }),
  );
  return {
    tournamentName: t.name,
    tournamentType: t.type,
    bracketFormat: t.koBracketFormat ?? null,
    grandFinalMode: t.koGrandFinalMode ?? null,
    chess960Mode: t.chess960 ? t.chess960Mode : null,
    rounds: result,
    updatedAt: now(),
    ...stageMeta,
  };
}
