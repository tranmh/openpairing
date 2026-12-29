import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations, getFormatter } from "next-intl/server";
import { buildPageTitle } from "@/lib/metadata/page-title";
import {
  loadMovers,
  MOVER_DIRECTIONS,
  MOVER_WINDOWS,
  MOVERS_DEFAULT_LIMIT,
  MOVERS_DEFAULT_WINDOW,
  type MoverDirection,
  type MoverWindowDays,
} from "@/lib/rankings/movers";
import { RANKING_TYPES, type RankingType } from "@/lib/rankings/ranking-types";
import {
  moversQuerySchema,
  type MoversQueryValues,
} from "@/lib/validations/movers-query";
import { MoverTable } from "@/components/rankings/mover-table";
import { PublicJsonExportButton } from "@/components/public/public-json-export-button";
import { PublicPrintButton } from "@/components/public/public-print-button";

/**
 * Biggest movers: who gained (Aufsteiger) or lost (Absteiger) the most rating
 * points in the last 30 / 90 / 365 days, straight from the RatingHistorySnapshot
 * change-log. With the DWZ sync running daily this is the freshest board on the
 * site — hence the ▲/▼ delta as the visual anchor.
 *
 * Filters are plain GET links (no client component): three closed option sets,
 * so a server-rendered link group beats a JS select and keeps every view
 * shareable and crawlable. `force-dynamic` mirrors the sibling boards
 * (talents / perf-gap / milestones); the query is a single bounded statement, so
 * per-request cost is fine — see the perf notes in src/lib/rankings/movers.ts.
 */

export const dynamic = "force-dynamic";

interface PageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

async function resolveValues({
  searchParams,
}: PageProps): Promise<MoversQueryValues | null> {
  const sp = await searchParams;
  const single = (v: string | string[] | undefined) =>
    typeof v === "string" ? v : undefined;
  const parsed = moversQuerySchema.safeParse({
    type: single(sp.type),
    window: single(sp.window),
    direction: single(sp.direction),
    limit: single(sp.limit),
  });
  return parsed.success ? parsed.data : null;
}

export async function generateMetadata(props: PageProps): Promise<Metadata> {
  // 404 from metadata so the response status is a real 404 (see rankings page).
  const values = await resolveValues(props);
  if (!values) notFound();
  const t = await getTranslations("movers");
  return {
    title: buildPageTitle({ page: t("title") }),
    description: t("subtitle"),
  };
}

function moversHref(values: {
  type: RankingType;
  window: MoverWindowDays;
  direction: MoverDirection;
  limit: number;
}): string {
  const params = new URLSearchParams();
  if (values.type !== "DWZ") params.set("type", values.type);
  if (values.window !== MOVERS_DEFAULT_WINDOW) {
    params.set("window", String(values.window));
  }
  if (values.direction !== "up") params.set("direction", values.direction);
  if (values.limit !== MOVERS_DEFAULT_LIMIT) {
    params.set("limit", String(values.limit));
  }
  const qs = params.toString();
  return `/public/players/movers${qs ? `?${qs}` : ""}`;
}

export default async function MoversPage(props: PageProps) {
  const values = await resolveValues(props);
  if (!values) notFound();

  const t = await getTranslations("movers");
  const tRankings = await getTranslations("rankings");
  const format = await getFormatter();

  const result = await loadMovers({
    type: values.type,
    windowDays: values.window,
    direction: values.direction,
    limit: values.limit,
  });

  // Same params as the page (defaults omitted) — the export button mirrors the
  // current view.
  const query = moversHref(values).split("?")[1] ?? "";
  const exportHref = `/api/public/players/movers.json${query ? `?${query}` : ""}`;

  /** One filter row: label + the option links, current option marked. */
  const filterRow = (
    label: string,
    options: { key: string; text: string; href: string; active: boolean }[],
  ) => (
    <div
      key={label}
      style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "baseline" }}
    >
      <span style={{ color: "var(--bg-muted, #666)", minWidth: 120 }}>
        {label}
      </span>
      {options.map((o) =>
        o.active ? (
          <strong key={o.key} aria-current="true">
            {o.text}
          </strong>
        ) : (
          <Link key={o.key} href={o.href}>
            {o.text}
          </Link>
        ),
      )}
    </div>
  );

  return (
    <div style={{ padding: "24px 32px", maxWidth: 1100, margin: "0 auto" }}>
      <h1 className="bg-h1">{t("title")}</h1>
      <p style={{ color: "var(--bg-muted, #666)", marginBottom: 8 }}>
        {t("subtitle")}
      </p>
      <p style={{ marginBottom: 20 }}>
        <Link href="/public/players/rankings">{tRankings("entryLink")}</Link>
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

        <div
          className="print:hidden"
          style={{ display: "flex", flexDirection: "column", gap: 8 }}
        >
          {filterRow(
            tRankings("filterType"),
            RANKING_TYPES.map((type) => ({
              key: type,
              text: tRankings(`type_${type}`),
              href: moversHref({ ...values, type }),
              active: values.type === type,
            })),
          )}
          {filterRow(
            tRankings("filterWindow"),
            MOVER_WINDOWS.map((window) => ({
              key: String(window),
              text: t(`window_${window}`),
              href: moversHref({ ...values, window }),
              active: values.window === window,
            })),
          )}
          {filterRow(
            t("filterDirection"),
            MOVER_DIRECTIONS.map((direction) => ({
              key: direction,
              text: t(`direction_${direction}`),
              href: moversHref({ ...values, direction }),
              active: values.direction === direction,
            })),
          )}
        </div>

        <p aria-live="polite">
          {tRankings("resultCount", { count: result.rows.length })}
        </p>

        {result.rows.length === 0 ? (
          <p style={{ color: "var(--bg-muted, #666)" }}>{t("emptyState")}</p>
        ) : (
          <MoverTable rows={result.rows} />
        )}

        <p style={{ color: "var(--bg-muted, #666)", fontSize: "0.85em" }}>
          {t("windowNote", {
            days: result.windowDays,
            since: format.dateTime(result.windowStart, {
              year: "numeric",
              month: "2-digit",
              day: "2-digit",
            }),
            limit: result.limit,
          })}
        </p>
        <p style={{ color: "var(--bg-muted, #666)", fontSize: "0.85em" }}>
          {tRankings("sourceNote")}
        </p>
      </div>
    </div>
  );
}
