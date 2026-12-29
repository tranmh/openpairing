import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";
import { getCurrentUserRole } from "@/lib/current-user";
import { isSuperAdmin } from "@/lib/roles";
import { db } from "@/lib/db";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { isOfflineProfile } from "@/lib/offline/profile";
import { ACTIVITY_KINDS, ACTIVITY_OUTCOMES } from "@/lib/offline/activity";
import { kindFilter, loadArbiterActivity, outcomeFilter, pageParam, type TimelineRow } from "@/lib/offline/activity-read";
import { OutcomeBadge, Pager, queryString, tdNum, thClass } from "@/components/offline/activity-bits";

export const dynamic = "force-dynamic";

type Params = { userId: string };
type Search = Record<string, string | string[] | undefined>;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("offlineStats");
  return { title: buildPageTitle({ page: t("arbiters.timelineTitle"), contexts: [t("arbiters.title"), t("title")] }) };
}

const isKnown = <T extends string>(list: readonly T[], v: string): v is T => (list as readonly string[]).includes(v);

/**
 * One account's offline activity (docs/plans/offline-arbiter-activity.md,
 * Phase 3): summary tiles, installations seen, status polls per day, and the
 * timeline (newest first; `?kind=&outcome=&page=`), with a CSV of the last
 * 90 days. A target links to its tournament / event only while it exists.
 * SUPER_ADMIN only (gate before the first query); 404 in the offline
 * profile. An unknown account or one without activity: an explained empty
 * state.
 */
export default async function OfflineArbiterActivityPage({ params, searchParams }: { params: Promise<Params>; searchParams: Promise<Search> }) {
  if (isOfflineProfile()) notFound();
  const role = await getCurrentUserRole();
  if (!isSuperAdmin(role)) redirect("/admin/jobs");

  const [{ userId }, sp] = await Promise.all([params, searchParams]);
  const kind = kindFilter(sp.kind);
  const outcome = outcomeFilter(sp.outcome);
  const [t, tPagination, format, data] = await Promise.all([
    getTranslations("offlineStats"),
    getTranslations("pagination"),
    getFormatter(),
    loadArbiterActivity(db, userId, { page: pageParam(sp.page), kind, outcome }),
  ]);
  const when = (d: Date | null) => (d ? format.dateTime(d, { dateStyle: "medium", timeStyle: "short" }) : "—");
  const kindLabel = (k: string) => (isKnown(ACTIVITY_KINDS, k) ? t(`arbiters.kinds.${k}`) : k);
  const outcomeLabel = (o: string) => (isKnown(ACTIVITY_OUTCOMES, o) ? t(`arbiters.outcomes.${o}`) : o);
  const sourceLabel = (s: string) => (s === "app" || s === "web" ? t(`arbiters.sources.${s}`) : s);
  const base = `/admin/offline/arbiters/${encodeURIComponent(userId)}`;

  const back = (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
      <Link href="/admin/offline/arbiters" className="underline">
        {t("arbiters.backToList")}
      </Link>
      <Link href="/admin/system" className="underline">
        {t("arbiters.backToSystem")}
      </Link>
    </div>
  );

  if (!data.account) {
    return (
      <div className="space-y-4" data-testid="offline-arbiter-page">
        {back}
        <p className="text-sm" data-testid="offline-arbiter-unknown">
          {t("arbiters.unknownUser")}
        </p>
      </div>
    );
  }

  const { account, counts } = data;
  const hasActivity = counts.opsTotal > 0 || counts.lastAt !== null;
  const tiles: [string, string | number][] = [
    [t("arbiters.ops90"), counts.ops90],
    [t("arbiters.opsTotal"), counts.opsTotal],
    [t("arbiters.refused90"), counts.refused90],
    [t("arbiters.errors90"), counts.errors90],
    [t("arbiters.polls90"), counts.polls90],
    [t("arbiters.installations"), counts.installations],
    [t("arbiters.firstActivity"), when(counts.firstAt)],
    [t("arbiters.lastActivity"), when(counts.lastAt)],
  ];

  return (
    <div className="space-y-6" data-testid="offline-arbiter-page">
      {back}
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold">{t("arbiters.detailTitle", { name: account.name })}</h2>
          <p className="text-sm text-stone-600 dark:text-stone-400 break-all">
            {account.email} · {t("arbiters.role")}: {account.role}
          </p>
        </div>
        {hasActivity ? (
          <a href={`/api/offline/stats/activity.csv${queryString({ userId: account.id })}`} className="text-sm underline" data-testid="offline-arbiter-csv" download>
            {t("arbiters.csv")}
          </a>
        ) : null}
      </div>

      {!hasActivity ? (
        <p className="text-sm" data-testid="offline-arbiter-empty">
          {t("arbiters.noActivity")}
        </p>
      ) : (
        <>
          <section aria-labelledby="arbiter-summary-title">
            <h3 id="arbiter-summary-title" className="font-medium mb-2">
              {t("arbiters.summaryTitle")}
            </h3>
            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4" data-testid="offline-arbiter-tiles">
              {tiles.map(([label, value]) => (
                <div key={label} className="rounded border p-3">
                  <dt className="text-xs text-stone-600 dark:text-stone-400">{label}</dt>
                  <dd className="text-lg font-semibold tabular-nums">{value}</dd>
                </div>
              ))}
            </dl>
          </section>

          <div className="grid gap-4 lg:grid-cols-3">
            <div className="relative overflow-x-auto rounded border lg:col-span-2" role="region" aria-labelledby="arbiter-installations-caption" tabIndex={0}>
              <table className="w-full text-sm" data-testid="offline-arbiter-installations">
                <caption id="arbiter-installations-caption" className="p-2 text-left font-medium">
                  {t("arbiters.installationsTitle")}
                </caption>
                <thead>
                  <tr>
                    <th scope="col" className={thClass}>{t("arbiters.installation")}</th>
                    <th scope="col" className={thClass}>{t("arbiters.version")}</th>
                    <th scope="col" className={thClass}>{t("os")}</th>
                    <th scope="col" className={thClass}>{t("arbiters.firstSeen")}</th>
                    <th scope="col" className={thClass}>{t("arbiters.lastSeen")}</th>
                    <th scope="col" className={thClass}>{t("arbiters.rows")}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.installations.length === 0 ? (
                    <tr className="border-t">
                      <td colSpan={6} className="p-2">
                        {t("arbiters.noInstallations")}
                      </td>
                    </tr>
                  ) : (
                    data.installations.map((i) => (
                      <tr key={`${i.installationId}|${i.appVersion}|${i.os}`} className="border-t">
                        <td className="p-2 font-mono text-xs" title={i.installationId}>
                          {i.installationId.slice(0, 8)}
                        </td>
                        <td className="p-2 break-all">{i.appVersion ?? "—"}</td>
                        <td className="p-2">{i.os ?? "—"}</td>
                        <td className="p-2 whitespace-nowrap">{when(i.firstAt)}</td>
                        <td className="p-2 whitespace-nowrap">{when(i.lastAt)}</td>
                        <td className={tdNum}>{i.rows}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <div className="relative max-h-80 overflow-auto rounded border" role="region" aria-labelledby="arbiter-polls-caption" tabIndex={0}>
              <table className="w-full text-sm" data-testid="offline-arbiter-polls">
                <caption id="arbiter-polls-caption" className="p-2 text-left font-medium">
                  {t("arbiters.pollsTitle")}
                </caption>
                <thead>
                  <tr>
                    <th scope="col" className={thClass}>{t("day")}</th>
                    <th scope="col" className={thClass}>{t("arbiters.polls")}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.polls.length === 0 ? (
                    <tr className="border-t">
                      <td colSpan={2} className="p-2">
                        {t("arbiters.noPolls")}
                      </td>
                    </tr>
                  ) : (
                    data.polls.map((p) => (
                      <tr key={p.day} className="border-t">
                        <td className="p-2 whitespace-nowrap tabular-nums">{p.day}</td>
                        <td className={tdNum}>{p.count}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <section aria-labelledby="arbiter-timeline-title" className="space-y-2">
            <h3 id="arbiter-timeline-title" className="font-medium">
              {t("arbiters.timelineTitle")}
            </h3>
            <form method="get" action={base} className="flex flex-wrap items-end gap-2" data-testid="offline-arbiter-filter">
              <div className="flex flex-col gap-1">
                <label htmlFor="activity-kind" className="text-sm font-medium">
                  {t("arbiters.kind")}
                </label>
                <select id="activity-kind" name="kind" defaultValue={kind ?? ""} className="h-9 rounded border bg-background px-2 text-sm focus-visible:outline-2">
                  <option value="">{t("arbiters.any")}</option>
                  {ACTIVITY_KINDS.map((k) => (
                    <option key={k} value={k}>
                      {kindLabel(k)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="activity-outcome" className="text-sm font-medium">
                  {t("arbiters.outcome")}
                </label>
                <select id="activity-outcome" name="outcome" defaultValue={outcome ?? ""} className="h-9 rounded border bg-background px-2 text-sm focus-visible:outline-2">
                  <option value="">{t("arbiters.any")}</option>
                  {ACTIVITY_OUTCOMES.map((o) => (
                    <option key={o} value={o}>
                      {outcomeLabel(o)}
                    </option>
                  ))}
                </select>
              </div>
              <button type="submit" className="h-9 rounded border px-3 text-sm font-medium focus-visible:outline-2">
                {t("arbiters.filter")}
              </button>
              {kind || outcome ? (
                <Link href={base} className="text-sm underline">
                  {t("arbiters.resetFilter")}
                </Link>
              ) : null}
            </form>

            <div className="relative overflow-x-auto rounded border" role="region" aria-labelledby="arbiter-timeline-caption" tabIndex={0}>
              <table className="w-full text-sm" data-testid="offline-arbiter-timeline">
                <caption id="arbiter-timeline-caption" className="sr-only">
                  {t("arbiters.timelineTitle")}
                </caption>
                <thead>
                  <tr>
                    <th scope="col" className={thClass}>{t("arbiters.time")}</th>
                    <th scope="col" className={thClass}>{t("arbiters.kind")}</th>
                    <th scope="col" className={thClass}>{t("arbiters.outcome")}</th>
                    <th scope="col" className={thClass}>{t("arbiters.code")}</th>
                    <th scope="col" className={thClass}>{t("arbiters.target")}</th>
                    <th scope="col" className={thClass}>{t("arbiters.device")}</th>
                    <th scope="col" className={thClass}>{t("arbiters.source")}</th>
                    <th scope="col" className={thClass}>{t("arbiters.installation")}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.timeline.rows.length === 0 ? (
                    <tr className="border-t">
                      <td colSpan={8} className="p-2" data-testid="offline-arbiter-timeline-empty">
                        {t("arbiters.noRows")}
                      </td>
                    </tr>
                  ) : (
                    data.timeline.rows.map((r) => (
                      <tr key={r.id} className="border-t" data-testid="offline-arbiter-timeline-row" data-outcome={r.outcome}>
                        <td className="p-2 whitespace-nowrap">{when(r.at)}</td>
                        <td className="p-2 whitespace-nowrap">{kindLabel(r.kind)}</td>
                        <td className="p-2">
                          <OutcomeBadge outcome={r.outcome} label={`${outcomeLabel(r.outcome)} (${r.status})`} />
                        </td>
                        <td className="p-2 font-mono text-xs break-all">{r.code ?? ""}</td>
                        <td className="p-2">
                          <Target row={r} />
                        </td>
                        <td className="p-2 break-all">{r.device ?? ""}</td>
                        <td className="p-2 whitespace-nowrap">{sourceLabel(r.source)}</td>
                        <td className="p-2 whitespace-nowrap">
                          {r.installationId ? (
                            <span className="font-mono text-xs" title={r.installationId}>
                              {r.installationId.slice(0, 8)}
                            </span>
                          ) : (
                            ""
                          )}
                          {r.appVersion ? <span className="ms-1 text-xs text-stone-600 dark:text-stone-400">{r.appVersion}</span> : null}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <Pager
              page={data.timeline.page}
              totalPages={data.timeline.totalPages}
              hrefFor={(page) => `${base}${queryString({ kind, outcome, page })}`}
              labels={{
                pageOf: tPagination("pageOf", { page: data.timeline.page, totalPages: data.timeline.totalPages }),
                previous: tPagination("previous"),
                next: tPagination("next"),
                nav: t("arbiters.timelineTitle"),
              }}
            />
          </section>
        </>
      )}
    </div>
  );
}

/** The target: a link while the tournament / event exists, else the stored name (or id). */
function Target({ row }: { row: TimelineRow }) {
  const label = row.targetName ?? row.targetId ?? "";
  if (row.targetExists && row.targetId) {
    const href = row.targetType === "tournament" ? `/tournaments/${encodeURIComponent(row.targetId)}` : row.targetType === "event" ? `/events/${encodeURIComponent(row.targetId)}` : null;
    if (href) {
      return (
        <Link href={href} className="underline" data-testid="offline-arbiter-target-link">
          {label}
        </Link>
      );
    }
  }
  return <span>{label}</span>;
}
