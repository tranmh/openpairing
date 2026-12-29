import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";
import { getCurrentUserRole } from "@/lib/current-user";
import { isSuperAdmin } from "@/lib/roles";
import { db } from "@/lib/db";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { isOfflineProfile } from "@/lib/offline/profile";
import { loadArbiterSummary, pageParam, queryParam, SEARCH_MAX } from "@/lib/offline/activity-read";
import { Pager, queryString, tdNum, thClass } from "@/components/offline/activity-bits";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("offlineStats");
  return { title: buildPageTitle({ page: t("arbiters.title"), contexts: [t("title")] }) };
}

/**
 * Admin → System → "Offline version" → "All arbiters" (docs/plans/offline-
 * arbiter-activity.md, Phase 3): every account with offline activity, newest
 * first, paginated in the database, searchable by name / email
 * (`?q=&page=`). SUPER_ADMIN only, like the system page (gate before the
 * first query, DB-authoritative role); 404 in the offline profile.
 */
export default async function OfflineArbitersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (isOfflineProfile()) notFound();
  const role = await getCurrentUserRole();
  if (!isSuperAdmin(role)) redirect("/admin/jobs");

  const sp = await searchParams;
  const q = queryParam(sp.q).slice(0, SEARCH_MAX);
  const [t, tPagination, format, list] = await Promise.all([
    getTranslations("offlineStats"),
    getTranslations("pagination"),
    getFormatter(),
    loadArbiterSummary(db, { page: pageParam(sp.page), q }),
  ]);
  const when = (d: Date | null) => (d ? format.dateTime(d, { dateStyle: "medium", timeStyle: "short" }) : "—");

  return (
    <div className="space-y-4" data-testid="offline-arbiters-page">
      <Link href="/admin/system" className="text-sm underline">
        {t("arbiters.backToSystem")}
      </Link>
      <div>
        <h2 className="text-lg font-semibold mb-1">
          {t("title")}: {t("arbiters.title")}
        </h2>
        <p className="text-sm text-stone-600 dark:text-stone-400">{t("arbiters.intro")}</p>
      </div>

      <form method="get" action="/admin/offline/arbiters" role="search" className="flex flex-wrap items-end gap-2">
        <div className="flex flex-col gap-1">
          <label htmlFor="arbiters-q" className="text-sm font-medium">
            {t("arbiters.searchLabel")}
          </label>
          <input
            id="arbiters-q"
            name="q"
            type="search"
            defaultValue={q}
            maxLength={SEARCH_MAX}
            className="h-9 w-72 max-w-full rounded border bg-background px-2 text-sm focus-visible:outline-2"
            data-testid="offline-arbiters-search"
          />
        </div>
        <button type="submit" className="h-9 rounded border px-3 text-sm font-medium focus-visible:outline-2">
          {t("arbiters.search")}
        </button>
        {q ? (
          <Link href="/admin/offline/arbiters" className="text-sm underline">
            {t("arbiters.clearSearch")}
          </Link>
        ) : null}
      </form>

      {list.total === 0 ? (
        <p className="text-sm" data-testid="offline-arbiters-empty">
          {q ? t("arbiters.noMatch", { q }) : t("arbiters.empty")}
        </p>
      ) : (
        <>
          <p className="text-sm text-stone-600 dark:text-stone-400">{tPagination("results", { total: list.total })}</p>
          <div className="relative overflow-x-auto rounded border" role="region" aria-labelledby="offline-arbiters-list-caption" tabIndex={0}>
            <table className="w-full text-sm" data-testid="offline-arbiters-list">
              <caption id="offline-arbiters-list-caption" className="p-2 text-left font-medium">
                {t("arbiters.listCaption")}
              </caption>
              <thead>
                <tr>
                  <th scope="col" className={thClass}>{t("arbiters.account")}</th>
                  <th scope="col" className={thClass}>{t("arbiters.role")}</th>
                  <th scope="col" className={thClass}>{t("arbiters.lastActivity")}</th>
                  <th scope="col" className={thClass}>{t("arbiters.firstActivity")}</th>
                  <th scope="col" className={thClass}>{t("arbiters.ops90")}</th>
                  <th scope="col" className={thClass}>{t("arbiters.opsTotal")}</th>
                  <th scope="col" className={thClass}>{t("arbiters.refused90")}</th>
                  <th scope="col" className={thClass}>{t("arbiters.errors90")}</th>
                  <th scope="col" className={thClass}>{t("arbiters.polls90")}</th>
                  <th scope="col" className={thClass}>{t("arbiters.installations")}</th>
                </tr>
              </thead>
              <tbody>
                {list.rows.map((r) => (
                  <tr key={r.id} className="border-t" data-testid="offline-arbiters-list-row">
                    <td className="p-2">
                      <Link href={`/admin/offline/arbiters/${encodeURIComponent(r.id)}`} className="font-medium underline">
                        {r.name}
                      </Link>
                      <div className="text-xs text-stone-600 dark:text-stone-400 break-all">{r.email}</div>
                    </td>
                    <td className="p-2 whitespace-nowrap">{r.role}</td>
                    <td className="p-2 whitespace-nowrap">{when(r.lastAt)}</td>
                    <td className="p-2 whitespace-nowrap">{when(r.firstAt)}</td>
                    <td className={tdNum}>{r.ops90}</td>
                    <td className={tdNum}>{r.opsTotal}</td>
                    <td className={tdNum}>{r.refused90}</td>
                    <td className={tdNum}>{r.errors90}</td>
                    <td className={tdNum}>{r.polls90}</td>
                    <td className={tdNum}>{r.installations}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pager
            page={list.page}
            totalPages={list.totalPages}
            hrefFor={(page) => `/admin/offline/arbiters${queryString({ q, page })}`}
            labels={{
              pageOf: tPagination("pageOf", { page: list.page, totalPages: list.totalPages }),
              previous: tPagination("previous"),
              next: tPagination("next"),
              nav: t("arbiters.listCaption"),
            }}
          />
        </>
      )}
    </div>
  );
}
