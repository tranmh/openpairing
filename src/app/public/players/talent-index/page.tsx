import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { queryTalentIndex } from "@/lib/rankings/age-adjusted-query";
import { loadVerbandOptions } from "@/lib/rankings/verband-options";
import {
  ageAdjustedQuerySchema,
  type AgeAdjustedQueryValues,
} from "@/lib/validations/age-adjusted-query";
import { TalentIndexTable } from "@/components/rankings/talent-index-table";
import { TalentIndexFilterBar } from "@/components/rankings/talent-index-filter-bar";
import { PublicJsonExportButton } from "@/components/public/public-json-export-button";
import { PublicPrintButton } from "@/components/public/public-print-button";

export const dynamic = "force-dynamic";

/**
 * Age-adjusted rating: active rated players of ALL ages, ranked by their
 * age-cohort standing (the bracket percentile — spread-normalized so juniors
 * aren't buried under elite adults). Each row also shows the signed
 * age-adjusted score (rating − same-birth-year cohort median). Data comes from
 * the materialized columns on RankingEntry (see src/lib/rankings/
 * age-adjusted.ts). The formula is stated inline and as a column tooltip.
 */

interface PageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

async function resolveValues({
  searchParams,
}: PageProps): Promise<AgeAdjustedQueryValues | null> {
  const sp = await searchParams;
  const single = (v: string | string[] | undefined) =>
    typeof v === "string" ? v : undefined;
  const parsed = ageAdjustedQuerySchema.safeParse({
    type: single(sp.type),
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
  const t = await getTranslations("talentIndex");
  return { title: buildPageTitle({ page: t("title") }) };
}

export default async function TalentIndexPage(props: PageProps) {
  const values = await resolveValues(props);
  if (!values) notFound();

  const t = await getTranslations("talentIndex");
  const tRankings = await getTranslations("rankings");
  const result = await queryTalentIndex({
    type: values.type,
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
    if (values.ageBracket) params.set("ageBracket", values.ageBracket);
    if (values.state) params.set("state", values.state);
    if (values.lv) params.set("lv", values.lv);
    if (values.bezirk) params.set("bezirk", values.bezirk);
    if (values.sex) params.set("sex", values.sex);
    if (page > 1) params.set("page", String(page));
    const qs = params.toString();
    return `/public/players/talent-index${qs ? `?${qs}` : ""}`;
  };

  const exportParams = new URLSearchParams(
    pageHref(result.page).split("?")[1] ?? "",
  );
  const exportHref = `/api/public/players/talent-index.json?${exportParams.toString()}`;

  return (
    <div style={{ padding: "24px 32px", maxWidth: 1100, margin: "0 auto" }}>
      <h1 className="bg-h1">{t("title")}</h1>
      <p style={{ color: "var(--bg-muted, #666)", marginBottom: 8 }}>
        {t("subtitle")}
      </p>
      {/* Formula stated inline so everyone understands what the score means. */}
      <p
        style={{
          color: "var(--bg-muted, #666)",
          fontSize: "0.9em",
          marginBottom: 20,
        }}
      >
        {t("formula")}
      </p>
      <p style={{ marginBottom: 20, display: "flex", gap: 16, flexWrap: "wrap" }}>
        <Link href="/public/players/rankings">{tRankings("backToRankings")}</Link>
        <Link href="/public/players/talents">{tRankings("talentsLink")}</Link>
      </p>

      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div
          className="print:hidden"
          style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}
        >
          <PublicJsonExportButton href={exportHref} />
          <PublicPrintButton />
        </div>

        <TalentIndexFilterBar
          values={{
            type: values.type,
            ageBracket: values.ageBracket ?? "",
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
          <TalentIndexTable rows={result.rows} />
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
          {tRankings("sourceNote")}
        </p>
      </div>
    </div>
  );
}
