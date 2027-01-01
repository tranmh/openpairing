import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUserRole } from "@/lib/current-user";
import { db } from "@/lib/db";
import { getTranslations } from "next-intl/server";
import { getFormat } from "@/i18n/get-format";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { getPaginationState } from "@/lib/pagination/pagination-state";
import { summarizeAdminAuditPayload } from "@/lib/audit/admin-payload-summary";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 50;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("pageTitle");
  return { title: buildPageTitle({ page: t("adminAudit") }) };
}

export default async function AdminAuditPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string }>;
}) {
  // The trail reveals who impersonated whom and every role change —
  // oversight data for the SUPER_ADMIN role, same tier as /admin/system.
  // The gate must run before the first DB query. DB-authoritative role,
  // never the stale JWT claim.
  const role = await getCurrentUserRole();
  if (role !== "SUPER_ADMIN") redirect("/admin/jobs");

  const t = await getTranslations("admin");
  const tEvents = await getTranslations("auditEvents");
  const tPagination = await getTranslations("pagination");
  const format = await getFormat();

  const sp = await searchParams;
  const total = await db.adminAuditEvent.count();
  const { page, totalPages, canPrev, canNext } = getPaginationState(
    Number(sp.page ?? "1"),
    PAGE_SIZE,
    total,
  );

  const events =
    total === 0
      ? []
      : await db.adminAuditEvent.findMany({
          orderBy: { createdAt: "desc" },
          skip: (page - 1) * PAGE_SIZE,
          take: PAGE_SIZE,
          select: {
            id: true,
            type: true,
            actorEmail: true,
            targetEmail: true,
            payload: true,
            createdAt: true,
          },
        });

  return (
    <div>
      {/* Focusable, named scroll region: on a phone the table scrolls
          sideways and keyboard users must be able to reach it
          (axe scrollable-region-focusable). */}
      <div
        role="region"
        aria-label={t("tabAudit")}
        tabIndex={0}
        style={{ border: "1px solid var(--bg-rule)", overflowX: "auto" }}
      >
        <table className="bg-table">
          <thead>
            <tr>
              <th>{t("auditColTime")}</th>
              <th>{t("auditColEvent")}</th>
              <th>{t("auditColActor")}</th>
              <th>{t("auditColTarget")}</th>
              <th>{t("auditColDetails")}</th>
            </tr>
          </thead>
          <tbody>
            {events.length === 0 ? (
              <tr>
                <td
                  colSpan={5}
                  style={{
                    textAlign: "center",
                    padding: "32px 14px",
                    color: "var(--bg-muted)",
                  }}
                >
                  {t("auditEmpty")}
                </td>
              </tr>
            ) : (
              events.map((ev) => (
                <tr key={ev.id}>
                  <td className="num" style={{ whiteSpace: "nowrap" }}>
                    {format.dateTime(ev.createdAt)}
                  </td>
                  <td style={{ fontWeight: 500 }}>{tEvents(ev.type)}</td>
                  <td
                    className="num"
                    style={{ color: "var(--bg-muted)", fontSize: "0.75rem" }}
                  >
                    {ev.actorEmail}
                  </td>
                  <td
                    className="num"
                    style={{ color: "var(--bg-muted)", fontSize: "0.75rem" }}
                  >
                    {ev.targetEmail ?? "—"}
                  </td>
                  <td>{summarizeAdminAuditPayload(ev.type, ev.payload)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {totalPages > 1 ? (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "flex-end",
            gap: 12,
            marginTop: 14,
          }}
        >
          <span style={{ color: "var(--bg-muted)", fontSize: "0.8125rem" }}>
            {tPagination("pageOf", { page, totalPages })}
          </span>
          {canPrev ? (
            <Link className="bg-btn ghost sm" href={`/admin/audit?page=${page - 1}`}>
              {tPagination("previous")}
            </Link>
          ) : null}
          {canNext ? (
            <Link className="bg-btn ghost sm" href={`/admin/audit?page=${page + 1}`}>
              {tPagination("next")}
            </Link>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
