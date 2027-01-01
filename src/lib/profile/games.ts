/**
 * The games of a profile with their moves (docs/plans/one-tournament-stages-weights-profile.md, 5.2):
 * broadcast and online games that are over and have an official result, and
 * the score sheets a player confirmed. Whose games: the rows of
 * `findPlayersForProfileKey` in its public view, so the visibility setting
 * and drafts are respected as everywhere on the profile.
 */
import type { KoTiebreakStage, TimeControlType } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { encounterGameFormats } from "@/lib/encounter/games";
import { withoutHeldBoards } from "@/lib/league/held-results";
import { loadPublishedGames } from "@/lib/score-sheets/store";
import { findPlayersForProfileKey, stageOf } from "./aggregate";

export interface ProfileGame {
  id: string;
  /** The whole tournament, not the stage. */
  tournament: { id: string; name: string; date: Date | null };
  round: number;
  white: string;
  black: string;
  colour: "white" | "black";
  opponent: string;
  format: TimeControlType;
  result: string;
  pgn: string;
}

const TAG: Record<string, string> = { WHITE_WIN: "1-0", BLACK_WIN: "0-1", DRAW: "1/2-1/2" };
const ROUND = { select: { roundNumber: true, tournamentId: true, koTiebreakStage: true } } as const;
const PLAYERS = { whitePlayer: { select: { id: true, name: true } }, blackPlayer: { select: { id: true, name: true } } } as const;

/** Newest first. */
export async function loadProfileGames(profileKey: string): Promise<ProfileGame[]> {
  const players = await findPlayersForProfileKey(profileKey, { publicView: true });
  if (players.length === 0) return [];
  const own = new Set(players.map((p) => p.id));
  const tournaments = new Map(players.map((p) => [p.tournamentId, p.tournament]));
  const wholes = new Map(
    [...tournaments.values()].map((t) => {
      const stage = stageOf(t);
      return [t.id, { id: stage?.mainId ?? t.id, name: stage?.name ?? t.name, date: stage?.date ?? t.dateFrom }] as const;
    }),
  );
  const ids = [...own];
  const seat = { OR: [{ whitePlayerId: { in: ids } }, { blackPlayerId: { in: ids } }] };
  const MATCH = { select: { gameFormat: true, reportStatus: true, round: ROUND } } as const;
  const [broadcast, sheets, standard] = await Promise.all([
    db.broadcastGame.findMany({
      where: { status: "FINISHED", moveCount: { gt: 0 }, OR: [{ pairing: seat }, { boardPairing: seat }] },
      select: { id: true, pgn: true, resultTag: true, pairing: { select: { id: true, result: true, gameFormat: true, round: ROUND, ...PLAYERS } }, boardPairing: { select: { id: true, result: true, teamPairing: MATCH, ...PLAYERS } } },
    }),
    db.scoreSheet.findMany({ where: { tournamentId: { in: [...tournaments.keys()] }, publishedAt: { not: null } }, distinct: ["tournamentId"], select: { tournamentId: true } }),
    db.tournament.findMany({ where: { id: { in: [...tournaments.keys()] } }, select: { id: true, timeControlType: true } }),
  ]);
  const formatOf = (tournamentId: string, own: TimeControlType | null | undefined, tiebreak: KoTiebreakStage | null): TimeControlType =>
    own ?? (tiebreak === "RAPID" ? "RAPID" : tiebreak ? "BLITZ" : (standard.find((t) => t.id === tournamentId)?.timeControlType ?? "STANDARD"));
  type Person = { id: string; name: string };
  const side = (white: Person, black: Person) => (own.has(white.id) ? { colour: "white" as const, opponent: black.name } : { colour: "black" as const, opponent: white.name });

  const games: ProfileGame[] = [];
  const recorded = new Set<string>();
  for (const g of broadcast) {
    const board = g.boardPairing;
    const row = g.pairing ?? board;
    const round = g.pairing?.round ?? board?.teamPairing.round;
    const tag = row && TAG[row.result];
    if (!row || !round || !tag || !row.whitePlayer || !row.blackPlayer) continue;
    // A captain's result the director holds back is no confirmed one.
    if (board && withoutHeldBoards([board], (b) => b.teamPairing.reportStatus, { publicView: true, releaseResults: tournaments.get(round.tournamentId)?.leagueReleaseResults !== false }).length === 0) continue;
    const whole = wholes.get(round.tournamentId);
    if (!whole) continue;
    recorded.add(row.id);
    const format = formatOf(round.tournamentId, g.pairing?.gameFormat ?? board?.teamPairing.gameFormat, round.koTiebreakStage);
    games.push({ id: g.id, tournament: whole, round: round.roundNumber, white: row.whitePlayer.name, black: row.blackPlayer.name, ...side(row.whitePlayer, row.blackPlayer), format, result: tag, pgn: g.pgn });
  }

  for (const { tournamentId } of sheets) {
    const mine = (await loadPublishedGames(tournamentId)).filter((g) => g.official && (own.has(g.whiteId) || own.has(g.blackId)) && !recorded.has(g.gameId));
    if (mine.length === 0) continue;
    const gameIds = { id: { in: mine.map((g) => g.gameId) } };
    const [pairings, boards] = await Promise.all([
      db.pairing.findMany({ where: gameIds, select: { id: true, gameFormat: true, encounterResults: true, round: ROUND } }),
      db.boardPairing.findMany({ where: gameIds, select: { id: true, teamPairing: MATCH } }),
    ]);
    for (const g of mine) {
      const pairing = pairings.find((p) => p.id === g.gameId);
      const match = boards.find((b) => b.id === g.gameId)?.teamPairing;
      const single = pairing && g.no ? encounterGameFormats(pairing.encounterResults)[g.no - 1]?.gameFormat : null;
      games.push({
        id: g.id,
        tournament: wholes.get(tournamentId)!,
        round: g.round,
        white: g.white,
        black: g.black,
        ...side({ id: g.whiteId, name: g.white }, { id: g.blackId, name: g.black }),
        format: formatOf(tournamentId, single ?? pairing?.gameFormat ?? match?.gameFormat, (pairing ?? match)?.round.koTiebreakStage ?? null),
        result: g.official!,
        pgn: g.pgn,
      });
    }
  }
  return games.sort((a, b) => (b.tournament.date?.getTime() ?? 0) - (a.tournament.date?.getTime() ?? 0) || a.tournament.id.localeCompare(b.tournament.id) || b.round - a.round);
}
