import Link from "next/link";
import { getFormatter, getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { loadRecentArbiters, RECENT_ARBITERS } from "@/lib/offline/activity-read";
import { tdNum, thClass } from "./activity-bits";

/**
 * Admin → System, "Offline version" → "Arbiters" (docs/plans/offline-arbiter-
 * activity.md, Phase 3): the 10 most recently active accounts of the
 * per-account activity log, each linking to its timeline, and "All
 * arbiters". Its own empty state (the card's "nothing counted yet" covers the
 * anonymous totals only: a web-only account has activity without any
 * installation). Hosted profile only (the card renders it only there).
 */
export async function OfflineArbitersSection() {
  const [t, format, rows] = await Promise.all([getTranslations("offlineStats"), getFormatter(), loadRecentArbiters(db, RECENT_ARBITERS)]);
  const when = (d: Date | null) => (d ? format.dateTime(d, { dateStyle: "medium", timeStyle: "short" }) : "—");
  return (
    <section aria-labelledby="offline-arbiters-title" data-testid="offline-arbiters" className="space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 id="offline-arbiters-title" className="font-medium">
          {t("arbiters.title")}
        </h3>
        <Link href="/admin/offline/arbiters" className="text-sm underline" data-testid="offline-arbiters-all">
          {t("arbiters.all")}
        </Link>
      </div>
      <p className="text-sm text-stone-600 dark:text-stone-400">{t("arbiters.intro")}</p>
      {rows.length === 0 ? (
        <p className="text-sm" data-testid="offline-arbiters-empty">
          {t("arbiters.empty")}
        </p>
      ) : (
        <div className="relative overflow-x-auto rounded border" role="region" aria-labelledby="offline-arbiters-caption" tabIndex={0}>
          <table className="w-full text-sm" data-testid="offline-arbiters-table">
            <caption id="offline-arbiters-caption" className="p-2 text-left font-medium">
              {t("arbiters.recentCaption")}
            </caption>
            <thead>
              <tr>
                <th scope="col" className={thClass}>{t("arbiters.account")}</th>
                <th scope="col" className={thClass}>{t("arbiters.lastActivity")}</th>
                <th scope="col" className={thClass}>{t("arbiters.ops90")}</th>
                <th scope="col" className={thClass}>{t("arbiters.refused90")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-t" data-testid="offline-arbiter-row">
                  <td className="p-2">
                    <Link href={`/admin/offline/arbiters/${encodeURIComponent(r.id)}`} className="font-medium underline">
                      {r.name}
                    </Link>
                    <div className="text-xs text-stone-600 dark:text-stone-400 break-all">{r.email}</div>
                  </td>
                  <td className="p-2 whitespace-nowrap">{when(r.lastAt)}</td>
                  <td className={tdNum}>{r.ops90}</td>
                  <td className={tdNum}>{r.refused90}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
