/**
 * The WAM group sheets (`/print/[id]/groups`): one A4 page per group with an
 * empty crosstable to fill in by hand and the games round by round. Before
 * the schedule exists the games are the ones the generator will write
 * (`generateWamPairings` on the same players in the same order).
 */
import type { GameResult } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { getPlayerRating } from "@/lib/pairing/converter";
import type { BracketView } from "@/lib/knockout/match-view";
import { isGroupKnockout } from "./game-form";
import { loadGroupTrees } from "./load-group-trees";
import { groupWamPlayers } from "./group-order";
import { generateWamPairings } from "./pairing";
import { calculateWamStandings, isWamGroupRound } from "./wam-calculator";

export interface GroupSheet {
  label: string;
  players: { id: string; name: string; rating: number; place: number | null }[];
  /** `cells[row][column]`: the row player's results against the column player ("1", "½"), "" open. */
  cells: string[][];
  /** A group that plays a knockout: its tree as it stands, and with no result yet. */
  tree?: { current: BracketView; blank: BracketView };
  rounds: { number: number; games: { id: string; white: string; black: string; result: string | null }[]; byes: string[] }[];
}

const POINTS: Partial<Record<GameResult, [white: string, black: string]>> = {
  WHITE_WIN: ["1", "0"],
  BLACK_WIN: ["0", "1"],
  DRAW: ["½", "½"],
  WHITE_WIN_FORFEIT: ["+", "−"],
  BLACK_WIN_FORFEIT: ["−", "+"],
  DOUBLE_FORFEIT: ["−", "−"],
  DRAW_FORFEIT: ["½", "½"],
};

interface SheetGame {
  round: number;
  white: string;
  black: string | null;
  result: GameResult;
}

/** The sheets from a field and its games. `places`: of finished groups, by player. */
export function buildGroupSheets(
  players: readonly { id: string; name: string; rating: number; group: string | null }[],
  games: readonly SheetGame[],
  places: ReadonlyMap<string, number> = new Map(),
): GroupSheet[] {
  return groupWamPlayers(players).map(({ label, members }) => {
    const index = new Map(members.map((p, i) => [p.id, i]));
    const cells = members.map(() => members.map(() => ""));
    const rounds = new Map<number, GroupSheet["rounds"][number]>();
    let open = 0;
    games.forEach((g, i) => {
      const white = index.get(g.white);
      const black = g.black === null ? undefined : index.get(g.black);
      if (white === undefined || (g.black !== null && black === undefined)) return;
      const round = rounds.get(g.round) ?? { number: g.round, games: [], byes: [] };
      rounds.set(g.round, round);
      if (black === undefined) {
        round.byes.push(members[white].name);
        return;
      }
      const points = POINTS[g.result];
      if (points) {
        cells[white][black] = `${cells[white][black]} ${points[0]}`.trim();
        cells[black][white] = `${cells[black][white]} ${points[1]}`.trim();
      } else open++;
      round.games.push({ id: String(i), white: members[white].name, black: members[black].name, result: points ? points.join(" : ") : null });
    });
    return {
      label,
      players: members.map((p) => ({ id: p.id, name: p.name, rating: p.rating, place: open === 0 ? (places.get(p.id) ?? null) : null })),
      cells,
      rounds: [...rounds.values()].sort((a, b) => a.number - b.number),
    };
  });
}

/** Knockout in groups: the players by seed, the places once the group is finished. */
async function loadTreeSheets(tournamentId: string): Promise<GroupSheet[]> {
  const { trees } = await loadGroupTrees(tournamentId);
  return trees.map(({ label, bracket, blank, places, players }) => ({
    label,
    players: players.map((p) => ({ id: p.id, name: p.name, rating: p.rating, place: places?.find((x) => x.id === p.id)?.from ?? null })),
    cells: [],
    rounds: [],
    tree: { current: bracket, blank },
  }));
}

export async function loadGroupSheets(tournamentId: string): Promise<GroupSheet[]> {
  const form = await db.tournament.findUniqueOrThrow({ where: { id: tournamentId }, select: { type: true, wamGameForm: true } });
  if (isGroupKnockout(form)) return loadTreeSheets(tournamentId);
  const [tournament, players, dbRounds] = await Promise.all([
    db.tournament.findUniqueOrThrow({ where: { id: tournamentId }, select: { sortingDisplay: true } }),
    db.player.findMany({
      where: { tournamentId, group: { not: null } },
      orderBy: [{ startingRank: "asc" }, { id: "asc" }],
      select: { id: true, name: true, group: true, active: true, ratingNational: true, ratingInternational: true },
    }),
    db.round.findMany({
      where: { tournamentId, status: { not: "PENDING" } },
      orderBy: { roundNumber: "asc" },
      select: {
        roundNumber: true,
        wamPhase: true,
        pairingSystem: true,
        stage: { select: { pairingSystem: true } },
        pairings: { orderBy: { boardNumber: "asc" }, select: { whitePlayerId: true, blackPlayerId: true, result: true } },
      },
    }),
  ]);
  const rounds = dbRounds.filter((r) => isWamGroupRound(r));
  const field = players.filter((p) => p.active || rounds.length > 0);
  const games: SheetGame[] =
    rounds.length > 0
      ? rounds.flatMap((r) => r.pairings.map((p) => ({ round: r.roundNumber, white: p.whitePlayerId, black: p.blackPlayerId, result: p.result })))
      : generateWamPairings(
          groupWamPlayers(field)
            .filter((g) => g.members.length > 1)
            .map((g) => ({ id: g.label, name: g.label, members: g.members.map((p, i) => ({ playerId: p.id, positionInGroup: i + 1 })) })),
        ).rounds.flatMap((r) => r.pairings.map((p) => ({ round: r.roundNumber, white: p.whitePlayerId, black: p.blackPlayerId, result: "NOT_PLAYED" as const })));
  const places = new Map(
    rounds.length === 0
      ? []
      : (await calculateWamStandings(tournamentId)).groups.flatMap((g) => g.standings.rows.map((row) => [row.playerId, row.rank] as const)),
  );
  return buildGroupSheets(
    field.map((p) => ({ id: p.id, name: p.name, group: p.group, rating: getPlayerRating(p.ratingNational, p.ratingInternational, tournament.sortingDisplay) })),
    games,
    places,
  );
}
