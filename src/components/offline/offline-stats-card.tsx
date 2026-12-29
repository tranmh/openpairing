import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { readSettingState } from "@/lib/app-settings";
import { loadOfflineStats, DAILY_KINDS } from "@/lib/offline/stats-read";
import { OfflineSyncSetting } from "@/components/admin/offline-sync-setting";
import { OfflineStatsChart } from "./offline-stats-chart";
import { OpenCheckouts } from "./open-checkouts";
import { OfflineArbitersSection } from "./offline-arbiters-section";
import { isOfflineProfile } from "@/lib/offline/profile";

/**
 * Admin → System, "Offline version" (docs/plans/offline-single-binary.md,
 * Phase 3c; the page is SUPER_ADMIN-only): the statistics switch
 * (`offline.statsEnabled`), installations in total / seen in 30 days / with
 * sync, by version and by system, contacts and sync operations per day (90
 * days: chart + table, CSV), downloads per version and system, and the open
 * checkouts of Phase 3a; the most recently active accounts of the per-account
 * activity log (docs/plans/offline-arbiter-activity.md) with a link to all of
 * them. A server component; the numbers are in the first HTML.
 */
export async function OfflineStatsCard({ syncEnabled }: { syncEnabled: boolean }) {
  // The offline profile serves no hello and no download counter: only the
  // open-checkouts list (as before Phase 3c), no statistics card.
  if (isOfflineProfile()) {
    return (
      <Suspense fallback={null}>
        <OpenCheckouts syncEnabled={syncEnabled} />
      </Suspense>
    );
  }
  const t = await getTranslations("offlineStats");
  const [stats, setting] = await Promise.all([loadOfflineStats(db), readSettingState("offline.statsEnabled", { fresh: true })]);
  const empty = stats.installations.total === 0 && stats.daily.length === 0 && stats.downloads.length === 0;
  const syncKinds = DAILY_KINDS.filter((k) => k !== "hello");
  const chart = [...stats.daily].reverse().map((d) => ({ day: d.day, hello: d.hello, sync: syncKinds.reduce((n, k) => n + d[k], 0) }));
  const th = "p-2 text-left font-medium whitespace-nowrap";
  const td = "p-2 tabular-nums";
  return (
    <section aria-labelledby="offline-stats-title" data-testid="offline-stats-card" className="space-y-4">
      <div>
        <h2 id="offline-stats-title" className="text-lg font-semibold mb-1">
          {t("title")}
        </h2>
        <p className="text-sm text-stone-600 dark:text-stone-400">{t("intro")}</p>
        <OfflineSyncSetting initial={setting} variant="stats" />
      </div>

      {empty ? (
        <p className="text-sm" data-testid="offline-stats-empty">
          {t("empty")}
        </p>
      ) : (
        <>
          <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3" data-testid="offline-stats-totals">
            {(
              [
                ["total", stats.installations.total],
                ["seen30", stats.installations.seen30],
                ["withSync", stats.installations.withSync],
              ] as const
            ).map(([key, value]) => (
              <div key={key} className="rounded border p-3">
                <dt className="text-xs text-stone-600 dark:text-stone-400">{t(`installations.${key}`)}</dt>
                <dd className="text-2xl font-semibold tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>

          {/* Every scroll box is a named, focusable region: a narrow screen
              scrolls the tables inside it and keyboard users must reach them
              (axe scrollable-region-focusable, as offline-arbiters-section). */}
          <div className="grid gap-4 md:grid-cols-2">
            <div className="overflow-x-auto rounded border" role="region" aria-label={t("byVersion")} tabIndex={0}>
              <table className="w-full text-sm" data-testid="offline-stats-by-version">
                <caption className="p-2 text-left font-medium">{t("byVersion")}</caption>
                <thead>
                  <tr>
                    <th scope="col" className={th}>{t("version")}</th>
                    <th scope="col" className={th}>{t("installations.title")}</th>
                  </tr>
                </thead>
                <tbody>
                  {stats.byVersion.map((v) => (
                    <tr key={v.appVersion} className="border-t">
                      <td className="p-2 break-all">{v.appVersion}</td>
                      <td className={td}>{v.installations}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="overflow-x-auto rounded border" role="region" aria-label={t("byOs")} tabIndex={0}>
              <table className="w-full text-sm" data-testid="offline-stats-by-os">
                <caption className="p-2 text-left font-medium">{t("byOs")}</caption>
                <thead>
                  <tr>
                    <th scope="col" className={th}>{t("os")}</th>
                    <th scope="col" className={th}>{t("installations.title")}</th>
                  </tr>
                </thead>
                <tbody>
                  {stats.byOs.map((o) => (
                    <tr key={o.os} className="border-t">
                      <td className="p-2">{o.os}</td>
                      <td className={td}>{o.installations}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="font-medium">{t("dailyTitle")}</h3>
              <a href="/api/offline/stats/daily.csv" className="text-sm underline" data-testid="offline-stats-csv" download>
                {t("csv")}
              </a>
            </div>
            {chart.length > 0 ? <OfflineStatsChart points={chart} /> : null}
            <div className="max-h-96 overflow-auto rounded border" role="region" aria-label={t("dailyTitle")} tabIndex={0}>
              <table className="w-full text-sm" data-testid="offline-stats-daily">
                <caption className="sr-only">{t("dailyTitle")}</caption>
                <thead className="sticky top-0 bg-background">
                  <tr>
                    <th scope="col" className={th}>{t("day")}</th>
                    {DAILY_KINDS.map((k) => (
                      <th key={k} scope="col" className={th}>
                        {t(`kind.${k}`)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {stats.daily.map((d) => (
                    <tr key={d.day} className="border-t">
                      <td className="p-2 whitespace-nowrap tabular-nums">{d.day}</td>
                      {DAILY_KINDS.map((k) => (
                        <td key={k} className={td}>
                          {d[k]}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="overflow-x-auto rounded border" role="region" aria-label={t("downloadsTitle")} tabIndex={0}>
            <table className="w-full text-sm" data-testid="offline-stats-downloads">
              <caption className="p-2 text-left font-medium">{t("downloadsTitle")}</caption>
              <thead>
                <tr>
                  <th scope="col" className={th}>{t("version")}</th>
                  <th scope="col" className={th}>{t("os")}</th>
                  <th scope="col" className={th}>{t("downloads")}</th>
                </tr>
              </thead>
              <tbody>
                {stats.downloads.length === 0 ? (
                  <tr className="border-t">
                    <td colSpan={3} className="p-2">
                      {t("noDownloads")}
                    </td>
                  </tr>
                ) : (
                  stats.downloads.map((d) => (
                    <tr key={`${d.appVersion}|${d.os}`} className="border-t">
                      <td className="p-2 break-all">{d.appVersion}</td>
                      <td className="p-2">{d.os}</td>
                      <td className={td}>{d.count}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* The per-account activity log (docs/plans/offline-arbiter-activity.md):
          outside the "nothing counted yet" branch — a web-only account has
          activity without any installation. Its own boundary and empty state. */}
      <Suspense fallback={null}>
        <OfflineArbitersSection />
      </Suspense>

      {/* Its own boundary: the list (one query) streams in after the card. */}
      <Suspense fallback={null}>
        <OpenCheckouts syncEnabled={syncEnabled} />
      </Suspense>
    </section>
  );
}
