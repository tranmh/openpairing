/**
 * The games of a club tournament that count for the club rating
 * (docs/plans/club-rating.md): every game played at the board in a completed
 * round, by the DWZ export's rules (`gamesOfEveryFormat`), each in the list of
 * its own format in a match of several — a Swiss encounter's
 * single games one by one whatever the table scores for them, no forfeits,
 * byes or knockout tiebreak rounds. Pure.
 */
import type { TimeControlType } from "@/generated/prisma/client";
import { gamesOfEveryFormat, type DwzRatedRound } from "@/lib/dwz/rated-games";
import { leagueDay } from "@/lib/league/league-time";
import type { RatedGame, RatedResult } from "./elo";

export interface ClubTournamentInput {
  id: string;
  name: string;
  timeControlType: TimeControlType;
  dateFrom: Date | null;
  dateTo: Date | null;
  roundSchedules: { roundNumber: number; dateTime: Date }[];
  roundsList: (DwzRatedRound & { createdAt: Date })[];
}

const PLAYED: ReadonlySet<string> = new Set<RatedResult>(["WHITE_WIN", "BLACK_WIN", "DRAW"]);

/** When a round was played: its schedule, else the day it was paired within the tournament's dates. */
export function roundDay(t: Pick<ClubTournamentInput, "dateFrom" | "dateTo" | "roundSchedules">, round: { roundNumber: number; createdAt: Date }): string {
  const scheduled = t.roundSchedules.find((s) => s.roundNumber === round.roundNumber);
  if (scheduled) return leagueDay(scheduled.dateTime);
  const paired = leagueDay(round.createdAt);
  if (!t.dateFrom) return paired;
  const from = leagueDay(t.dateFrom);
  const to = t.dateTo ? leagueDay(t.dateTo) : from;
  return paired < from ? from : paired > to ? to : paired;
}

export function tournamentGames(t: ClubTournamentInput, memberOf: ReadonlyMap<string, string>): RatedGame[] {
  const games: RatedGame[] = [];
  let at = 0;
  let seq = 0;
  for (const round of [...t.roundsList].sort((a, b) => a.roundNumber - b.roundNumber)) {
    const day = roundDay(t, round);
    // A later round never sorts before an earlier one of the same day.
    at = Math.max(at, round.createdAt.getTime());
    gamesOfEveryFormat([round]).forEach((game, i) => {
      const whiteId = memberOf.get(game.whitePlayerId);
      const blackId = game.blackPlayerId ? memberOf.get(game.blackPlayerId) : undefined;
      if (!whiteId || !blackId || whiteId === blackId || !PLAYED.has(game.result)) return;
      games.push({
        id: `${t.id}:${round.roundNumber}:${i}`,
        mode: game.format ?? t.timeControlType,
        whiteId,
        blackId,
        result: game.result as RatedResult,
        day,
        at,
        seq: seq++,
        event: t.name,
      });
    });
  }
  return games;
}
