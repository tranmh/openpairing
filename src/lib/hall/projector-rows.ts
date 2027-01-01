/** The projector view's rows from the kiosk's pairings snapshot: one per pairing, match or team match, with the total result alone. Pure. */
import { commonFormat, isStarted, matchRows, teamMatchRows, type MatchRow } from "./match-rows";
import type { KioskPairingRowIndividual, KioskPairingRowTeam, KioskPairingsSnapshot } from "@/lib/kiosk/types";

export type ProjectorRow =
  | { kind: "group"; id: string; name: string }
  | { kind: "pairing"; id: string; board: number; white: string; black: string | null; result: string | null; note?: string };

const RESULT: Record<string, string> = {
  WHITE_WIN: "1:0",
  BLACK_WIN: "0:1",
  DRAW: "½:½",
  WHITE_WIN_FORFEIT: "+:−",
  BLACK_WIN_FORFEIT: "−:+",
  DOUBLE_FORFEIT: "−:−",
  DRAW_FORFEIT: "½:½",
};

/** "1½ : ½" → "1,5:0,5" with the locale's decimal separator. */
export function decimalScore(label: string, separator: string): string {
  return label.replace(/\s/g, "").replace(/(\d*)½/g, (_, whole: string) => `${whole || "0"}${separator}5`);
}

/** The label of a game's own format ("Rapid ×2"); "" = none. */
type FormatLabel = (game: { format?: KioskPairingRowIndividual["format"]; weight?: number }) => string;
const noteOf = (game: Parameters<FormatLabel>[0], label: FormatLabel) => (game.format && label(game) ? { note: label(game) } : {});

const totalText = (total: readonly [number, number], separator: string) => total.map((n) => String(n).replace(".", separator)).join(":");

function pairingRow(p: MatchRow<KioskPairingRowIndividual>, separator: string, label: FormatLabel): ProjectorRow {
  const result = p.total !== undefined ? p.total && totalText(p.total, separator) : p.encounterScore ? decimalScore(p.encounterScore, separator) : (RESULT[p.result] ?? null);
  return { kind: "pairing", id: p.id, board: p.boardNumber, white: p.whitePlayer.name, black: p.blackPlayer?.name ?? null, result: p.blackPlayer ? result : null, ...(p.total === undefined ? noteOf(p, label) : {}) };
}

function teamRow(m: MatchRow<KioskPairingRowTeam>, index: number, separator: string, label: FormatLabel): ProjectorRow {
  // No score before the first board is played, and none that waits for approval.
  const started = m.report !== "held" && !m.struck && (m.total === undefined ? isStarted(m) : m.total !== null);
  return {
    kind: "pairing",
    id: m.id,
    board: index + 1,
    white: m.homeTeam.name,
    black: m.awayTeam?.name ?? null,
    result: m.awayTeam && started ? totalText(m.total ?? [m.homeScore, m.awayScore], separator) : null,
    ...(m.total === undefined ? noteOf(m, label) : {}),
  };
}

const byesLast = (rows: ProjectorRow[]) => {
  const isBye = (r: ProjectorRow) => r.kind === "pairing" && r.black === null;
  return [...rows.filter((r) => !isBye(r)), ...rows.filter(isBye)];
};

export function projectorRows(snapshot: KioskPairingsSnapshot, separator: string, groupLabel: (name: string) => string, label: FormatLabel = () => ""): ProjectorRow[] {
  // One format for the whole round stands in the heading, not in every row.
  const note = commonFormat(snapshot) ? () => "" : label;
  switch (snapshot.variant) {
    case "empty":
      return [];
    case "individual":
      return byesLast(matchRows(snapshot.pairings).map((p) => pairingRow(p, separator, note)));
    case "wam":
      return snapshot.groups.flatMap((g) => [
        { kind: "group" as const, id: `group-${g.groupName}`, name: groupLabel(g.groupName) },
        ...byesLast(matchRows(g.pairings).map((p) => pairingRow(p, separator, note))),
      ]);
    case "team":
      return byesLast(teamMatchRows(snapshot.teamPairings).map((m, i) => teamRow(m, i, separator, note)));
  }
}
