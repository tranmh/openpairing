import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { loadStageLinks, publicStagePath } from "@/lib/follow-up/links";
import { StageTab } from "./stage-tab";

/**
 * The tabs of a tournament in several stages, the current one marked, and its final table. Nothing without
 * further stages. `surface` "public" lists published stages only. On the
 * dashboard a finished stage whose next stage is still empty says so.
 */
export async function StageBar({ tournamentId, surface, remind = false }: { tournamentId: string; surface: "dashboard" | "public"; remind?: boolean }) {
  const links = await loadStageLinks(tournamentId, surface === "public");
  if (links.length < 2) return null;
  const t = await getTranslations("followUp");
  const tNav = await getTranslations("tournamentNav");
  const waiting =
    remind &&
    (await db.tournamentFollowUp.count({
      where: { sourceId: tournamentId, filledAt: null, source: { status: "COMPLETED" }, target: { roundsList: { none: {} } } },
    })) > 0;
  const first = surface === "public" ? publicStagePath(links[0]) : `/tournaments/${links[0].id}`;
  return (
    <div data-testid="stage-bar" className="print:hidden" style={{ background: "var(--bg-bg2)", borderBottom: "1px solid var(--bg-rule)", padding: "8px 32px" }}>
      <nav aria-label={tNav("stages")} className={surface === "public" ? "mx-auto max-w-6xl" : undefined} style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
        <span style={{ fontSize: "0.75rem", color: "var(--bg-muted)" }}>{tNav("stages")}:</span>
        {links.map((link, i) => (
          <span key={link.id} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            {i > 0 && link.depth !== links[i - 1].depth && <span aria-hidden="true" className="rtl:rotate-180">→</span>}
            <StageTab
              href={surface === "public" ? publicStagePath(link) : `/tournaments/${link.id}`}
              current={link.id === tournamentId}
              finalTable={`${first}/final-table`}
            >
              {link.depth === 0 ? t("firstStage") : link.name}
              {link.status === "IN_PROGRESS" && <span style={{ marginInlineStart: 6, opacity: 0.75 }}>· {t("running")}</span>}
            </StageTab>
          </span>
        ))}
        <span aria-hidden="true" style={{ color: "var(--bg-muted)" }}>|</span>
        <StageTab href={`${first}/final-table`} current finalTable={`${first}/final-table`}>
          {t("finalTable")}
        </StageTab>
        {waiting && (
          <Link href={`/tournaments/${tournamentId}/stages`} className="bg-btn sm" style={{ marginInlineStart: 8 }}>
            {t("ready")}
          </Link>
        )}
      </nav>
    </div>
  );
}
