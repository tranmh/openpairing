import Link from "next/link";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { auth } from "@/lib/auth";
import { canManageTournaments } from "@/lib/auth-helpers";
import { PageHeader } from "@/components/board-grid/page-header";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { listLeagueClubs } from "@/lib/league/club-store";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("league");
  return { title: buildPageTitle({ page: t("clubs.title") }) };
}

function parsePage(raw: string | string[] | undefined): number {
  if (typeof raw !== "string") return 1;
  const n = parseInt(raw, 10);
  return Number.isFinite(n) && n >= 1 && n <= 10_000 ? n : 1;
}

/**
 * The league club directory (team leagues, docs/plans/team-leagues.md,
 * Phase 2): every organizer's clubs, searchable, paginated (the pool grows
 * with every season). Manage tier only.
 */
export default async function LeagueClubsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await auth();
  if (!session?.user) redirect("/login");
  const role = (session.user as { role?: string }).role ?? "";
  if (!canManageTournaments(role)) redirect("/tournaments");

  const t = await getTranslations("league");
  const tp = await getTranslations("pagination");
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.slice(0, 200) : "";
  const page = parsePage(sp.page);
  const { clubs, total, pageSize } = await listLeagueClubs({ q, page }, { id: session.user.id ?? "", role });
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const pageHref = (p: number) => `/league/clubs?${new URLSearchParams({ ...(q ? { q } : {}), page: String(p) }).toString()}`;

  return (
    <div className="bg">
      <PageHeader
        title={t("clubs.title")}
        subtitle={t("clubs.subtitle")}
        actions={
          <Link href="/league/clubs/new" className="bg-btn acc" data-testid="club-new">
            + {t("clubs.create")}
          </Link>
        }
      />
      <div style={{ padding: "24px 32px" }} className="space-y-4">
        <form method="get" action="/league/clubs" role="search" className="flex gap-2">
          <label htmlFor="club-search" className="sr-only">
            {t("clubs.search")}
          </label>
          <input id="club-search" name="q" defaultValue={q} className="bg-input" placeholder={t("clubs.searchPlaceholder")} />
          <button type="submit" className="bg-btn ghost">
            {t("clubs.search")}
          </button>
        </form>

        {total === 0 ? (
          <div className="bg-form-card" style={{ textAlign: "center" }}>
            <p style={{ color: "var(--bg-muted)", margin: "8px 0" }}>{q ? t("clubs.noMatch") : t("clubs.empty")}</p>
          </div>
        ) : (
          <table className="bg-table" data-testid="club-table">
            <thead>
              <tr>
                <th scope="col">{t("clubs.name")}</th>
                <th scope="col">{t("clubs.zps")}</th>
                <th scope="col">{t("clubs.contact")}</th>
                <th scope="col">{t("clubs.venues")}</th>
                <th scope="col">{t("clubs.teams")}</th>
              </tr>
            </thead>
            <tbody>
              {clubs.map((c) => (
                <tr key={c.id}>
                  <td>
                    <Link href={`/league/clubs/${c.id}`} className="hover:underline">
                      {c.name}
                    </Link>
                    {c.shortName ? <span style={{ color: "var(--bg-muted)" }}> ({c.shortName})</span> : null}
                  </td>
                  <td>{c.zps ?? "—"}</td>
                  <td>{c.contactName ?? "—"}</td>
                  <td>{c.venueCount}</td>
                  <td>{c.teamCount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {totalPages > 1 && (
          <nav aria-label="pagination" className="flex items-center justify-between text-sm">
            <span style={{ color: "var(--bg-muted)" }}>
              {tp("pageOf", { page, totalPages })} · {tp("results", { total })}
            </span>
            <div className="flex gap-2">
              {page > 1 && (
                <Link href={pageHref(page - 1)} className="bg-btn ghost sm">
                  {tp("previous")}
                </Link>
              )}
              {page < totalPages && (
                <Link href={pageHref(page + 1)} className="bg-btn ghost sm">
                  {tp("next")}
                </Link>
              )}
            </div>
          </nav>
        )}
      </div>
    </div>
  );
}
