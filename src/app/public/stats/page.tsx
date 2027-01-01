import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { useFormat } from "@/i18n/use-format";
import { z } from "zod";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { getRatingStats, type TopClub } from "@/lib/clubs/rating-stats";
import { loadVerbandOptions } from "@/lib/rankings/verband-options";
import { RatingHistogram } from "@/components/clubs/rating-histogram";
import { StatsFilterBar } from "@/components/rankings/stats-filter-bar";

// Reads the DB in the server component, so render at request time rather than
// prerendering at build (no DB at build time).
export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("pageTitle");
  return { title: buildPageTitle({ page: t("stats") }) };
}

function Stat({ label, value }: { label: string; value: number }) {
  const format = useFormat();
  return (
    <div className="bg-form-card" style={{ margin: 0, padding: 20, minWidth: 160 }}>
      <div style={{ fontSize: "0.8125rem", color: "var(--bg-muted, #666)" }}>{label}</div>
      <div style={{ fontSize: "1.875rem", fontWeight: 700 }}>{format.number(value)}</div>
    </div>
  );
}

function TopClubsTable({ title, clubs }: { title: string; clubs: TopClub[] }) {
  return (
    <div className="bg-form-card" style={{ margin: 0, padding: 16, flex: 1, minWidth: 280 }}>
      <h3 className="bg-h3" style={{ marginTop: 0 }}>{title}</h3>
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <tbody>
          {clubs.map((c) => (
            <tr key={c.slug}>
              <td style={{ padding: "6px 4px", borderBottom: "1px solid var(--border,#eee)" }}>
                <Link href={`/public/clubs/${c.slug}`}>{c.name}</Link>
                {c.city ? <span style={{ color: "var(--bg-muted,#888)" }}> · {c.city}</span> : null}
              </td>
              <td style={{ padding: "6px 4px", textAlign: "right", borderBottom: "1px solid var(--border,#eee)" }}>
                {c.rating}
              </td>
            </tr>
          ))}
          {clubs.length === 0 && (
            <tr>
              <td style={{ padding: "6px 4px", color: "var(--bg-muted,#888)" }}>—</td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

// DSB org codes ("C00", "C03", …); anything malformed is dropped rather than
// erroring — the page then just shows the unfiltered numbers.
const statsFilterSchema = z.object({
  lv: z.string().regex(/^[A-Za-z0-9]{1,8}$/).optional(),
  bezirk: z.string().regex(/^[A-Za-z0-9]{1,8}$/).optional(),
});

export default async function StatsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const t = await getTranslations("stats");
  const sp = await searchParams;
  const single = (v: string | string[] | undefined) =>
    typeof v === "string" ? v : undefined;
  const parsed = statsFilterSchema.safeParse({
    lv: single(sp.lv),
    bezirk: single(sp.bezirk),
  });
  const filter = parsed.success ? parsed.data : {};

  const [stats, verbandOptions] = await Promise.all([
    getRatingStats(filter),
    loadVerbandOptions(),
  ]);

  return (
    <div style={{ padding: "24px 32px", maxWidth: 1100, margin: "0 auto" }}>
      <h1 className="bg-h1">{t("title")}</h1>
      <p style={{ color: "var(--bg-muted, #666)", marginBottom: 20 }}>{t("subtitle")}</p>

      <div style={{ marginBottom: 20 }}>
        <StatsFilterBar
          values={{ lv: filter.lv ?? "", bezirk: filter.bezirk ?? "" }}
          verbandOptions={verbandOptions}
        />
      </div>

      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 28 }}>
        <Stat label={t("clubCount")} value={stats.clubCount} />
        <Stat label={t("dwzPlayers")} value={stats.dwzPlayerCount} />
        <Stat label={t("eloPlayers")} value={stats.eloPlayerCount} />
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: 16, marginBottom: 28 }}>
        <RatingHistogram title={t("dwzDistribution")} bins={stats.dwzHistogram} color="#2563eb" />
        <RatingHistogram title={t("eloDistribution")} bins={stats.eloHistogram} color="#7c3aed" />
      </div>

      <div style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>
        <TopClubsTable title={t("topDwzClubs")} clubs={stats.topDwzClubs} />
        <TopClubsTable title={t("topEloClubs")} clubs={stats.topEloClubs} />
      </div>
    </div>
  );
}
