import type { Metadata } from "next";
import { db } from "@/lib/db";
import { getTranslations } from "next-intl/server";
import { TriggerButtons } from "@/components/admin/trigger-buttons";
import { JobRunRow } from "@/components/admin/job-run-row";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { requireAdminPage } from "@/lib/page-guards/admin";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("pageTitle");
  return { title: buildPageTitle({ page: t("adminJobs") }) };
}

export default async function AdminJobsPage() {
  const t = await getTranslations("admin");

  // The backup-purge trigger hits a requireSuperAdmin() route — hide it
  // from plain ADMIN instead of toasting a bare 403. DB-authoritative role,
  // never the stale JWT claim.
  const role = await requireAdminPage();

  const runs = await db.jobRun.findMany({
    orderBy: { startedAt: "desc" },
    take: 50,
    select: {
      id: true,
      kind: true,
      trigger: true,
      status: true,
      startedAt: true,
      finishedAt: true,
      error: true,
      metadata: true,
      triggeredBy: { select: { id: true, name: true, email: true } },
    },
  });

  return (
    <div>
      <div style={{ marginBottom: 14 }}>
        <TriggerButtons showBackupPurge={role === "SUPER_ADMIN"} />
      </div>

      {/* Focusable, named scroll region: on a phone the table scrolls
          sideways and keyboard users must be able to reach it
          (axe scrollable-region-focusable). */}
      <div
        role="region"
        aria-label={t("tabJobs")}
        tabIndex={0}
        style={{ border: "1px solid var(--bg-rule)", overflowX: "auto" }}
      >
        <table className="bg-table">
          <thead>
            <tr>
              <th>{t("kind")}</th>
              <th>{t("trigger")}</th>
              <th>{t("status")}</th>
              <th>{t("startedAt")}</th>
              <th className="right">{t("duration")}</th>
              <th>{t("triggeredBy")}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {runs.length === 0 ? (
              <tr>
                <td
                  colSpan={7}
                  style={{
                    textAlign: "center",
                    padding: "32px 14px",
                    color: "var(--bg-muted)",
                  }}
                >
                  {t("noRuns")}
                </td>
              </tr>
            ) : (
              runs.map((run) => (
                <JobRunRow
                  key={run.id}
                  run={{
                    ...run,
                    startedAt: run.startedAt.toISOString(),
                    finishedAt: run.finishedAt?.toISOString() ?? null,
                  }}
                />
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
