/**
 * The offline app's statistics as Admin → System shows them (docs/plans/
 * offline-single-binary.md, Phase 3c): installations (total, seen in the
 * last 30 days, with sync), by version and by system, the contacts and sync
 * operations per day of the last 90 days, the downloads per version and
 * system — and the same daily table as CSV. Anonymous totals only: the
 * per-account activity log is read by ./activity-read.ts.
 */
import type { PrismaClient } from "@/generated/prisma/client";
import { STAT_KINDS, utcDay, type StatKind } from "./stats";

type Client = Pick<PrismaClient, "offlineInstallation" | "offlineStatDaily">;

export const DAILY_WINDOW_DAYS = 90;
/** The kinds of the daily table (the download counter has its own table). */
export const DAILY_KINDS = STAT_KINDS.filter((k): k is Exclude<StatKind, "download"> => k !== "download");
export type DailyKind = (typeof DAILY_KINDS)[number];

export interface OfflineStats {
  installations: { total: number; seen30: number; withSync: number };
  byVersion: { appVersion: string; installations: number }[];
  byOs: { os: string; installations: number }[];
  /** One row per day of the window that has a count, newest first. */
  daily: ({ day: string } & Record<DailyKind, number>)[];
  downloads: { appVersion: string; os: string; count: number }[];
}

const DAY_MS = 86_400_000;

export function dailyWindowStart(now: Date): Date {
  return new Date(`${utcDay(new Date(now.getTime() - (DAILY_WINDOW_DAYS - 1) * DAY_MS))}T00:00:00.000Z`);
}

export async function loadOfflineStats(client: Client, now: Date = new Date()): Promise<OfflineStats> {
  const seenSince = new Date(now.getTime() - 30 * DAY_MS);
  const [total, seen30, withSync, versions, systems, dailyRows, downloadRows] = await Promise.all([
    client.offlineInstallation.count(),
    client.offlineInstallation.count({ where: { lastSeenAt: { gte: seenSince } } }),
    client.offlineInstallation.count({ where: { syncCount: { gt: 0 } } }),
    client.offlineInstallation.groupBy({ by: ["appVersion"], _count: { _all: true } }),
    client.offlineInstallation.groupBy({ by: ["os"], _count: { _all: true } }),
    client.offlineStatDaily.groupBy({
      by: ["day", "kind"],
      where: { day: { gte: dailyWindowStart(now) }, kind: { not: "download" } },
      _sum: { count: true },
    }),
    client.offlineStatDaily.groupBy({ by: ["appVersion", "os"], where: { kind: "download" }, _sum: { count: true } }),
  ]);
  const days = new Map<string, { day: string } & Record<DailyKind, number>>();
  for (const r of dailyRows) {
    const day = utcDay(r.day);
    let row = days.get(day);
    if (!row) {
      row = { day, ...(Object.fromEntries(DAILY_KINDS.map((k) => [k, 0])) as Record<DailyKind, number>) };
      days.set(day, row);
    }
    if ((DAILY_KINDS as readonly string[]).includes(r.kind)) row[r.kind as DailyKind] += r._sum.count ?? 0;
  }
  return {
    installations: { total, seen30, withSync },
    byVersion: versions.map((v) => ({ appVersion: v.appVersion, installations: v._count._all })).sort((a, b) => b.installations - a.installations || a.appVersion.localeCompare(b.appVersion)),
    byOs: systems.map((s) => ({ os: s.os, installations: s._count._all })).sort((a, b) => b.installations - a.installations || a.os.localeCompare(b.os)),
    daily: [...days.values()].sort((a, b) => b.day.localeCompare(a.day)),
    downloads: downloadRows
      .map((d) => ({ appVersion: d.appVersion, os: d.os, count: d._sum.count ?? 0 }))
      .sort((a, b) => b.count - a.count || a.appVersion.localeCompare(b.appVersion) || a.os.localeCompare(b.os)),
  };
}

/** The CSV rows of the daily table (every count row of the window, one per day × kind × version × system). */
export async function offlineDailyCsvRows(client: Pick<PrismaClient, "offlineStatDaily">, now: Date = new Date()): Promise<string[][]> {
  const rows = await client.offlineStatDaily.findMany({
    where: { day: { gte: dailyWindowStart(now) } },
    orderBy: [{ day: "desc" }, { kind: "asc" }, { appVersion: "asc" }, { os: "asc" }],
  });
  return [["day", "kind", "appVersion", "os", "count"], ...rows.map((r) => [utcDay(r.day), r.kind, r.appVersion, r.os, String(r.count)])];
}
