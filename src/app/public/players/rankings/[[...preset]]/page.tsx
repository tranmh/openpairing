import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { queryRankings, type RankingQueryParams } from "@/lib/rankings/ranking-query";
import { loadVerbandOptions } from "@/lib/rankings/verband-options";
import { resolvePreset } from "@/lib/rankings/presets";
import { rankingQuerySchema, type RankingQueryValues } from "@/lib/validations/ranking-query";
import { RankingTable } from "@/components/rankings/ranking-table";
import { RankingFilterBar } from "@/components/rankings/ranking-filter-bar";
import { PublicJsonExportButton } from "@/components/public/public-json-export-button";
import { PublicPrintButton } from "@/components/public/public-print-button";

export const dynamic = "force-dynamic";

/**
 * Browsable ranking directory over the materialized RankingEntry table.
 *
 * Two faces share this route:
 *  - /public/players/rankings           — dynamic page, filters via query params
 *  - /public/players/rankings/<preset>  — canonical SEO landings (bayern, u14,
 *    frauen, fed/ESP, …); unknown paths 404. Only `page` is honoured on
 *    landings — refining any filter navigates to the dynamic page so the
 *    canonical URLs stay pristine.
 */

interface PageProps {
  params: Promise<{ preset?: string[] }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

interface ResolvedView {
  query: RankingQueryParams;
  values: RankingQueryValues;
  titleKey: string;
  titleParam?: string;
}

async function resolveView({ params, searchParams }: PageProps): Promise<ResolvedView | null> {
  const segments = (await params).preset ?? [];
  const sp = await searchParams;
  const single = (v: string | string[] | undefined) =>
    typeof v === "string" ? v : undefined;

  if (segments.length > 0) {
    const preset = resolvePreset(segments);
    if (!preset) return null;
    const parsed = rankingQuerySchema.safeParse({
      ...preset.filters,
      page: single(sp.page),
    });
    if (!parsed.success) return null;
    return {
      values: parsed.data,
      query: toQuery(parsed.data),
      titleKey: preset.titleKey,
      titleParam: preset.titleParam,
    };
  }

  const parsed = rankingQuerySchema.safeParse({
    type: single(sp.type),
    federation: single(sp.federation),
    state: single(sp.state),
    lv: single(sp.lv),
    bezirk: single(sp.bezirk),
    city: single(sp.city),
    club: single(sp.club),
    verein: single(sp.verein),
    ageBracket: single(sp.ageBracket),
    sex: single(sp.sex),
    includeInactive: single(sp.includeInactive),
    page: single(sp.page),
  });
  if (!parsed.success) return null;
  return { values: parsed.data, query: toQuery(parsed.data), titleKey: "default" };
}

function toQuery(values: RankingQueryValues): RankingQueryParams {
  return {
    type: values.type,
    federation: values.federation,
    state: values.state,
    lv: values.lv,
    bezirk: values.bezirk,
    city: values.city,
    clubSlug: values.club,
    clubName: values.verein,
    ageBracket: values.ageBracket,
    sex: values.sex,
    includeInactive: values.includeInactive,
    page: values.page,
  };
}

function viewTitle(
  t: (key: string, values?: Record<string, string>) => string,
  view: ResolvedView,
): string {
  return t(`presets.${view.titleKey}`, { param: view.titleParam ?? "" });
}

export async function generateMetadata(props: PageProps): Promise<Metadata> {
  const view = await resolveView(props);
  // 404 from metadata, not just the page body: metadata resolves before the
  // streamed shell is flushed, so this is what makes the response status a
  // real 404 (a notFound() thrown later in the page arrives after the 200
  // status is already on the wire).
  if (!view) notFound();
  const t = await getTranslations("rankings");
  return { title: buildPageTitle({ page: viewTitle(t, view) }) };
}

export default async function RankingsPage(props: PageProps) {
  const view = await resolveView(props);
  if (!view) notFound();

  const t = await getTranslations("rankings");
  const tExport = await getTranslations("publicExport");
  const result = await queryRankings(view.query);
  const verbandOptions = await loadVerbandOptions();

  const pageHref = (page: number) => {
    const params = new URLSearchParams();
    const v = view.values;
    if (v.type !== "DWZ") params.set("type", v.type);
    if (v.federation) params.set("federation", v.federation);
    if (v.state) params.set("state", v.state);
    if (v.lv) params.set("lv", v.lv);
    if (v.bezirk) params.set("bezirk", v.bezirk);
    if (v.city) params.set("city", v.city);
    if (v.club) params.set("club", v.club);
    if (v.verein) params.set("verein", v.verein);
    if (v.ageBracket) params.set("ageBracket", v.ageBracket);
    if (v.sex) params.set("sex", v.sex);
    if (v.includeInactive) params.set("includeInactive", "true");
    if (page > 1) params.set("page", String(page));
    const qs = params.toString();
    return `/public/players/rankings${qs ? `?${qs}` : ""}`;
  };

  const exportParams = new URLSearchParams(
    pageHref(result.page).split("?")[1] ?? "",
  );
  const exportHref = `/api/public/players/rankings.json?${exportParams.toString()}`;

  // Full-list downloads: the active filters WITHOUT the page param — the
  // export endpoints return the whole filtered list up to their cap.
  const filterQs = new URLSearchParams(pageHref(1).split("?")[1] ?? "").toString();
  const fullJsonHref = `/api/public/players/rankings-export.json${filterQs ? `?${filterQs}` : ""}`;
  const csvHref = `/api/public/players/rankings-export.csv${filterQs ? `?${filterQs}` : ""}`;

  return (
    <div style={{ padding: "24px 32px", maxWidth: 1100, margin: "0 auto" }}>
      <h1 className="bg-h1">{viewTitle(t, view)}</h1>
      <p style={{ color: "var(--bg-muted, #666)", marginBottom: 8 }}>
        {t("subtitle")}
      </p>
      <p style={{ marginBottom: 20, display: "flex", gap: 16, flexWrap: "wrap" }}>
        <Link href="/public/players/talents">{t("talentsLink")}</Link>
        <Link href="/public/players/talent-index">{t("talentIndexLink")}</Link>
      </p>

      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div
          className="print:hidden"
          style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}
        >
          <PublicJsonExportButton href={exportHref} label={tExport("thisView")} />
          <PublicJsonExportButton href={fullJsonHref} />
          <PublicJsonExportButton href={csvHref} label={tExport("exportCsv")} />
          <PublicPrintButton />
        </div>

        <RankingFilterBar
          values={{
            type: view.values.type,
            federation: view.values.federation ?? "",
            state: view.values.state ?? "",
            lv: view.values.lv ?? "",
            bezirk: view.values.bezirk ?? "",
            city: view.values.city ?? "",
            club: view.values.club ?? "",
            verein: view.values.verein ?? "",
            ageBracket: view.values.ageBracket ?? "",
            sex: view.values.sex ?? "",
            includeInactive: view.values.includeInactive,
          }}
          verbandOptions={verbandOptions}
        />

        <p aria-live="polite">{t("resultCount", { count: result.total })}</p>

        <RankingTable
          rows={result.rows}
          type={view.query.type}
          showInactiveTag={view.values.includeInactive}
        />

        {result.capped && (
          <p style={{ color: "var(--bg-muted, #666)" }}>
            {t("cappedNotice", {
              maxRank: result.totalPages * result.pageSize,
            })}
          </p>
        )}

        {result.totalPages > 1 && (
          <div
            className="print:hidden"
            style={{ display: "flex", gap: 12, alignItems: "center" }}
          >
            {result.page > 1 ? (
              <Link href={pageHref(result.page - 1)}>{t("prev")}</Link>
            ) : (
              <span style={{ color: "var(--bg-muted, #999)" }}>{t("prev")}</span>
            )}
            <span>
              {t("pageOf", { page: result.page, totalPages: result.totalPages })}
            </span>
            {result.page < result.totalPages ? (
              <Link href={pageHref(result.page + 1)}>{t("next")}</Link>
            ) : (
              <span style={{ color: "var(--bg-muted, #999)" }}>{t("next")}</span>
            )}
          </div>
        )}

        <p style={{ color: "var(--bg-muted, #666)", fontSize: "0.85em" }}>
          {t("sourceNote")}
        </p>
      </div>
    </div>
  );
}
