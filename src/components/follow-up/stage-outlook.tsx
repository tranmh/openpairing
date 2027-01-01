import { getTranslations } from "next-intl/server";
import { getFormat } from "@/i18n/get-format";
import { BracketTree } from "@/components/knockout/bracket-tree";
import { PageRefresher } from "@/components/public/page-refresher";
import { PublicBracket } from "@/components/public/public-bracket";
import { GroupComparisonTable } from "./group-comparison";
import { loadExpectedField, loadGroupComparisons, loadLiveTable, loadPlaceMarks, type PlaceWay } from "@/lib/follow-up/live";

/** Where a place leads: the stage's name (with its bracket), or out. */
async function Way({ way, provisional }: { way: PlaceWay; provisional: boolean }) {
  const t = await getTranslations("followUp");
  const tk = await getTranslations("knockout");
  const text = way.name === null ? t("eliminated") : [way.name || t("nextStage"), way.bracket && tk(way.bracket === "WINNER" ? "bracketLabel.winners" : "bracketLabel.losers")].filter(Boolean).join(" · ");
  return (
    <span className={`stage-way ${way.name === null ? "out" : "on"}${provisional ? " provisional" : ""}`} data-testid="stage-way" title={provisional ? t("provisional") : undefined}>
      {way.name !== null && <span aria-hidden="true">→ </span>}
      {text}
      {provisional && <span className="sr-only"> ({t("provisional")})</span>}
    </span>
  );
}

/** Beside a name in the stage's own table. Nothing without a further stage. */
export async function StageMark({ tournamentId, entrantId, place, surface }: { surface: "dashboard" | "public"; tournamentId: string; entrantId: string; place: number }) {
  const marks = await loadPlaceMarks(tournamentId, surface === "public");
  return marks && <Way way={marks.of(entrantId, place)} provisional={marks.provisional} />;
}

/** "Best runners-up" on the stage's own table, as things stand. */
export async function GroupComparisons({ tournamentId, surface }: { tournamentId: string; surface: "dashboard" | "public" }) {
  const list = await loadGroupComparisons(tournamentId, surface === "public");
  return (
    <>
      {list.map((c) => (
        <div key={c.rule} style={{ margin: "0 0 20px" }}>
          <GroupComparisonTable comparison={c} groups={c.groups} target={c.target} provisional={c.provisional} />
        </div>
      ))}
    </>
  );
}

/** The table of this moment, results of the round under way included, with the ways into the next stage. */
export async function LiveStageTable({ tournamentId, surface }: { tournamentId: string; surface: "dashboard" | "public" }) {
  const table = await loadLiveTable(tournamentId, surface === "public");
  if (!table) return null;
  // Between two rounds the standings below say the same; the page stays current.
  if (!table.ahead) return <PageRefresher />;
  const t = await getTranslations("followUp");
  const ts = await getTranslations("standings");
  const tc = await getTranslations("common");
  const format = await getFormat();
  const groups = table.groups.length > 0 ? table.groups.map((label, i) => ({ label, i: i as number | null })) : [{ label: null, i: null }];
  return (
    <section data-testid="live-stage-table" className="print:hidden" aria-labelledby="live-stage" style={{ margin: "0 0 20px" }}>
      <PageRefresher />
      <h3 id="live-stage" className="bg-h3" style={{ marginBottom: 4 }}>
        {t("liveTitle")} <span className="bg-tag warn">{t("provisional")}</span>
      </h3>
      <p style={{ fontSize: "0.8125rem", color: "var(--bg-muted)", margin: "0 0 10px" }}>{t("liveHint")}</p>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 320px), 1fr))", gap: 16 }}>
        {groups.map(({ label, i }) => (
          <div key={label ?? "all"} style={{ border: "1px solid var(--bg-rule)", overflow: "auto" }}>
            <table className="bg-table">
              {label !== null && <caption style={{ textAlign: "start", padding: "6px 10px", fontWeight: 600 }}>{/^\d+$/.test(label) ? `${tc("group")} ${label}` : label}</caption>}
              <thead>
                <tr>
                  <th className="rank">{ts("rank")}</th>
                  <th>{tc("name")}</th>
                  <th className="num right">{tc("score")}</th>
                  <th>{t("nextStage")}</th>
                </tr>
              </thead>
              <tbody>
                {table.rows.filter((r) => r.group === i && r.place !== null).map((r) => (
                  <tr key={r.id}>
                    <td className="num">{r.place}</td>
                    <td style={{ fontWeight: 500, overflowWrap: "anywhere" }}>{r.name}</td>
                    <td className="num right">{format.score(r.score ?? 0)}</td>
                    <td>
                      <Way way={r.way} provisional />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
      </div>
    </section>
  );
}

/** A further stage without a round: who would play there now, in its bracket or its groups. */
export async function ExpectedStageField({ tournamentId, surface }: { tournamentId: string; surface: "dashboard" | "public" }) {
  const field = await loadExpectedField(tournamentId, surface === "public");
  if (!field) return null;
  const t = await getTranslations("followUp");
  const tc = await getTranslations("common");
  return (
    <section data-testid="expected-field" aria-label={t("expected")} style={{ marginBottom: 20 }}>
      <PageRefresher />
      <p role="note" style={{ margin: "0 0 12px", padding: "8px 12px", borderInlineStart: "3px solid var(--bg-warn)", background: "var(--bg-bg2)" }}>
        {field.provisional ? (
          <>
            <strong>{t("provisional")}</strong> · {t("expectedHint", { stage: field.source })}
          </>
        ) : (
          t("expectedFixed")
        )}
      </p>
      <div className={field.provisional ? "stage-provisional" : undefined}>
        {field.bracket ? (
          surface === "public" ? (
            <PublicBracket bracket={field.bracket} tournamentId={tournamentId} />
          ) : (
            <BracketTree bracket={field.bracket} tournamentId={tournamentId} />
          )
        ) : (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 240px), 1fr))", gap: 16 }}>
            {field.groups.map((g) => (
              <div key={g.label ?? "all"} className="bg-panel" style={{ padding: "10px 14px" }}>
                <h3 style={{ fontSize: "0.9375rem", fontWeight: 600, margin: "0 0 6px" }}>{g.label === null ? tc("players") : g.label}</h3>
                <ol style={{ margin: 0, paddingInlineStart: 22 }}>
                  {g.names.map((name, i) => (
                    <li key={i} style={{ overflowWrap: "anywhere" }}>{name}</li>
                  ))}
                </ol>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
