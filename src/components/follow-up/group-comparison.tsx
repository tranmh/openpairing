import { useTranslations } from "next-intl";
import type { GroupComparison } from "@/lib/follow-up/compare";
import { tiebreakName } from "@/lib/tiebreak/label-key";
import { useFormat } from "@/i18n/use-format";
import { ComparisonTitle } from "./comparison-title";

/** "Best runners-up": the entrants of several groups in one table, with who goes on as things stand. */
export function GroupComparisonTable({
  comparison: c,
  groups,
  target,
  provisional,
  open = false,
  onDraw,
}: {
  comparison: Omit<GroupComparison, "targetId">;
  groups: readonly string[];
  /** Where the best go; null: out. */
  target: string | null;
  provisional: boolean;
  /** Level at the cut and not decided yet. */
  open?: boolean;
  /** Draws lots among the level ones. */
  onDraw?: () => void;
}) {
  const t = useTranslations("followUp");
  const ts = useTranslations("standings");
  const tc = useTranslations("common");
  const tt = useTranslations("tiebreak");
  const format = useFormat();
  if (c.rows.length === 0) return null;
  const name = (type: string) => tiebreakName({ type, abbreviation: type }, (key) => tt(`labels.${key}`));
  const undecided = c.rows.some((r) => r.tied);
  return (
    <section data-testid="group-comparison" className="bg-panel" style={{ padding: "14px 16px" }}>
      <h3 className="bg-h3" style={{ margin: "0 0 4px" }}>
        <ComparisonTitle from={c.from} to={c.to} /> {provisional && <span className="bg-tag warn">{t("provisional")}</span>}
      </h3>
      <p style={{ fontSize: "0.8125rem", color: "var(--bg-muted)", margin: "0 0 10px" }}>{t("comparisonHint", { count: c.best })}</p>
      <div style={{ overflowX: "auto", border: "1px solid var(--bg-rule)" }}>
        <table className="bg-table">
          <thead>
            <tr>
              <th className="rank">{ts("rank")}</th>
              <th>{tc("name")}</th>
              <th>{tc("group")}</th>
              <th className="num right">{t("pointsOfPossible")}</th>
              <th className="num right">%</th>
              {c.counted.map((type) => (
                <th key={type} className="num right">{name(type)}</th>
              ))}
              <th>{t("nextStage")}</th>
            </tr>
          </thead>
          <tbody>
            {c.rows.map((r, i) => (
              <tr key={r.id} style={i === c.best ? { borderTop: "2px solid var(--bg-ink)" } : undefined}>
                <td className="num">{i + 1}</td>
                <td style={{ fontWeight: 500, overflowWrap: "anywhere" }}>{r.name}</td>
                <td>{r.group === null ? "" : groups[r.group]}</td>
                <td className="num right">{format.score(r.points)} / {format.score(r.possible)}</td>
                <td className="num right">{r.possible > 0 ? format.number((r.points / r.possible) * 100, { maximumFractionDigits: 1 }) : "–"}</td>
                {r.tiebreaks.map((tb) => (
                  <td key={tb.type} className="num right">{format.number(tb.value, { maximumFractionDigits: 2 })}</td>
                ))}
                <td>
                  {r.tied ? (
                    <span className="bg-tag warn">{t("tied")}</span>
                  ) : (
                    <span className={`stage-way ${r.in ? "on" : "out"}${provisional ? " provisional" : ""}`}>{r.in ? `→ ${target || t("nextStage")}` : "–"}</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {c.skipped.length > 0 && (
        <p role="note" data-testid="comparison-skipped" style={{ fontSize: "0.8125rem", margin: "8px 0 0", borderInlineStart: "3px solid var(--bg-warn)", padding: "4px 10px" }}>
          {t("notComparable", { tiebreaks: c.skipped.map(name).join(", ") })}
        </p>
      )}
      {undecided && !provisional && open && (
        <div role="status" style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center", marginTop: 8, fontSize: "0.8125rem" }}>
          <span style={{ flex: "1 1 260px" }}>{t("drawHint")}</span>
          {onDraw && (
            <button type="button" className="bg-btn sm" onClick={onDraw}>{t("drawLots")}</button>
          )}
        </div>
      )}
    </section>
  );
}
