import { useTranslations } from "next-intl";
import type { MatchCell, MatchView } from "@/lib/knockout/match-view";
import { useGameFormat } from "@/components/match-format/game-format";
import { useHalves } from "./points";

/**
 * One knockout match as a table: a row per player, a column per game, the
 * total. A game's field is white or black like the player's pieces, the
 * result green (won), red (lost) or grey (drawn). No hooks but the texts, so
 * the public page draws it on the server and the director's view in the
 * browser, from the same `MatchView`.
 */
export function MatchTable({ match, totals = true }: { match: MatchView; totals?: boolean }) {
  const t = useTranslations("knockout");
  const tp = useTranslations("pairing");
  const tk = useTranslations("kiosk");
  const tr = useTranslations("reports");
  const ts = useTranslations("standings");
  const halves = useHalves();
  const formatOf = useGameFormat();
  const heads = columnHeads(match.cells);
  const rows = [
    { side: match.a, points: (c: MatchCell) => c.a, white: (c: MatchCell) => c.aIsWhite, total: match.totalA },
    { side: match.b, points: (c: MatchCell) => c.b, white: (c: MatchCell) => !c.aIsWhite, total: match.totalB },
  ];
  return (
    <div style={{ overflowX: "auto" }}>
      <table className="ko-match-table">
        <caption className="sr-only">{`${match.a?.name ?? "–"} – ${match.b?.name ?? "–"}`}</caption>
        <thead>
          <tr>
            <th scope="col" className="name">{tk("name")}</th>
            {heads.map((h, i) => (
              <th key={match.cells[i].pairingId} scope="col" title={formatOf(match.cells[i], true) || undefined}>
                {headText(h, t)}
                {match.cells[i].format && <small className="ko-format">{formatOf(match.cells[i])}</small>}
              </th>
            ))}
            {totals && <th scope="col">{ts("overall")}</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, r) => (
            <tr key={row.side?.id ?? r}>
              <th scope="row" className={match.winnerId !== null && row.side?.id === match.winnerId ? "name won" : "name"}>
                {row.side?.name ?? "–"}
              </th>
              {match.cells.map((cell) => {
                const pts = row.points(cell);
                const colour = row.white(cell);
                return (
                  <td key={cell.pairingId} className={`game ${colour ? "white" : "black"} ${outcome(pts)}`}>
                    <span aria-hidden="true">
                      {halves(pts)}
                      {cell.forfeit && <sup>{t("table.forfeitMark")}</sup>}
                    </span>
                    <span className="sr-only">
                      {`${halves(pts) || tr("progressKoOpen")} (${colour ? tp("white") : tp("black")}${cell.forfeit ? `, ${tk("forfeit")}` : ""})`}
                    </span>
                  </td>
                );
              })}
              {totals && <td className="total">{halves(row.total)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The heading of a game's column: its number, or its tiebreak stage. */
export function headText({ stage, n }: { stage: MatchCell["stage"]; n: number }, t: ReturnType<typeof useTranslations<"knockout">>): string {
  if (stage === null) return String(n);
  return stage === "ARMAGEDDON" ? t("tiebreakStageSuffix.armageddon") : t(stage === "RAPID" ? "table.rapid" : "table.blitz", { n });
}

export function outcome(points: number | null): string {
  if (points === null) return "open";
  // A team match's board points have no single colour of their own.
  return points === 1 ? "win" : points === 0 ? "loss" : points === 0.5 ? "draw" : "";
}

/** 1, 2, 3 … for the regular games, then per tiebreak stage from 1 again. */
export function columnHeads(cells: readonly Pick<MatchCell, "stage">[]): { stage: MatchCell["stage"]; n: number }[] {
  const seen = new Map<string, number>();
  return cells.map(({ stage }) => {
    const n = (seen.get(stage ?? "") ?? 0) + 1;
    seen.set(stage ?? "", n);
    return { stage, n };
  });
}
