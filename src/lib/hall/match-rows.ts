/**
 * A match of several games as one line (the printed pairing list and the
 * projector): its first game's row with the total so far. The table slips
 * keep a line per game. Pure.
 */
import type { KioskPairingRowIndividual, KioskPairingRowTeam, KioskPairingsSnapshot } from "@/lib/kiosk/types";
import { roundPoints } from "@/lib/match-format/sections";

/** The points of a game for White and Black; null = not played. */
const POINTS: Record<string, [number, number]> = {
  WHITE_WIN: [1, 0],
  BLACK_WIN: [0, 1],
  DRAW: [0.5, 0.5],
  WHITE_WIN_FORFEIT: [1, 0],
  BLACK_WIN_FORFEIT: [0, 1],
  DOUBLE_FORFEIT: [0, 0],
  DRAW_FORFEIT: [0.5, 0.5],
};

/** `total`: for the side named first; null = no game played yet, absent = a pairing of one game. */
export type MatchRow<R> = R & { total?: [number, number] | null };

function collapse<R extends { match?: string }>(rows: readonly R[], pointsOf: (row: R) => [number, number] | null, leads: (first: R, row: R) => boolean): MatchRow<R>[] {
  const out: MatchRow<R>[] = [];
  const matches = new Map<string, MatchRow<R>>();
  for (const row of rows) {
    const first = row.match === undefined ? undefined : matches.get(row.match);
    const points = row.match === undefined ? null : pointsOf(row);
    if (first) {
      if (points) {
        const [a, b] = leads(first, row) ? points : [points[1], points[0]];
        first.total = [roundPoints((first.total?.[0] ?? 0) + a), roundPoints((first.total?.[1] ?? 0) + b)];
      }
      continue;
    }
    const copy: MatchRow<R> = row.match === undefined ? row : { ...row, total: points };
    if (row.match !== undefined) matches.set(row.match, copy);
    out.push(copy);
  }
  return out;
}

const weighted = (points: [number, number] | undefined, weight = 1): [number, number] | null => (points ? [points[0] * weight, points[1] * weight] : null);

/** One row per match; the rows come in the order of the games. */
export const matchRows = (rows: readonly KioskPairingRowIndividual[]): MatchRow<KioskPairingRowIndividual>[] =>
  collapse(rows, (r) => weighted(POINTS[r.result], r.weight), (first, r) => r.whitePlayer.id === first.whitePlayer.id);

export const isStarted = (m: KioskPairingRowTeam) => m.boards.some((b) => b.result !== "NOT_PLAYED" || b.officialResult);

export const teamMatchRows = (rows: readonly KioskPairingRowTeam[]): MatchRow<KioskPairingRowTeam>[] =>
  collapse(rows, (m) => (isStarted(m) ? weighted([m.homeScore, m.awayScore], m.weight) : null), (first, m) => m.homeTeam.id === first.homeTeam.id);

/** The format all games of the round have; null = none named, or several. */
export function commonFormat(snapshot: KioskPairingsSnapshot): Pick<KioskPairingRowIndividual, "format" | "weight"> | null {
  const rows = snapshot.variant === "individual" ? snapshot.pairings : snapshot.variant === "wam" ? snapshot.groups.flatMap((g) => g.pairings) : snapshot.variant === "team" ? snapshot.teamPairings : [];
  const [first] = rows;
  return first?.format && rows.every((r) => r.format === first.format && r.weight === first.weight) ? { format: first.format, weight: first.weight } : null;
}
