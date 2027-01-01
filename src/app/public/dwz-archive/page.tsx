import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { getFormat } from "@/i18n/get-format";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { listArchiveTournaments } from "@/lib/legacy-archive/queries";
import {
  ARCHIVE_DEFAULT_PAGE_SIZE,
  archiveQueryString,
  archiveTournamentListQuerySchema,
  type ArchiveTournamentListQuery,
} from "@/lib/legacy-archive/query-params";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("pageTitle");
  const tArchive = await getTranslations("dwzArchive");
  return {
    title: buildPageTitle({ page: t("dwzArchive") }),
    description: tArchive("subtitle"),
    // Historical read-only data; indexable but never a canonical player page.
    robots: { index: true, follow: true },
  };
}

interface PageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/**
 * Public DWZ archive index — the searchable, paginated list of every
 * DWZ-evaluated tournament from the retired portal64 stack. Server-rendered
 * with a plain GET form so search and paging work without JavaScript.
 */
export default async function DwzArchivePage({ searchParams }: PageProps) {
  const t = await getTranslations("dwzArchive");
  const format = await getFormat();
  const sp = await searchParams;

  const first = (key: string) => {
    const v = sp[key];
    const raw = Array.isArray(v) ? v[0] : v;
    const trimmed = raw?.trim();
    return trimmed ? trimmed : undefined;
  };

  // Lenient on a page: bad input falls back to the unfiltered first page
  // instead of a 400 (the API route is the strict surface).
  const parsed = archiveTournamentListQuerySchema.safeParse({
    q: first("q"),
    vkz: first("vkz"),
    year: first("year"),
    page: first("page"),
  });
  const query: ArchiveTournamentListQuery = parsed.success
    ? parsed.data
    : { page: 1, pageSize: ARCHIVE_DEFAULT_PAGE_SIZE };

  const list = await listArchiveTournaments(query);

  return (
    <div style={{ padding: "24px 32px", maxWidth: 1100, margin: "0 auto" }}>
      <h1 className="bg-h1">{t("title")}</h1>
      <p style={{ color: "var(--bg-muted, #666)", marginBottom: 20 }}>
        {t("subtitle")}
      </p>

      <form
        method="get"
        style={{
          display: "flex",
          gap: 12,
          flexWrap: "wrap",
          alignItems: "flex-end",
          marginBottom: 20,
        }}
      >
        <label style={{ display: "flex", flexDirection: "column" }}>
          {t("searchLabel")}
          <input
            type="search"
            name="q"
            defaultValue={query.q ?? ""}
            placeholder={t("searchPlaceholder")}
          />
        </label>
        <label style={{ display: "flex", flexDirection: "column" }}>
          {t("vkzLabel")}
          <input name="vkz" defaultValue={query.vkz ?? ""} size={10} />
        </label>
        <label style={{ display: "flex", flexDirection: "column" }}>
          {t("yearLabel")}
          <input
            type="number"
            name="year"
            min={1900}
            max={2999}
            defaultValue={query.year ?? ""}
            size={6}
          />
        </label>
        <button type="submit">{t("submit")}</button>
        {query.q || query.vkz || query.year != null ? (
          <Link href="/public/dwz-archive">{t("reset")}</Link>
        ) : null}
      </form>

      <p aria-live="polite">{t("resultCount", { count: list.total })}</p>

      {list.tournaments.length === 0 ? (
        <p style={{ color: "var(--bg-muted, #666)" }}>{t("empty")}</p>
      ) : (
        <div style={{ overflowX: "auto" }}>
          <table className="bg-table" style={{ width: "100%" }}>
            <thead>
              <tr>
                <th>{t("colName")}</th>
                <th>{t("colTcode")}</th>
                <th>{t("colVkz")}</th>
                <th className="right">{t("colRounds")}</th>
                <th className="right">{t("colPlayers")}</th>
                <th>{t("colFinishedOn")}</th>
              </tr>
            </thead>
            <tbody>
              {list.tournaments.map((tn) => (
                <tr key={tn.id}>
                  <td>
                    <Link href={`/public/dwz-archive/tournaments/${tn.legacyId}`}>
                      {tn.name}
                    </Link>
                  </td>
                  <td>{tn.tcode ?? "—"}</td>
                  <td>{tn.organisationVkz ?? "—"}</td>
                  <td className="num right">{tn.rounds ?? "—"}</td>
                  <td className="num right">{tn.playerCount}</td>
                  <td>
                    {tn.finishedOn
                      ? format.day(tn.finishedOn)
                      : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {list.totalPages > 1 ? (
        <nav
          aria-label={t("pagerLabel")}
          style={{ display: "flex", gap: 16, alignItems: "center", marginTop: 16 }}
        >
          {list.page > 1 ? (
            <Link
              href={`/public/dwz-archive${archiveQueryString(query, { page: list.page - 1 })}`}
              rel="prev"
            >
              {t("prevPage")}
            </Link>
          ) : (
            <span style={{ color: "var(--bg-muted, #999)" }}>{t("prevPage")}</span>
          )}
          <span>
            {t("pageStatus", { page: list.page, totalPages: list.totalPages })}
          </span>
          {list.hasMore ? (
            <Link
              href={`/public/dwz-archive${archiveQueryString(query, { page: list.page + 1 })}`}
              rel="next"
            >
              {t("nextPage")}
            </Link>
          ) : (
            <span style={{ color: "var(--bg-muted, #999)" }}>{t("nextPage")}</span>
          )}
        </nav>
      ) : null}
    </div>
  );
}
