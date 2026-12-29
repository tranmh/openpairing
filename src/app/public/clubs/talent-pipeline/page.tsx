import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { buildPageTitle } from "@/lib/metadata/page-title";
import {
  MIN_PIPELINE_YOUTH_COUNT,
  queryTalentPipeline,
} from "@/lib/clubs/talent-pipeline-query";
import { loadVerbandOptions } from "@/lib/rankings/verband-options";
import {
  clubTalentPipelineQuerySchema,
  type ClubTalentPipelineQueryValues,
} from "@/lib/validations/club-talent-pipeline-query";
import { TalentPipelineTable } from "@/components/clubs/talent-pipeline-table";
import { TalentPipelineFilterBar } from "@/components/clubs/talent-pipeline-filter-bar";
import { PublicJsonExportButton } from "@/components/public/public-json-export-button";
import { PublicPrintButton } from "@/components/public/public-print-button";

export const dynamic = "force-dynamic";

/**
 * Nachwuchsschmiede-Index: clubs ranked by how well they develop youth (median
 * 12-month percentile movement of their U25 members), not by top-board
 * strength. Reads the materialized talent aggregates on `Club` (recomputed with
 * every ranking refresh). Before the first refresh the aggregates are empty and
 * the page shows an honest "arrives with the next refresh" empty state.
 */

interface PageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

async function resolveValues({
  searchParams,
}: PageProps): Promise<ClubTalentPipelineQueryValues | null> {
  const sp = await searchParams;
  const single = (v: string | string[] | undefined) =>
    typeof v === "string" ? v : undefined;
  const parsed = clubTalentPipelineQuerySchema.safeParse({
    sort: single(sp.sort),
    state: single(sp.state),
    lv: single(sp.lv),
    bezirk: single(sp.bezirk),
    q: single(sp.q),
    page: single(sp.page),
  });
  return parsed.success ? parsed.data : null;
}

export async function generateMetadata(props: PageProps): Promise<Metadata> {
  // 404 from metadata so the response status is a real 404 (see talents page).
  const values = await resolveValues(props);
  if (!values) notFound();
  const t = await getTranslations("pageTitle");
  return { title: buildPageTitle({ page: t("clubTalentPipeline") }) };
}

export default async function ClubTalentPipelinePage(props: PageProps) {
  const values = await resolveValues(props);
  if (!values) notFound();

  const t = await getTranslations("clubs");
  const tRankings = await getTranslations("rankings");

  const result = await queryTalentPipeline({
    sort: values.sort,
    state: values.state ?? "",
    lv: values.lv ?? "",
    bezirk: values.bezirk ?? "",
    q: values.q ?? "",
    page: values.page,
  });
  const verbandOptions = await loadVerbandOptions();

  // Distinguish "no club matches these filters" from "the aggregates haven't
  // been computed yet" (minutes after deploy, before the first refresh).
  const everComputed =
    result.total > 0 ||
    (await db.club.count({ where: { talentComputedAt: { not: null } } })) > 0;

  const pageHref = (page: number) => {
    const params = new URLSearchParams();
    if (values.sort !== "youthDelta_desc") params.set("sort", values.sort);
    if (values.state) params.set("state", values.state);
    if (values.lv) params.set("lv", values.lv);
    if (values.bezirk) params.set("bezirk", values.bezirk);
    if (values.q) params.set("q", values.q);
    if (page > 1) params.set("page", String(page));
    const qs = params.toString();
    return `/public/clubs/talent-pipeline${qs ? `?${qs}` : ""}`;
  };

  const exportParams = new URLSearchParams(pageHref(1).split("?")[1] ?? "");
  const exportHref = `/api/public/clubs/talent-pipeline.json?${exportParams.toString()}`;

  const startRank = (result.page - 1) * result.pageSize + 1;

  return (
    <div style={{ padding: "24px 32px", maxWidth: 1100, margin: "0 auto" }}>
      <h1 className="bg-h1">{t("pipelineTitle")}</h1>
      <p style={{ color: "var(--bg-muted, #666)", marginBottom: 8 }}>
        {t("pipelineSubtitle")}
      </p>
      <p style={{ marginBottom: 20 }}>
        <Link href="/public/clubs">{t("directoryTitle")}</Link>
      </p>

      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div
          className="print:hidden"
          style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}
        >
          <PublicJsonExportButton href={exportHref} />
          <PublicPrintButton />
        </div>

        <TalentPipelineFilterBar
          values={{
            sort: values.sort,
            state: values.state ?? "",
            lv: values.lv ?? "",
            bezirk: values.bezirk ?? "",
            q: values.q ?? "",
          }}
          verbandOptions={verbandOptions}
        />

        <p aria-live="polite">{t("resultCount", { count: result.total })}</p>

        {result.total === 0 ? (
          <p style={{ color: "var(--bg-muted, #666)" }}>
            {everComputed ? t("pipelineNoResults") : t("pipelineEmptyState")}
          </p>
        ) : (
          <TalentPipelineTable rows={result.rows} startRank={startRank} />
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
          {t("pipelineThresholdNote", { min: MIN_PIPELINE_YOUTH_COUNT })}
        </p>
        <p style={{ color: "var(--bg-muted, #666)", fontSize: "0.85em" }}>
          {tRankings("sourceNote")}
        </p>
      </div>
    </div>
  );
}
