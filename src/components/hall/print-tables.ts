/** The printed tables from the loaded data: columns and cells as text. Pure. */
import type { PrintStandings } from "@/lib/hall/load-print";
import { byBoard, byName, type PrintPairingGroup } from "@/lib/hall/print-pairings";
import { formatScore, formatTiebreak } from "@/lib/reports/format";
import type { PrintColumn, PrintTableData } from "./print-sheets";

const score = (n: number | null | undefined) => (n === null || n === undefined ? "" : formatScore(n));

export interface PairingLabels {
  board: string;
  white: string;
  black: string;
  points: string;
  result: string;
  bye: string;
  name: string;
  colour: string;
  opponent: string;
  group: (name: string) => string;
}

export function pairingTables(groups: readonly PrintPairingGroup[], sort: "board" | "name", locale: string, l: PairingLabels): PrintTableData[] {
  const hasPoints = groups.some((g) => g.pairings.some((p) => p.white.points !== null));
  const points: PrintColumn[] = hasPoints ? [{ label: l.points, width: 16, align: "center" }] : [];
  // One line per pairing, however many games it has: board, the box for the (overall) result between the two names.
  if (sort === "name") {
    return [
      {
        title: null,
        columns: [{ label: l.name, bold: true }, ...points, { label: l.board, width: 16, align: "center", bold: true }, { label: l.colour, width: 22 }, { label: l.opponent }, ...points],
        rows: byName(groups, locale).map((p) => {
          const cell = (n: number | null | undefined) => (hasPoints ? [score(n)] : []);
          return p.opponent
            ? [p.name, ...cell(p.points), String(p.board), p.colour === "WHITE" ? l.white : l.black, p.opponent.name, ...cell(p.opponent.points)]
            : [p.name, ...cell(p.points), "–", "–", l.bye, ...cell(null)];
        }),
      },
    ];
  }
  return groups.map((g) => ({
    title: g.name === null ? null : l.group(g.name),
    columns: [{ label: l.board, width: 16, align: "center", bold: true }, { label: l.white }, ...points, { label: l.result, width: 30, align: "center", box: true }, { label: l.black }, ...points],
    rows: byBoard(g.pairings).map((p) => {
      const cell = (n: number | null | undefined) => (hasPoints ? [score(n)] : []);
      return p.black
        ? [String(p.board), p.white.name, ...cell(p.white.points), "", p.black.name, ...cell(p.black.points)]
        : ["–", p.white.name, ...cell(p.white.points), "–", l.bye, ...cell(null)];
    }),
  }));
}

export interface StandingsLabels {
  rank: string;
  name: string;
  club: string;
  elo: string;
  rating: string;
  averageRating: string;
  points: string;
  matchPoints: string;
  gamePoints: string;
  withdrawn: string;
  group: (name: string) => string;
}

export function standingsTables(data: PrintStandings, l: StandingsLabels): PrintTableData[] {
  const hasClub = data.tables.some((t) => t.rows.some((r) => r.club));
  return data.tables.map((t) => {
    const pointLabels = data.kind === "individual" ? [l.points] : data.kind === "team" ? [l.matchPoints, l.gamePoints] : [];
    const hasRating = data.kind !== "rank";
    const ratingLabel = data.kind === "team" ? l.averageRating : data.ratingIsElo ? l.elo : l.rating;
    return {
      title: t.name === null ? null : data.wam ? l.group(t.name) : t.name,
      columns: [
        { label: l.rank, width: 12, align: "center", bold: true },
        { label: l.name, bold: true },
        ...(hasClub ? [{ label: l.club }] : []),
        ...(hasRating ? [{ label: ratingLabel, width: 14, align: "end" as const }] : []),
        ...pointLabels.map((label) => ({ label, width: 15, align: "end" as const, bold: true })),
        ...t.tiebreaks.map((label) => ({ label, width: t.tiebreaks.length > 4 ? 13.5 : 16, align: "end" as const })),
      ],
      rows: t.rows.map((r) => [
        String(r.rank),
        r.withdrawn ? `${r.name} (${l.withdrawn})` : r.name,
        ...(hasClub ? [r.club ?? ""] : []),
        ...(hasRating ? [r.rating ? String(r.rating) : "–"] : []),
        ...r.points.map(score),
        ...r.tiebreaks.map(formatTiebreak),
      ]),
    };
  });
}
