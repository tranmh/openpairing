import { db } from "@/lib/db";
import { teamOutcome, teamScoringRule } from "@/lib/team/bye-points";
import { pairNotYetMet, type NotYetMetEntrant, type NotYetMetRound } from "@/lib/pairing/not-yet-met";
import type { LineupMember } from "@/lib/pairing/team-board-generator";
import type { RoundGenerationContext } from "./context";

/**
 * The pre-filled round of a round robin continued by hand after a mid-event
 * conversion (docs/plans/arbiter-flexibility.md, Phase 3): Swiss / WAM →
 * round robin, Swiss team → team round robin. The round robin runs in manual
 * mode; a full Berger schedule from round 1 would repeat games already
 * played. A manual round robin that was never converted keeps its empty
 * rounds — "converted" means a round of the tournament was paired by another
 * system (`Round.pairingSystem`).
 *
 * Reads only; the generators write the rows (pairings stay editable).
 */

function isConverted(rounds: { pairingSystem: string | null }[], system: string): boolean {
  return rounds.some((r) => r.pairingSystem !== null && r.pairingSystem !== system);
}

/** One row of a played round: an unplayed game gives no colour; a bye row counts as a bye only when `pairingBye`. */
interface HistoryRow {
  white: string;
  black: string | null;
  /** A game decided without play (forfeit, double forfeit): met, but no colour (FIDE C.04.2 art. 3.4). */
  unplayed?: boolean;
  /**
   * A bye row that bars the next bye (FIDE C.04.1, applied from 1 July 2025):
   * the pairing-allocated bye, or a bye that scored a win's points without
   * playing (a full-point requested bye). Not a half- or zero-point bye the
   * player asked for, nor a late entrant's zero-point bye.
   */
  pairingBye?: boolean;
  /** An unplayed game that scored one side a win (a forfeit win): that side "had" a free round too (C.04.1). */
  unplayedWinner?: "white" | "black";
}

/** Results of a game nobody played: the pair met (a round robin does not replay it), but nobody got a colour. */
const UNPLAYED_RESULTS = new Set(["WHITE_WIN_FORFEIT", "BLACK_WIN_FORFEIT", "DOUBLE_FORFEIT", "DRAW_FORFEIT"]);

/**
 * Colour, bye and opponent history of every entrant, from the rows in round
 * order. A forfeited game counts as met (the pair has its result) but gives
 * no colour (C.04.2 art. 3.4); "had the free round" counts the
 * pairing-allocated bye and every round scored as a win without playing — a
 * full-point bye, a forfeit win (C.04.1: such a participant "shall not
 * receive the pairing allocated bye").
 */
function history(rows: HistoryRow[][]) {
  const stats = new Map<string, { whites: number; blacks: number; lastColor: "W" | "B" | null; colours: ("W" | "B")[]; byes: number }>();
  const at = (id: string) => {
    let s = stats.get(id);
    if (!s) stats.set(id, (s = { whites: 0, blacks: 0, lastColor: null, colours: [], byes: 0 }));
    return s;
  };
  const met: [string, string][] = [];
  for (const round of rows) {
    for (const { white, black, unplayed, pairingBye, unplayedWinner } of round) {
      if (black === null) {
        if (pairingBye) at(white).byes += 1;
        continue;
      }
      met.push([white, black]);
      if (unplayedWinner) at(unplayedWinner === "white" ? white : black).byes += 1;
      if (unplayed) continue;
      at(white).whites += 1;
      at(white).lastColor = "W";
      at(white).colours.push("W");
      at(black).blacks += 1;
      at(black).lastColor = "B";
      at(black).colours.push("B");
    }
  }
  return { met, entrant: (id: string): NotYetMetEntrant => ({ id, ...(stats.get(id) ?? {}) }) };
}

/** Individual round robin: the next round's pairs, or null when the round robin was not converted. */
export async function notYetMetIndividualRound(ctx: RoundGenerationContext): Promise<NotYetMetRound | null> {
  const rounds =
    (await db.round.findMany({
      where: { tournamentId: ctx.id, status: { not: "PENDING" } },
      orderBy: { roundNumber: "asc" },
      select: {
        roundNumber: true,
        pairingSystem: true,
        pairings: { select: { whitePlayerId: true, blackPlayerId: true, result: true } },
      },
    })) ?? [];
  if (!isConverted(rounds, ctx.activeStage.pairingSystem)) return null;
  const players = await db.player.findMany({
    where: { tournamentId: ctx.id, active: true },
    orderBy: { startingRank: "asc" },
    select: { id: true },
  });
  // The pairing-allocated bye is worth what the tournament's bye is worth
  // (`ctx.byeResult`); a full-point bye of any kind scored a win without
  // playing. Both bar the next bye (C.04.1). A half- or zero-point bye the
  // player requested (an ExcludedRound of that round) or a late-entry bye
  // of another value does not.
  const pabResult = ctx.byeResult ?? "BYE";
  const excluded =
    (await db.excludedRound.findMany({
      where: { round: { tournamentId: ctx.id } },
      select: { playerId: true, round: { select: { roundNumber: true } } },
    })) ?? [];
  const requestedIn = (roundNumber: number) =>
    new Set(excluded.filter((x) => x.round.roundNumber === roundNumber).map((x) => x.playerId));
  const { met, entrant } = history(
    rounds.map((r) => {
      const requested = requestedIn(r.roundNumber);
      return (r.pairings ?? []).map((p) => ({
        white: p.whitePlayerId,
        black: p.blackPlayerId,
        unplayed: UNPLAYED_RESULTS.has(p.result),
        pairingBye:
          p.blackPlayerId === null &&
          (p.result === "BYE" || (p.result === pabResult && !requested.has(p.whitePlayerId))),
        unplayedWinner:
          p.result === "WHITE_WIN_FORFEIT" ? ("white" as const) : p.result === "BLACK_WIN_FORFEIT" ? ("black" as const) : undefined,
      }));
    }),
  );
  return pairNotYetMet({ entrants: players.map((p) => entrant(p.id)), met });
}

export interface NotYetMetTeam {
  id: string;
  lineup: LineupMember[];
}

/** Team round robin: the next round's matches (home = white), or null when it was not converted. */
export async function notYetMetTeamRound(
  ctx: RoundGenerationContext,
): Promise<{ round: NotYetMetRound; teams: Map<string, NotYetMetTeam> } | null> {
  const rounds =
    (await db.round.findMany({
      where: { tournamentId: ctx.id, status: { not: "PENDING" } },
      orderBy: { roundNumber: "asc" },
      select: {
        roundNumber: true,
        pairingSystem: true,
        teamPairings: { select: { homeTeamId: true, awayTeamId: true, isForfeit: true, homeScore: true, awayScore: true } },
      },
    })) ?? [];
  if (!isConverted(rounds, ctx.activeStage.pairingSystem)) return null;
  const teams = (
    await db.team.findMany({
      where: { tournamentId: ctx.id, active: true },
      orderBy: { startingRank: "asc" },
      include: {
        members: {
          orderBy: { boardNumber: "asc" },
          include: { player: { select: { id: true, active: true } } },
        },
      },
    })
  ).filter((t) => (t as { active?: boolean }).active !== false);
  const rule = teamScoringRule(ctx.tournament);
  const { met, entrant } = history(
    // A team bye row is the pairing bye (a team's missed round is one too, a
    // zero-point one is no row); a match lost by forfeit gives no home / away.
    rounds.map((r) =>
      (r.teamPairings ?? []).map((tp) => ({
        white: tp.homeTeamId,
        black: tp.awayTeamId,
        unplayed: tp.isForfeit === true,
        pairingBye: tp.awayTeamId === null,
        // Won without play by the division's own outcome rule ("buli":
        // against half the boards; Phase 2b review finding 13).
        unplayedWinner:
          tp.isForfeit === true && tp.awayTeamId !== null
            ? teamOutcome(rule, tp.homeScore, tp.awayScore) === 1
              ? ("white" as const)
              : teamOutcome(rule, tp.awayScore, tp.homeScore) === 1
                ? ("black" as const)
                : undefined
            : undefined,
      })),
    ),
  );
  const byId = new Map<string, NotYetMetTeam>(
    teams.map((t) => [
      t.id,
      {
        id: t.id,
        lineup: t.members.map((m) => ({
          playerId: m.playerId,
          boardNumber: m.boardNumber,
          active: (m.player as { active?: boolean }).active,
        })),
      },
    ]),
  );
  return { round: pairNotYetMet({ entrants: teams.map((t) => entrant(t.id)), met }), teams: byId };
}
