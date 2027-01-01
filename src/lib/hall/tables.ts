/**
 * The tables of a round (docs/plans/tournament-day.md): which number stands on
 * a table and who sits there. For the table cards, the hall plan and a
 * player's own board.
 */
import { db } from "@/lib/db";
import { getPairingsSnapshot } from "@/lib/kiosk/snapshots";
import type { KioskPairingsSnapshot } from "@/lib/kiosk/types";
import type { StageRoundLabelData } from "@/lib/stages/round-label";
import { isTeamTournament } from "@/lib/tournament-types";

export interface Seated {
  id: string;
  name: string;
  club: string | null;
}

export interface HallTable {
  /** The number on the table. */
  number: number;
  /** The board as the pairing list names it; the same, unless the boards start again in every match or group. */
  board: number;
  /** The team match or the group. */
  section: string | null;
  /** The games played there (a knockout match: all of them), the first one first. */
  games: string[];
  white: Seated;
  black: Seated;
  /** The first game not decided yet; null: all decided. */
  openGame: string | null;
}

/**
 * Where a board number stands on two tables of one round (team matches,
 * groups), the tables are counted on from section to section.
 */
export function numberTables<T extends { board: number; section: string | null }>(tables: readonly T[], running: boolean): (T & { number: number })[] {
  if (!running && new Set(tables.map((t) => t.board)).size === tables.length) return tables.map((t) => ({ ...t, number: t.board }));
  const highest = new Map<string | null, number>();
  for (const t of tables) highest.set(t.section, Math.max(highest.get(t.section) ?? 0, t.board));
  const before = new Map<string | null, number>();
  let sum = 0;
  for (const [section, boards] of highest) {
    before.set(section, sum);
    sum += boards;
  }
  return tables.map((t) => ({ ...t, number: before.get(t.section)! + t.board }));
}

const PLAYER = { select: { id: true, name: true, club: true } } as const;

export interface HallRound {
  round: number;
  label: StageRoundLabelData | null;
  tables: HallTable[];
}

/** The tables of a round (default: the current one); null: no round is paired. `publicView`: without a lineup that is not public yet. */
export async function loadHallRound(tournamentId: string, round?: number, publicView = false): Promise<HallRound | null> {
  const snapshot: KioskPairingsSnapshot = await getPairingsSnapshot(tournamentId, round, { everyStage: true });
  if (snapshot.variant === "empty") return null;
  const label = snapshot.stageRoundLabel ?? null;
  if (snapshot.variant === "team") {
    const matches = snapshot.teamPairings;
    const boards = await db.boardPairing.findMany({ where: { teamPairingId: { in: matches.map((m) => m.id) } }, orderBy: { boardNumber: "asc" }, include: { whitePlayer: PLAYER, blackPlayer: PLAYER } });
    const rows = matches.flatMap((m, i) =>
      m.awayTeam === null || (publicView && m.lineupsHidden)
        ? []
        : boards
            .filter((b) => b.teamPairingId === m.id)
            .flatMap((b) => {
              const { whitePlayer: white, blackPlayer: black } = b;
              return white && black ? [{ board: b.boardNumber, section: `${i + 1}. ${m.homeTeam.name} – ${m.awayTeam!.name}`, games: [b.id], white, black, openGame: b.result === "NOT_PLAYED" ? b.id : null }] : [];
            }),
    );
    return { round: snapshot.round, label, tables: numberTables(rows, true) };
  }
  const rows = snapshot.variant === "wam" ? snapshot.groups.flatMap((g) => g.pairings.map((p) => ({ ...p, group: g.groupName as string | null }))) : snapshot.pairings.map((p) => ({ ...p, group: null as string | null }));
  const clubs = new Map(
    (await db.player.findMany({ where: { id: { in: rows.flatMap((r) => [r.whitePlayer.id, ...(r.blackPlayer ? [r.blackPlayer.id] : [])]) } }, select: { id: true, club: true } })).map((p) => [p.id, p.club]),
  );
  const seated = (p: { id: string; name: string }): Seated => ({ id: p.id, name: p.name, club: clubs.get(p.id) ?? null });
  const tables = new Map<string, Omit<HallTable, "number">>();
  for (const r of rows) {
    if (!r.blackPlayer) continue;
    const key = [r.group, r.boardNumber, ...[r.whitePlayer.id, r.blackPlayer.id].sort()].join("|");
    const table = tables.get(key) ?? { board: r.boardNumber, section: r.group, games: [], white: seated(r.whitePlayer), black: seated(r.blackPlayer), openGame: null };
    table.games.push(r.id);
    if (table.openGame === null && r.result === "NOT_PLAYED") table.openGame = r.id;
    tables.set(key, table);
  }
  return { round: snapshot.round, label, tables: numberTables([...tables.values()], false) };
}

/** The numbers a round will need before it is paired: every active player or team seated. */
export async function expectedTableCount(tournamentId: string): Promise<number> {
  const t = await db.tournament.findUniqueOrThrow({ where: { id: tournamentId }, select: { type: true, boardCount: true } });
  if (isTeamTournament(t.type)) return Math.floor((await db.team.count({ where: { tournamentId, active: true } })) / 2) * t.boardCount;
  return Math.floor((await db.player.count({ where: { tournamentId, active: true } })) / 2);
}
