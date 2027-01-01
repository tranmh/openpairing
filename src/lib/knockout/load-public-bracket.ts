/**
 * The bracket of the public page (docs/plans/knockout-live-tree.md): the rounds
 * of the bracket on show as `match-view.ts` reads them. Names and results
 * only as public as the public snapshot has them: a team result held back by
 * the director shows open. Reads through `db`.
 */
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { kioskTeamMatch } from "@/lib/kiosk/report-marks";
import { bracketStageOf, loadKioskStages } from "@/lib/kiosk/stage-pipeline";
import { loadPublicResultView } from "@/lib/league/report-display-load";
import { TEAM_MATCH_ORDER } from "@/lib/team/match-order";
import { isSystem } from "@/lib/tournament-types";
import { isGroupKnockout } from "@/lib/wam/game-form";
import { knockoutFinalTable, type FinalPlace } from "./final-table";
import { anonymousBracket, bracketView, matchOfBracket, type BracketView, type MatchView, type MatchViewGame, type MatchViewRound } from "./match-view";

const ROUND = {
  id: true,
  roundNumber: true,
  status: true,
  koBracketType: true,
  koRoundIndex: true,
  koTiebreakStage: true,
  koParentRoundNumber: true,
  koManualResolutions: true,
} as const;

const ENTRANT = { select: { id: true, name: true } } as const;

const side = (e: { id: string; name: string } | null) => e && { id: e.id, name: e.name, seed: 0 };

export interface PublicBracketData {
  bracket: BracketView;
  team: boolean;
  /** The final table once every match is decided. */
  places: FinalPlace[] | null;
  /** A 1-against-1 match (docs/plans/match-formats.md), and whether it may end level. */
  isMatch: boolean;
  levelIsDraw: boolean;
}

/** A 1-against-1 match as anyone may see it; `view` null = not paired yet. */
export interface PublicMatch {
  view: MatchView | null;
  levelIsDraw: boolean;
}

/** The match without the ids of its games; `players`: with the players' ids, for their statistics. */
export function publicMatchOf(data: PublicBracketData, players = false): PublicMatch {
  return { view: matchOfBracket(anonymousBracket(data.bracket, players)), levelIsDraw: data.levelIsDraw };
}

/** `stageId`: that stage's bracket; else the one on show. */
export async function loadPublicBracket(tournamentId: string, stageId?: string): Promise<PublicBracketData> {
  const [tournament, pipeline] = await Promise.all([
    db.tournament.findUniqueOrThrow({
      where: { id: tournamentId },
      select: { type: true, koTotalRounds: true, koBracketFormat: true, koThirdPlaceMatch: true, koGrandFinalMode: true, koPlayAllGames: true, koDropTogether: true, wamGameForm: true, isMatch: true, koTiebreakPolicy: true },
    }),
    loadKioskStages(tournamentId),
  ]);
  const stage = pipeline.stages.find((s) => s.id === stageId) ?? bracketStageOf(pipeline);
  const team = isSystem(stage?.pairingSystem ?? tournament.type, "KNOCKOUT_TEAM");
  const view = await loadMatchRounds({ tournamentId, ...(stage ? { stageId: stage.id } : {}) }, team);
  const options = {
    koTotalRounds: tournament.koTotalRounds,
    doubleElimination: tournament.koBracketFormat === "DOUBLE_ELIMINATION" && !isGroupKnockout(tournament, stage?.pairingSystem),
    grandFinalMode: tournament.koGrandFinalMode,
    thirdPlaceMatch: tournament.koThirdPlaceMatch,
    playAll: tournament.koPlayAllGames,
    dropTogether: tournament.koDropTogether,
  };
  return { team, isMatch: tournament.isMatch, levelIsDraw: tournament.koTiebreakPolicy === "DRAW", bracket: bracketView(view, options), places: knockoutFinalTable(view, options) };
}

/** The rounds of a bracket with their games as `match-view.ts` reads them. */
export async function loadMatchRounds(where: { tournamentId: string } & Prisma.RoundWhereInput, team: boolean): Promise<MatchViewRound[]> {
  const rounds = await db.round.findMany({ where, orderBy: { roundNumber: "asc" }, select: ROUND });
  const games = team ? await teamGames(where.tournamentId, rounds) : await playerGames(rounds.map((r) => r.id));
  return rounds.map(({ id, ...round }) => ({ ...round, games: games.get(id) ?? [] }));
}

async function playerGames(roundIds: string[]): Promise<Map<string, MatchViewGame[]>> {
  const rows = await db.pairing.findMany({
    where: { roundId: { in: roundIds } },
    orderBy: [{ boardNumber: "asc" }, { koMatchNumber: "asc" }, { id: "asc" }],
    select: {
      id: true,
      roundId: true,
      boardNumber: true,
      result: true,
      koBracketSlot: true,
      koMatchNumber: true,
      gameFormat: true,
      gameTimeControl: true,
      gameWeight: true,
      whitePlayer: ENTRANT,
      blackPlayer: ENTRANT,
      broadcastGame: { select: { status: true } },
    },
  });
  return grouped(rows, (p) => ({
    id: p.id,
    boardNumber: p.boardNumber,
    result: p.result,
    koBracketSlot: p.koBracketSlot,
    koMatchNumber: p.koMatchNumber,
    gameFormat: p.gameFormat,
    gameTimeControl: p.gameTimeControl,
    gameWeight: p.gameWeight,
    white: side(p.whitePlayer),
    black: side(p.blackPlayer),
    live: p.broadcastGame?.status === "LIVE",
  }));
}

async function teamGames(tournamentId: string, rounds: readonly { id: string; status: string }[]): Promise<Map<string, MatchViewGame[]>> {
  const rows = await db.teamPairing.findMany({
    where: { roundId: { in: rounds.map((r) => r.id) } },
    orderBy: [{ koBracketSlot: "asc" }, { koMatchNumber: "asc" }, ...TEAM_MATCH_ORDER],
    include: { homeTeam: ENTRANT, awayTeam: ENTRANT, boardPairings: { orderBy: { boardNumber: "asc" } } },
  });
  const view = await loadPublicResultView(tournamentId, rows);
  const completed = new Set(rounds.filter((r) => r.status === "COMPLETED").map((r) => r.id));
  const place = new Map<string, number>();
  return grouped(rows, (raw) => {
    const { match: tp } = kioskTeamMatch(raw, view);
    const board = (place.get(raw.roundId) ?? 0) + 1;
    place.set(raw.roundId, board);
    const open = tp.boardPairings.filter((b) => b.result === "NOT_PLAYED").length;
    return {
      id: tp.id,
      boardNumber: board,
      result: "NOT_PLAYED",
      koBracketSlot: tp.koBracketSlot,
      koMatchNumber: tp.koMatchNumber,
      gameFormat: tp.gameFormat,
      gameTimeControl: tp.gameTimeControl,
      gameWeight: tp.gameWeight,
      white: side(tp.homeTeam),
      black: side(tp.awayTeam),
      points: {
        white: tp.homeScore,
        black: tp.awayScore,
        open: tp.boardPairings.length > 0 ? open : completed.has(raw.roundId) ? 0 : 1,
      },
    };
  });
}

function grouped<R extends { roundId: string }>(rows: readonly R[], game: (row: R) => MatchViewGame): Map<string, MatchViewGame[]> {
  const byRound = new Map<string, MatchViewGame[]>();
  for (const row of rows) byRound.set(row.roundId, [...(byRound.get(row.roundId) ?? []), game(row)]);
  return byRound;
}
