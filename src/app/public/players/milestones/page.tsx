import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { queryMilestoneRecords } from "@/lib/rankings/milestone-query";
import { loadVerbandOptions } from "@/lib/rankings/verband-options";
import {
  milestoneQuerySchema,
  type MilestoneQueryValues,
} from "@/lib/validations/milestone-query";
import { MilestoneTable } from "@/components/rankings/milestone-table";
import { MilestoneFilterBar } from "@/components/rankings/milestone-filter-bar";
import { PublicJsonExportButton } from "@/components/public/public-json-export-button";
import { PublicPrintButton } from "@/components/public/public-print-button";

export const dynamic = "force-dynamic";

/**
 * Milestone record boards ("Jüngste, die je 1800 DWZ erreichten"): the youngest
 * players who first crossed a rating threshold, youngest first. Data comes from
 * the append-only MilestoneCrossing table (see docs/plans/rankings-milestone-
 * records.md). History capture began 2026-07, so the uncensored pool starts
 * near-empty and fills organically as juniors cross thresholds going forward —
 * the empty state + "recorded since July 2026" note explain this honestly.
 */

interface PageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

async function resolveValues({
  searchParams,
}: PageProps): Promise<MilestoneQueryValues | null> {
  const sp = await searchParams;
  const single = (v: string | string[] | undefined) =>
    typeof v === "string" ? v : undefined;
  const parsed = milestoneQuerySchema.safeParse({
    type: single(sp.type),
    threshold: single(sp.threshold),
    sex: single(sp.sex),
    state: single(sp.state),
    lv: single(sp.lv),
    bezirk: single(sp.bezirk),
    includeCensored: single(sp.includeCensored),
    page: single(sp.page),
  });
  return parsed.success ? parsed.data : null;
}

export async function generateMetadata(props: PageProps): Promise<Metadata> {
  // 404 from metadata so the response status is a real 404 (see rankings page).
  const values = await resolveValues(props);
  if (!values) notFound();
  const t = await getTranslations("milestones");
  return {
    title: buildPageTitle({
      page: t("title", { threshold: values.threshold }),
    }),
  };
}

export default async function MilestonesPage(props: PageProps) {
  const values = await resolveValues(props);
  if (!values) notFound();

  const t = await getTranslations("milestones");
  const tRankings = await getTranslations("rankings");
  const result = await queryMilestoneRecords({
    type: values.type,
    threshold: values.threshold,
    sex: values.sex,
    state: values.state,
    lv: values.lv,
    bezirk: values.bezirk,
    includeCensored: values.includeCensored,
    page: values.page,
  });
  const verbandOptions = await loadVerbandOptions();

  const pageHref = (page: number) => {
    const params = new URLSearchParams();
    if (values.type !== "DWZ") params.set("type", values.type);
    if (values.threshold !== 1800) params.set("threshold", String(values.threshold));
    if (values.sex) params.set("sex", values.sex);
    if (values.state) params.set("state", values.state);
    if (values.lv) params.set("lv", values.lv);
    if (values.bezirk) params.set("bezirk", values.bezirk);
    if (values.includeCensored) params.set("includeCensored", "true");
    if (page > 1) params.set("page", String(page));
    const qs = params.toString();
    return `/public/players/milestones${qs ? `?${qs}` : ""}`;
  };

  const exportParams = new URLSearchParams(
    pageHref(result.page).split("?")[1] ?? "",
  );
  const exportHref = `/api/public/players/milestones.json?${exportParams.toString()}`;

  return (
    <div style={{ padding: "24px 32px", maxWidth: 1100, margin: "0 auto" }}>
      <h1 className="bg-h1">{t("title", { threshold: values.threshold })}</h1>
      <p style={{ color: "var(--bg-muted, #666)", marginBottom: 8 }}>
        {t("subtitle")}
      </p>
      <p style={{ marginBottom: 20 }}>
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

        <MilestoneFilterBar
          values={{
            type: values.type,
            threshold: String(values.threshold),
            sex: values.sex ?? "",
            state: values.state ?? "",
            lv: values.lv ?? "",
            bezirk: values.bezirk ?? "",
            includeCensored: values.includeCensored,
          }}
          verbandOptions={verbandOptions}
        />

        <p aria-live="polite">
          {tRankings("resultCount", { count: result.total })}
        </p>

        {result.total === 0 ? (
          <p style={{ color: "var(--bg-muted, #666)" }}>{t("emptyState")}</p>
        ) : (
          <MilestoneTable rows={result.rows} />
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
          {t("trackedSinceNote")}
        </p>
        <p style={{ color: "var(--bg-muted, #666)", fontSize: "0.85em" }}>
          {tRankings("sourceNote")}
        </p>
      </div>
    </div>
  );
}
