/**
 * A player's card for the arbiter while results come in: who they are, their
 * points and every game so far (docs/plans/knockout-live-tree.md). All
 * formats: single games, the games of an encounter, team boards. The points
 * are the sum of the rows shown, as the tournament scores a result, the round
 * under way included. Reads through `db`.
 */
import type { GameResult, KoTiebreakStage } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { ENCOUNTER_SELECT, encounterConfigOf, encounterConfigOfRound } from "@/lib/encounter/config";
import { parseEncounterResults } from "@/lib/encounter/games";
import { isPairedColour } from "@/lib/encounter/single-games";
import { doubleElimLabels, type DoubleElimLabels } from "@/lib/knockout/round-label";
import { mirrorResultForColorSwap } from "@/lib/pairing/color-swap";
import { boardScoringResult } from "@/lib/pairing/team-score";
import { rowPoints } from "@/lib/tiebreak/round-points";

export interface PlayerCardGame {
  id: string;
  roundNumber: number;
  /** A bracket round (the browser names it). */
  bracket: { koBracketType: string; koRoundIndex: number | null; koTiebreakStage: KoTiebreakStage | null } | null;
  board: number;
  opponent: string | null;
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
  koTotalRounds: number | null;
  /** Double elimination: how its rounds are named. */
  double: DoubleElimLabels | null;
  games: PlayerCardGame[];
}

const ROUND = {
  select: { roundNumber: true, pairingSystem: true, koBracketType: true, koRoundIndex: true, koTiebreakStage: true, stage: { select: { pairingSystem: true } } },
} as const;
const NAME = { select: { name: true } } as const;

/** Null: no such player in this tournament. */
export async function loadPlayerCard(tournamentId: string, playerId: string): Promise<PlayerCard | null> {
  const [player, tournament] = await Promise.all([
    db.player.findFirst({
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
    }),
    db.tournament.findUnique({ where: { id: tournamentId }, select: { type: true, pairingsAccordingTo: true, koTotalRounds: true, koBracketFormat: true, ...ENCOUNTER_SELECT } }),
  ]);
  if (!player || !tournament) return null;
  const mine = { OR: [{ whitePlayerId: playerId }, { blackPlayerId: playerId }] };
  const [pairings, boards] = await Promise.all([
    db.pairing.findMany({ where: { ...mine, round: { tournamentId } }, include: { whitePlayer: NAME, blackPlayer: NAME, round: ROUND } }),
    db.boardPairing.findMany({ where: { ...mine, teamPairing: { round: { tournamentId } } }, include: { whitePlayer: NAME, blackPlayer: NAME, teamPairing: { select: { round: ROUND } } } }),
  ]);

  const settings = { pairingsAccordingTo: tournament.pairingsAccordingTo, encounter: encounterConfigOf(tournament) ?? undefined };
  let points = 0;
  const games: (PlayerCardGame & { n: number })[] = [];
  const bracketOf = (r: (typeof pairings)[number]["round"]) =>
    r.koBracketType ? { koBracketType: r.koBracketType, koRoundIndex: r.koRoundIndex, koTiebreakStage: r.koTiebreakStage } : null;

  for (const p of pairings) {
    const white = p.whitePlayerId === playerId;
    const encounter = encounterConfigOfRound(tournament, { ...p.round, stagePairingSystem: p.round.stage?.pairingSystem }) !== null;
    const own = rowPoints(settings, { encounter }, p, white);
    // A drawn Armageddon is 1 for Black, as the match counts it.
    points += p.round.koTiebreakStage === "ARMAGEDDON" && p.result === "DRAW" && !white ? 1 : own;
    const base = { roundNumber: p.round.roundNumber, bracket: bracketOf(p.round), board: p.boardNumber, opponent: (white ? p.blackPlayer : p.whitePlayer)?.name ?? null };
    const single = p.blackPlayerId === null ? null : parseEncounterResults(p.encounterResults);
    if (single) {
      single.forEach((result, i) => {
        // Stored from the row's white player's side; the colours alternate.
        games.push({ ...base, id: `${p.id}-${i}`, n: i, colour: isPairedColour(i + 1) === white ? "white" : "black", result: fromOwnSide(result, white) });
      });
    } else {
      games.push({ ...base, id: p.id, n: p.koMatchNumber ?? 1, colour: p.blackPlayerId === null ? null : white ? "white" : "black", result: fromOwnSide(p.result, white) });
    }
  }
  for (const b of boards) {
    const white = b.whitePlayerId === playerId;
    const result = boardScoringResult(b);
    points += rowPoints(settings, {}, { ...b, result }, white);
    games.push({
      id: b.id,
      n: 0,
      roundNumber: b.teamPairing.round.roundNumber,
      bracket: bracketOf(b.teamPairing.round),
      board: b.boardNumber,
      opponent: (white ? b.blackPlayer : b.whitePlayer)?.name ?? null,
      colour: white ? "white" : "black",
      result: fromOwnSide(result, white),
    });
  }
  games.sort((x, y) => x.roundNumber - y.roundNumber || x.n - y.n);
  return {
    name: player.name,
    title: player.title,
    club: player.club,
    team: player.teamMember?.team.name ?? null,
    ratingNational: player.ratingNationalAtStart ?? player.ratingNational,
    ratingInternational: player.ratingInternationalAtStart ?? player.ratingInternational,
    points,
    koTotalRounds: tournament.koTotalRounds,
    double: doubleElimLabels(tournament),
    games: games.map(({ n: _n, ...g }) => g),
  };
}

function fromOwnSide(result: GameResult, white: boolean): GameResult {
  return white ? result : mirrorResultForColorSwap(result);
}
