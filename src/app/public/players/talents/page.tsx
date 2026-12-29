import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { queryTalents } from "@/lib/rankings/talent-query";
import { loadVerbandOptions } from "@/lib/rankings/verband-options";
import { talentQuerySchema, type TalentQueryValues } from "@/lib/validations/talent-query";
import { TalentTable } from "@/components/rankings/talent-table";
import { TalentFilterBar } from "@/components/rankings/talent-filter-bar";
import { PublicJsonExportButton } from "@/components/public/public-json-export-button";
import { PublicPrintButton } from "@/components/public/public-print-button";

export const dynamic = "force-dynamic";

/**
 * Talent finder: active youth players ordered by how much their Jahrgang
 * percentile rose over the last 12 months — detects emerging talents without
 * knowing whom to look up. Data comes from the materialized delta columns on
 * RankingEntry (see docs/plans/player-percentiles-over-time.md); players
 * without 12 months of snapshot history simply don't appear yet, which the
 * empty state explains honestly.
 */

interface PageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

async function resolveValues({
  searchParams,
}: PageProps): Promise<TalentQueryValues | null> {
  const sp = await searchParams;
  const single = (v: string | string[] | undefined) =>
    typeof v === "string" ? v : undefined;
  const parsed = talentQuerySchema.safeParse({
    type: single(sp.type),
    window: single(sp.window),
    ageBracket: single(sp.ageBracket),
    state: single(sp.state),
    lv: single(sp.lv),
    bezirk: single(sp.bezirk),
    sex: single(sp.sex),
    page: single(sp.page),
  });
  return parsed.success ? parsed.data : null;
}

export async function generateMetadata(props: PageProps): Promise<Metadata> {
  // 404 from metadata so the response status is a real 404 (see rankings page).
  const values = await resolveValues(props);
  if (!values) notFound();
  const t = await getTranslations("talents");
  return { title: buildPageTitle({ page: t("title") }) };
}

export default async function TalentsPage(props: PageProps) {
  const values = await resolveValues(props);
  if (!values) notFound();

  const t = await getTranslations("talents");
  const tRankings = await getTranslations("rankings");
  const tClubs = await getTranslations("clubs");
  const result = await queryTalents({
    type: values.type,
    window: values.window,
    ageBracket: values.ageBracket,
    state: values.state,
    lv: values.lv,
    bezirk: values.bezirk,
    sex: values.sex,
    page: values.page,
  });
  const verbandOptions = await loadVerbandOptions();

  const pageHref = (page: number) => {
    const params = new URLSearchParams();
    if (values.type !== "DWZ") params.set("type", values.type);
    if (values.window !== "12m") params.set("window", values.window);
    if (values.ageBracket !== "U25") params.set("ageBracket", values.ageBracket);
    if (values.state) params.set("state", values.state);
    if (values.lv) params.set("lv", values.lv);
    if (values.bezirk) params.set("bezirk", values.bezirk);
    if (values.sex) params.set("sex", values.sex);
    if (page > 1) params.set("page", String(page));
    const qs = params.toString();
    return `/public/players/talents${qs ? `?${qs}` : ""}`;
  };

  const exportParams = new URLSearchParams(
    pageHref(result.page).split("?")[1] ?? "",
  );
  const exportHref = `/api/public/players/talents.json?${exportParams.toString()}`;

  return (
    <div style={{ padding: "24px 32px", maxWidth: 1100, margin: "0 auto" }}>
      <h1 className="bg-h1">{t("title")}</h1>
      <p style={{ color: "var(--bg-muted, #666)", marginBottom: 8 }}>
        {t("subtitle")}
      </p>
      <p style={{ marginBottom: 20 }}>
        <Link href="/public/players/talent-index">
          {tRankings("talentIndexLink")}
        </Link>
      </p>
      <p style={{ marginBottom: 20 }}>
        <Link href="/public/clubs/talent-pipeline">{tClubs("pipelineLink")}</Link>
      </p>
      <p style={{ marginBottom: 20 }}>
        <Link href="/public/players/perf-gap">{tRankings("perfGapLink")}</Link>
      </p>
      <p style={{ marginBottom: 20 }}>
        <Link href="/public/players/milestones">{tRankings("milestonesLink")}</Link>
      </p>

      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div
          className="print:hidden"
          style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}
        >
          <PublicJsonExportButton href={exportHref} />
          <PublicPrintButton />
        </div>

        <TalentFilterBar
          values={{
            type: values.type,
            window: values.window,
            ageBracket: values.ageBracket,
            state: values.state ?? "",
            lv: values.lv ?? "",
            bezirk: values.bezirk ?? "",
            sex: values.sex ?? "",
          }}
          verbandOptions={verbandOptions}
        />

        <p aria-live="polite">
          {tRankings("resultCount", { count: result.total })}
        </p>

        {result.total === 0 ? (
          <p style={{ color: "var(--bg-muted, #666)" }}>{t("emptyState")}</p>
        ) : (
          <TalentTable
            rows={result.rows}
            type={values.type}
            window={values.window}
          />
        )}

        {result.capped && (
          <p style={{ color: "var(--bg-muted, #666)" }}>
            {tRankings("cappedNotice", {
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
              <Link href={pageHref(result.page - 1)}>{tRankings("prev")}</Link>
            ) : (
              <span style={{ color: "var(--bg-muted, #999)" }}>
                {tRankings("prev")}
              </span>
            )}
            <span>
              {tRankings("pageOf", {
                page: result.page,
                totalPages: result.totalPages,
              })}
            </span>
            {result.page < result.totalPages ? (
              <Link href={pageHref(result.page + 1)}>{tRankings("next")}</Link>
            ) : (
              <span style={{ color: "var(--bg-muted, #999)" }}>
                {tRankings("next")}
              </span>
            )}
          </div>
        )}

        <p style={{ color: "var(--bg-muted, #666)", fontSize: "0.85em" }}>
          {t("windowNote")}
        </p>
        <p style={{ color: "var(--bg-muted, #666)", fontSize: "0.85em" }}>
          {tRankings("sourceNote")}
        </p>
      </div>
    </div>
  );
}
