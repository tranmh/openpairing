/**
 * A player's card behind every name: who they are, their points and figures
 * and every game so far (docs/plans/knockout-live-tree.md,
 * live-preview-group-knockout-slips-stats.md, 5), over all stages of the event. All
 * formats: single games, the games of an encounter, team boards. The points
 * are the sum of the rows shown, as the tournament scores a result, the round
 * under way included. Reads through `db`.
 */
import { roundWeight } from "@/lib/round-phases/phases";
import type { GameResult, KoTiebreakStage, TimeControlType } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { ENCOUNTER_SELECT, encounterConfigOf, encounterConfigOfRound } from "@/lib/encounter/config";
import { encounterGameFormats, parseEncounterResults } from "@/lib/encounter/games";
import { isPairedColour } from "@/lib/encounter/single-games";
import { roundPoints, weightOf } from "@/lib/match-format/sections";
import { doubleElimLabels, type DoubleElimLabels } from "@/lib/knockout/round-label";
import { mirrorResultForColorSwap } from "@/lib/pairing/color-swap";
import { boardScoringResult } from "@/lib/pairing/team-score";
import { effectiveRating } from "@/lib/pairing/rating-snapshot";
import { rowPoints } from "@/lib/tiebreak/round-points";
import { loadPlayerStages, type PlayerStage } from "@/lib/follow-up/player-stages";
import { publicBoardsOf } from "@/lib/league/held-results";
import { lineupNamesPublicFor } from "@/lib/league/public-lineup-players";
import { summaryOf, type PlayerSummary } from "./player-summary";

export interface PlayerCardGame {
  id: string;
  roundNumber: number;
  /** A bracket round (the browser names it). */
  bracket: { koBracketType: string; koRoundIndex: number | null; koTiebreakStage: KoTiebreakStage | null; koTotalRounds: number | null; double: DoubleElimLabels | null } | null;
  /** The stage it was played in; null in a tournament of one stage. */
  stage: string | null;
  board: number;
  opponent: string | null;
  /** The opponent's rating at the start, as the tournament sorts by it; null = none. */
  opponentRating: number | null;
  /** Its own format in a match of several (docs/plans/match-formats.md), else the tournament's; null for a bye. */
  format: TimeControlType | null;
  /** The factor its points count with; absent = 1. */
  weight?: number;
  /** Null for a bye. */
  colour: "white" | "black" | null;
  /** The result from the player's side: "WHITE_WIN" = won. */
  result: GameResult;
}

export interface PlayerCard {
  name: string;
  title: string | null;
  club: string | null;
  team: string | null;
  ratingNational: number;
  ratingInternational: number;
  points: number;
  summary: PlayerSummary;
  games: PlayerCardGame[];
}

const ROUND = {
  select: { roundNumber: true, pairingSystem: true, koBracketType: true, koRoundIndex: true, koTiebreakStage: true, stage: { select: { pairingSystem: true, name: true } } },
} as const;
const NAME = { select: { name: true } } as const;

const OPPONENT = { select: { id: true, name: true, ratingNational: true, ratingInternational: true, ratingNationalAtStart: true, ratingInternationalAtStart: true } } as const;

/**
 * Null: no such player in this tournament. `publicView`: published stages
 * only, no result the director holds back and no lineup not public yet.
 */
export async function loadPlayerCard(tournamentId: string, playerId: string, { publicView = false } = {}): Promise<PlayerCard | null> {
  const player = await db.player.findFirst({
    where: { id: playerId, tournamentId },
    select: {
      name: true,
      title: true,
      club: true,
      ratingNational: true,
      ratingInternational: true,
      ratingNationalAtStart: true,
      ratingInternationalAtStart: true,
      teamMember: { select: { team: NAME } },
    },
  });
  if (!player) return null;
  const stages = await Promise.all((await loadPlayerStages(tournamentId, playerId, publicView)).map((s) => loadStageGames(s, publicView)));
  const games = stages.flatMap((s) => s.games);
  return {
    name: player.name,
    title: player.title,
    club: player.club,
    team: player.teamMember?.team.name ?? null,
    ratingNational: player.ratingNationalAtStart ?? player.ratingNational,
    ratingInternational: player.ratingInternationalAtStart ?? player.ratingInternational,
    points: stages.reduce((sum, s) => sum + s.points, 0),
    summary: summaryOf(games),
    games,
  };
}

/** The games and points of one tournament. */
async function loadStageGames({ tournamentId, playerId, name }: PlayerStage, publicView: boolean): Promise<{ points: number; games: PlayerCardGame[] }> {
  const mine = { OR: [{ whitePlayerId: playerId }, { blackPlayerId: playerId }] };
  const ofRound = { tournamentId, ...(publicView ? { status: { not: "PENDING" as const } } : {}) };
  const [tournament, pairings, allBoards] = await Promise.all([
    db.tournament.findUniqueOrThrow({
      where: { id: tournamentId },
      select: {
        id: true,
        type: true,
        timeControlType: true,
        pairingsAccordingTo: true,
        sortingDisplay: true,
        koTotalRounds: true,
        koBracketFormat: true,
        leagueLineups: true,
        leagueReleaseLineups: true,
        ...ENCOUNTER_SELECT,
        roundPhases: true,
        _count: { select: { stages: true } },
      },
    }),
    db.pairing.findMany({ where: { ...mine, round: ofRound }, include: { whitePlayer: OPPONENT, blackPlayer: OPPONENT, round: ROUND } }),
    db.boardPairing.findMany({
      where: { ...mine, teamPairing: { round: ofRound } },
      include: { whitePlayer: OPPONENT, blackPlayer: OPPONENT, teamPairing: { select: { awayTeamId: true, gameFormat: true, gameWeight: true, reportStatus: true, boardPairings: { select: { result: true } }, round: ROUND } } },
    }),
  ]);
  const boards = publicView
    ? (await publicBoardsOf(tournamentId, allBoards, (b) => b.teamPairing.reportStatus)).filter((b) => lineupNamesPublicFor(tournament, b.teamPairing, false))
    : allBoards;

  const settings = { pairingsAccordingTo: tournament.pairingsAccordingTo, encounter: encounterConfigOf(tournament) ?? undefined };
  const double = doubleElimLabels(tournament);
  let points = 0;
  const games: (PlayerCardGame & { n: number })[] = [];
  type Round = (typeof pairings)[number]["round"];
  type Opponent = (typeof pairings)[number]["blackPlayer"];
  const roundOf = (r: Round) => ({
    roundNumber: r.roundNumber,
    bracket: r.koBracketType ? { koBracketType: r.koBracketType, koRoundIndex: r.koRoundIndex, koTiebreakStage: r.koTiebreakStage, koTotalRounds: tournament.koTotalRounds, double } : null,
    stage: [name, tournament._count.stages > 1 ? r.stage?.name : null].filter(Boolean).join(" – ") || null,
  });
  const opponentOf = (o: Opponent) => ({ opponent: o?.name ?? null, opponentRating: (o && effectiveRating(o, tournament.sortingDisplay)) || null });

  const matchOf = (p: (typeof pairings)[number]) => [p.round.koBracketType, p.round.koRoundIndex, ...[p.whitePlayerId, p.blackPlayerId].sort()].join(" ");
  const sectioned = new Set(pairings.filter((p) => p.gameFormat).map(matchOf));

  for (const p of pairings) {
    const white = p.whitePlayerId === playerId;
    const encounter = encounterConfigOfRound(tournament, { ...p.round, stagePairingSystem: p.round.stage?.pairingSystem }) !== null;
    const section = roundWeight(tournament, { ...p.round, stagePairingSystem: p.round.stage?.pairingSystem });
    const own = rowPoints(settings, { encounter, ...section }, p, white);
    const armageddon = p.round.koTiebreakStage === "ARMAGEDDON";
    // A drawn Armageddon is 1 for Black, as the match counts it. A match of
    // sections leaves it out of the score: it only names the winner.
    if (!armageddon) points += own * weightOf(p);
    else if (!sectioned.has(matchOf(p))) points += p.result === "DRAW" && !white ? 1 : own;
    const format = (row: { gameFormat?: TimeControlType | null; gameWeight?: number | null }) => ({
      format: p.blackPlayerId === null ? null : (row.gameFormat ?? (p.round.koTiebreakStage === "RAPID" ? "RAPID" : p.round.koTiebreakStage ? "BLITZ" : tournament.timeControlType)),
      ...(weightOf(row) * (section.weight ?? 1) === 1 ? {} : { weight: weightOf(row) * (section.weight ?? 1) }),
    });
    const base = { ...roundOf(p.round), board: p.boardNumber, ...opponentOf(white ? p.blackPlayer : p.whitePlayer) };
    const single = p.blackPlayerId === null ? null : parseEncounterResults(p.encounterResults);
    if (single) {
      const formats = encounterGameFormats(p.encounterResults);
      single.forEach((result, i) => {
        // Stored from the row's white player's side; the colours alternate.
        games.push({ ...base, ...format(formats[i] ?? {}), id: `${p.id}-${i}`, n: i, colour: isPairedColour(i + 1) === white ? "white" : "black", result: fromOwnSide(result, white) });
      });
    } else {
      games.push({ ...base, ...format(p), id: p.id, n: p.koMatchNumber ?? 1, colour: p.blackPlayerId === null ? null : white ? "white" : "black", result: fromOwnSide(p.result, white) });
    }
  }
  for (const b of boards) {
    const white = b.whitePlayerId === playerId;
    const result = boardScoringResult(b);
    points += rowPoints(settings, {}, { ...b, result }, white) * weightOf(b.teamPairing);
    games.push({ ...roundOf(b.teamPairing.round), format: b.teamPairing.gameFormat ?? tournament.timeControlType, id: b.id, n: 0, board: b.boardNumber, ...opponentOf(white ? b.blackPlayer : b.whitePlayer), colour: white ? "white" : "black", result: fromOwnSide(result, white) });
  }
  games.sort((x, y) => x.roundNumber - y.roundNumber || x.n - y.n);
  return { points: roundPoints(points), games: games.map(({ n: _n, ...g }) => g) };
}

function fromOwnSide(result: GameResult, white: boolean): GameResult {
  return white ? result : mirrorResultForColorSwap(result);
}
