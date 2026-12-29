import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { queryPercentileMap } from "@/lib/rankings/percentile-map-query";
import { loadVerbandOptions } from "@/lib/rankings/verband-options";
import {
  percentileMapQuerySchema,
  type PercentileMapQueryValues,
} from "@/lib/validations/percentile-map-query";
import { PercentileMapFilterBar } from "@/components/rankings/percentile-map-filter-bar";
import { PercentileMapChart } from "@/components/rankings/percentile-map-chart";
import { PublicJsonExportButton } from "@/components/public/public-json-export-button";
import { PublicPrintButton } from "@/components/public/public-print-button";

export const dynamic = "force-dynamic";

/**
 * Percentile map: for each age (birth-year cohort) of active rated players, the
 * rating value at p5/p10/p25/p50/p75/p90/p95 — a fan chart showing "how good is
 * good, at each age?". Computed on demand with percentile_cont over
 * RankingEntry (see src/lib/rankings/percentile-map-query.ts); cohorts below
 * MIN_COHORT_SIZE are excluded and the count surfaced (no silent truncation).
 */

interface PageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

async function resolveValues({
  searchParams,
}: PageProps): Promise<PercentileMapQueryValues | null> {
  const sp = await searchParams;
  const single = (v: string | string[] | undefined) =>
    typeof v === "string" ? v : undefined;
  const parsed = percentileMapQuerySchema.safeParse({
    type: single(sp.type),
    state: single(sp.state),
    lv: single(sp.lv),
    bezirk: single(sp.bezirk),
    sex: single(sp.sex),
  });
  return parsed.success ? parsed.data : null;
}

export async function generateMetadata(props: PageProps): Promise<Metadata> {
  // 404 from metadata so the response status is a real 404 (see rankings page).
  const values = await resolveValues(props);
  if (!values) notFound();
  const t = await getTranslations("percentileMap");
  return { title: buildPageTitle({ page: t("title") }) };
}

export default async function PercentileMapPage(props: PageProps) {
  const values = await resolveValues(props);
  if (!values) notFound();

  const t = await getTranslations("percentileMap");
  const tRankings = await getTranslations("rankings");
  const result = await queryPercentileMap({
    type: values.type,
    state: values.state,
    lv: values.lv,
    bezirk: values.bezirk,
    sex: values.sex,
  });
  const verbandOptions = await loadVerbandOptions();

  const params = new URLSearchParams();
  if (values.type !== "DWZ") params.set("type", values.type);
  if (values.state) params.set("state", values.state);
  if (values.lv) params.set("lv", values.lv);
  if (values.bezirk) params.set("bezirk", values.bezirk);
  if (values.sex) params.set("sex", values.sex);
  const qs = params.toString();
  const exportHref = `/api/public/players/percentile-map.json${qs ? `?${qs}` : ""}`;

  return (
    <div style={{ padding: "24px 32px", maxWidth: 1100, margin: "0 auto" }}>
      <h1 className="bg-h1">{t("title")}</h1>
      <p style={{ color: "var(--bg-muted, #666)", marginBottom: 8 }}>
        {t("subtitle")}
      </p>
      {/* Method stated inline so the bands are not mistaken for a forecast. */}
      <p
        style={{
          color: "var(--bg-muted, #666)",
          fontSize: "0.9em",
          marginBottom: 20,
        }}
      >
        {t("method")}
      </p>
      <p style={{ marginBottom: 20, display: "flex", gap: 16, flexWrap: "wrap" }}>
        <Link href="/public/players/rankings">{tRankings("backToRankings")}</Link>
        <Link href="/public/players/talent-index">
          {tRankings("talentIndexLink")}
        </Link>
      </p>

      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div
          className="print:hidden"
          style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}
        >
          <PublicJsonExportButton href={exportHref} />
          <PublicPrintButton />
        </div>

        <PercentileMapFilterBar
          values={{
            type: values.type,
            state: values.state ?? "",
            lv: values.lv ?? "",
            bezirk: values.bezirk ?? "",
            sex: values.sex ?? "",
          }}
          verbandOptions={verbandOptions}
        />

        <p aria-live="polite">
          {t("playersIncluded", {
            players: result.totalPlayers,
            cohorts: result.rows.length,
          })}
        </p>

        {result.rows.length === 0 ? (
          <p style={{ color: "var(--bg-muted, #666)" }}>{t("emptyState")}</p>
        ) : (
          <PercentileMapChart rows={result.rows} type={values.type} />
        )}

        {result.droppedCohorts > 0 && (
          <p style={{ color: "var(--bg-muted, #666)" }}>
            {t("droppedNotice", { count: result.droppedCohorts })}
          </p>
        )}

        <p style={{ color: "var(--bg-muted, #666)", fontSize: "0.85em" }}>
          {tRankings("sourceNote")}
        </p>
      </div>
    </div>
  );
}
