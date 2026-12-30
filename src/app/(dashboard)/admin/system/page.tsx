import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentUserRole } from "@/lib/current-user";
import { db } from "@/lib/db";
import { getTranslations } from "next-intl/server";
import { getFormat } from "@/i18n/get-format";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { readSettingState } from "@/lib/app-settings";
import { RuntimeSettingsCard } from "@/components/admin/runtime-settings-card";
import { OfflineSyncSetting } from "@/components/admin/offline-sync-setting";
import { OfflineStatsCard } from "@/components/offline/offline-stats-card";
import { Suspense } from "react";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("pageTitle");
  return { title: buildPageTitle({ page: t("adminSystem") }) };
}

const REQUIRED_ENV_VARS = [
  "DATABASE_URL",
  "NEXTAUTH_URL",
  "NEXTAUTH_SECRET",
  "DWZ_SYNC_ENABLED",
  "ADMIN_EMAIL",
  "ADMIN_NOTIFICATION_EMAIL",
] as const;

const KINDS = ["DWZ_SYNC", "DB_BACKUP", "BACKUP_PURGE"] as const;

export default async function AdminSystemPage() {
  // The admin layout admits the whole admin tier, but the system surface is
  // SUPER_ADMIN-only: it leaks env-var presence, raw DB error strings, and
  // migration names (same rationale as requireSuperAdmin() on
  // /api/admin/system — see docs/plans/role-separation.md). The gate must
  // run before the first DB query. DB-authoritative role, never the stale
  // JWT claim.
  const role = await getCurrentUserRole();
  if (role !== "SUPER_ADMIN") redirect("/admin/jobs");

  const t = await getTranslations("admin");
  const format = await getFormat();

  let dbOk = true;
  let dbError: string | null = null;
  try {
    await db.$queryRaw`SELECT 1`;
  } catch (e) {
    dbOk = false;
    dbError = e instanceof Error ? e.message : String(e);
  }

  let lastMigration: { name: string; finishedAt: Date | null } | null = null;
  try {
    const rows = await db.$queryRaw<
      { migration_name: string; finished_at: Date | null }[]
    >`SELECT migration_name, finished_at FROM "_prisma_migrations" ORDER BY finished_at DESC NULLS LAST LIMIT 1`;
    if (rows.length > 0) {
      lastMigration = { name: rows[0].migration_name, finishedAt: rows[0].finished_at };
    }
  } catch {
    // Best-effort.
  }

  const lastRuns = await Promise.all(
    KINDS.map(async (kind) => ({
      kind,
      run: await db.jobRun.findFirst({
        where: { kind },
        orderBy: { startedAt: "desc" },
        select: { id: true, status: true, trigger: true, startedAt: true, finishedAt: true },
      }),
    })),
  );

  // Never throws: a failing read shows the environment's value.
  const adminAlerts = await readSettingState("notify.adminEnabled");
  // The server half of the offline sync (docs/plans/offline-single-binary.md).
  // Fresh: the per-process cache of this page's module is not the one the
  // settings PUT clears, so a cached value would show a switch state that is
  // no longer stored (and a click would store the wrong value).
  const offlineSync = await readSettingState("offline.syncEnabled", { fresh: true });

  const kindLabel = (kind: string) =>
    kind === "DWZ_SYNC"
      ? t("kindDwzSync")
      : kind === "DB_BACKUP"
        ? t("kindDbBackup")
        : kind === "BACKUP_PURGE"
          ? t("kindBackupPurge")
          : kind;

  return (
    <div className="space-y-8">
      <div>
        <RuntimeSettingsCard initial={adminAlerts} />
        <OfflineSyncSetting initial={offlineSync} />
      </div>

      {/* "Offline version": the offline app's statistics and its switch, and
          the open checkouts (Phase 3c; the list was here since Phase 3a). */}
      <Suspense fallback={null}>
        <OfflineStatsCard syncEnabled={offlineSync.value} />
      </Suspense>

      <section>
        <h2 className="text-lg font-semibold mb-3">{t("sectionDatabase")}</h2>
        <div className="rounded border p-4 space-y-2 text-sm">
          <div className="flex items-center gap-2">
            <span
              className={`inline-block w-2 h-2 rounded-full ${dbOk ? "bg-green-500" : "bg-red-500"}`}
              aria-hidden
            />
            <span>{dbOk ? t("dbOk") : t("dbDown")}</span>
          </div>
          {dbError ? (
            <p className="text-red-700 dark:text-red-300 font-mono text-xs">{dbError}</p>
          ) : null}
          {lastMigration ? (
            <p className="text-stone-600 dark:text-stone-400">
              {/* A migration name is one long token: let it wrap on a phone. */}
              {t("lastMigration")}: <code className="break-all">{lastMigration.name}</code>{" "}
              {lastMigration.finishedAt ? (
                <span className="tabular-nums">
                  ({format.dateTime(lastMigration.finishedAt)})
                </span>
              ) : null}
            </p>
          ) : null}
        </div>
      </section>

      <section>
        <h2 className="text-lg font-semibold mb-3">{t("sectionLastRuns")}</h2>
        <div className="rounded border divide-y">
          {lastRuns.map(({ kind, run }) => (
            // flex-wrap: on a phone the kind label, status pill, start time
            // and trigger do not fit one line (a failed manual run is
            // ~400 px wide in DE); desktop still renders them on one line.
            <div key={kind} className="px-4 py-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
              <div className="font-medium w-40">{kindLabel(kind)}</div>
              {run ? (
                <>
                  <span
                    className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${
                      run.status === "RUNNING"
                        ? "bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-200"
                        : run.status === "SUCCESS"
                          ? "bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-200"
                          : "bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200"
                    }`}
                  >
                    {run.status === "RUNNING"
                      ? t("statusRunning")
                      : run.status === "SUCCESS"
                        ? t("statusSuccess")
                        : t("statusFailed")}
                  </span>
                  <span className="text-stone-600 dark:text-stone-400 tabular-nums">
                    {format.dateTime(run.startedAt)}
                  </span>
                  <span className="text-stone-600 dark:text-stone-400">
                    ({run.trigger === "MANUAL" ? t("triggerManual") : t("triggerCron")})
                  </span>
                </>
              ) : (
                <span className="text-stone-600 dark:text-stone-400 italic">{t("neverRun")}</span>
              )}
            </div>
          ))}
        </div>
      </section>

      <section>
        <h2 className="text-lg font-semibold mb-3">{t("sectionEnvVars")}</h2>
        <p className="text-sm text-stone-600 dark:text-stone-400 mb-2">{t("envVarsHint")}</p>
        <div className="rounded border divide-y text-sm">
          {REQUIRED_ENV_VARS.map((key) => {
            const present = Boolean(process.env[key]);
            return (
              <div key={key} className="px-4 py-2 flex items-center justify-between">
                <code>{key}</code>
                <span
                  className={`inline-flex items-center gap-1 ${
                    // green-800: green-700 is 3.97:1 on the cream .bg panel —
                    // below the 4.5:1 WCAG AA minimum for 14px text.
                    present ? "text-green-800 dark:text-green-300" : "text-red-700 dark:text-red-300"
                  }`}
                >
                  <span
                    className={`inline-block w-2 h-2 rounded-full ${
                      present ? "bg-green-500" : "bg-red-500"
                    }`}
                    aria-hidden
                  />
                  {present ? t("envVarSet") : t("envVarMissing")}
                </span>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
