import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { loadStageLinks } from "@/lib/follow-up/links";

/**
 * Joins the stages of one event, the current one marked. Nothing without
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
  return (
    <div data-testid="stage-bar" className="print:hidden" style={{ background: "var(--bg-bg2)", borderBottom: "1px solid var(--bg-rule)", padding: "8px 32px" }}>
      <nav aria-label={tNav("stages")} className={surface === "public" ? "mx-auto max-w-6xl" : undefined} style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
        <span style={{ fontSize: "0.75rem", color: "var(--bg-muted)" }}>{tNav("stages")}:</span>
        {links.map((link, i) => (
          <span key={link.id} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            {i > 0 && link.depth !== links[i - 1].depth && <span aria-hidden="true" className="rtl:rotate-180">→</span>}
            <Link
              href={surface === "public" ? `/public/tournaments/${link.slug ?? link.id}` : `/tournaments/${link.id}`}
              aria-current={link.id === tournamentId ? "page" : undefined}
              className={link.id === tournamentId ? "bg-chip on" : "bg-chip"}
              style={{ textDecoration: "none", fontSize: "0.8125rem" }}
            >
              {link.name}
            </Link>
          </span>
        ))}
        {waiting && (
          <Link href={`/tournaments/${tournamentId}/stages`} className="bg-btn sm" style={{ marginInlineStart: 8 }}>
            {t("ready")}
          </Link>
        )}
      </nav>
    </div>
  );
}
