import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { PageRefresher } from "@/components/public/page-refresher";
import { getFormat } from "@/i18n/get-format";
import { loadFinalTable } from "@/lib/follow-up/final-table";
import { loadStageLinks, publicStagePath } from "@/lib/follow-up/links";

/** Everybody of a tournament in several stages in one table. */
export async function FinalTable({ tournamentId, surface }: { tournamentId: string; surface: "dashboard" | "public" }) {
  const table = await loadFinalTable(tournamentId, surface === "public");
  if (!table) return null;
  const links = await loadStageLinks(tournamentId, surface === "public");
  const t = await getTranslations("followUp");
  const ts = await getTranslations("standings");
  const tc = await getTranslations("common");
  const tNav = await getTranslations("tournamentNav");
  const format = await getFormat();
  const base = (id: string) => (surface === "public" ? publicStagePath(links.find((l) => l.id === id)!) : `/tournaments/${id}`);
  const first = links[0].id;
  return (
    <section aria-labelledby="final-table" data-testid="final-table">
      {table.provisional && <PageRefresher />}
      <h2 id="final-table" className="bg-h2" style={{ marginBottom: 4 }}>
        {t("finalTable")} {table.provisional && <span className="bg-tag warn">{t("provisional")}</span>}
      </h2>
      <p style={{ fontSize: "0.8125rem", color: "var(--bg-muted)", margin: "0 0 12px", maxWidth: 720 }}>{t("finalTableHint")}</p>
      <div style={{ border: "1px solid var(--bg-rule)", overflow: "auto" }}>
        <table className="bg-table">
          <thead>
            <tr>
              <th className="rank">{ts("rank")}</th>
              <th>{tc("name")}</th>
              <th>{tNav("stages")}</th>
              <th className="num right">{t("pointsThere")}</th>
            </tr>
          </thead>
          <tbody>
            {table.rows.map((r) => (
              <tr key={`${r.stageId}/${r.entrantId}`}>
                <td className="num">{r.place}</td>
                <td style={{ fontWeight: 500, overflowWrap: "anywhere" }}>
                  {surface === "public" && !table.team ? <Link href={`${base(r.stageId)}/players/${r.entrantId}`}>{r.name}</Link> : r.name}
                </td>
                <td>
                  <Link href={base(r.stageId)}>{r.stageId === first ? t("firstStage") : r.stageName}</Link>
                </td>
                <td className="num right">{r.score ? format.score(r.score) : "–"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
