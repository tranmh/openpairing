/** The projector view's rows from the kiosk's pairings snapshot: one per game, encounter or team match. Pure. */
import type { KioskPairingRowIndividual, KioskPairingRowTeam, KioskPairingsSnapshot } from "@/lib/kiosk/types";

export type ProjectorRow =
  | { kind: "group"; id: string; name: string }
  | { kind: "pairing"; id: string; board: number; white: string; black: string | null; result: string | null };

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

function pairingRow(p: KioskPairingRowIndividual, separator: string): ProjectorRow {
  const result = p.encounterScore ? decimalScore(p.encounterScore, separator) : (RESULT[p.result] ?? null);
  return { kind: "pairing", id: p.id, board: p.boardNumber, white: p.whitePlayer.name, black: p.blackPlayer?.name ?? null, result: p.blackPlayer ? result : null };
}

function teamRow(m: KioskPairingRowTeam, index: number, separator: string): ProjectorRow {
  // No score before the first board is played, and none that waits for approval.
  const started = m.report !== "held" && !m.struck && m.boards.some((b) => b.result !== "NOT_PLAYED" || b.officialResult);
  const points = (n: number) => String(n).replace(".", separator);
  return {
    kind: "pairing",
    id: m.id,
    board: index + 1,
    white: m.homeTeam.name,
    black: m.awayTeam?.name ?? null,
    result: m.awayTeam && started ? `${points(m.homeScore)}:${points(m.awayScore)}` : null,
  };
}

const byesLast = (rows: ProjectorRow[]) => {
  const isBye = (r: ProjectorRow) => r.kind === "pairing" && r.black === null;
  return [...rows.filter((r) => !isBye(r)), ...rows.filter(isBye)];
};

export function projectorRows(snapshot: KioskPairingsSnapshot, separator: string, groupLabel: (name: string) => string): ProjectorRow[] {
  switch (snapshot.variant) {
    case "empty":
      return [];
    case "individual":
      return byesLast(snapshot.pairings.map((p) => pairingRow(p, separator)));
    case "wam":
      return snapshot.groups.flatMap((g) => [
        { kind: "group" as const, id: `group-${g.groupName}`, name: groupLabel(g.groupName) },
        ...byesLast(g.pairings.map((p) => pairingRow(p, separator))),
      ]);
    case "team":
      return byesLast(snapshot.teamPairings.map((m, i) => teamRow(m, i, separator)));
  }
}
