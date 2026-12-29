import Link from "next/link";
import type { Metadata } from "next";
import { auth } from "@/lib/auth";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/board-grid/page-header";
import { canManageTournaments } from "@/lib/auth-helpers";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { loadEventsPage, EVENTS_PAGE_SIZE } from "./loader";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("pageTitle");
  return { title: buildPageTitle({ page: t("events") }) };
}

function parsePage(raw: string | string[] | undefined): number {
  if (typeof raw !== "string") return 1;
  const n = parseInt(raw, 10);
  return Number.isFinite(n) && n >= 1 ? n : 1;
}

export default async function EventsListPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await auth();
  if (!session?.user) redirect("/login");

  const t = await getTranslations("event");
  const tc = await getTranslations("common");
  const tNav = await getTranslations("nav");
  const tp = await getTranslations("pagination");

  const role = (session.user as { role?: string }).role;
  const canManage = canManageTournaments(role ?? "");
  const sp = await searchParams;
  const page = parsePage(sp.page);
  const { items: events, total } = await loadEventsPage({
    role,
    userId: session.user.id,
    page,
  });
  const totalPages = Math.max(1, Math.ceil(total / EVENTS_PAGE_SIZE));

  return (
    <div className="bg">
      <PageHeader
        title={t("list")}
        subtitle={t("eventFieldHelp")}
        actions={
          canManage ? (
            <Link href="/events/new" className="bg-btn acc">
              + {t("createNew")}
            </Link>
          ) : null
        }
      />

      <div style={{ padding: "24px 32px" }}>
        {total === 0 ? (
          <div className="bg-form-card" style={{ textAlign: "center" }}>
            <p style={{ color: "var(--bg-muted)", margin: "8px 0" }}>
              {t("noneYet")}
            </p>
          </div>
        ) : (
          <>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))",
                gap: 14,
              }}
            >
              {events.map((evt) => {
                const dateRange = formatDateRange(evt.dateFrom, evt.dateTo);
                return (
                  <div key={evt.id} className="bg-panel">
                    <div className="bg-panel-pad">
                      <h3 style={{ margin: "0 0 4px", fontSize: 17 }}>
                        <Link
                          href={`/events/${evt.id}/edit`}
                          style={{ color: "var(--bg-ink)", textDecoration: "none" }}
                        >
                          {evt.name}
                        </Link>
                      </h3>
                      <div
                        style={{
                          color: "var(--bg-muted)",
                          fontSize: 13,
                          marginBottom: 14,
                        }}
                      >
                        {evt.location && <span>{evt.location}</span>}
                        {evt.location && dateRange && <span> · </span>}
                        {dateRange && <span>{dateRange}</span>}
                      </div>
                      <div
                        style={{
                          display: "flex",
                          gap: 10,
                          fontFamily: "var(--bg-mono)",
                          fontSize: 11,
                        }}
                      >
                        <span className="bg-tag muted">
                          {t("public.sections", { count: evt._count.tournaments })}
                        </span>
                      </div>
                      <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
                        <Link
                          href={`/public/events/${evt.publicSlug}`}
                          className="bg-btn ghost sm"
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          {tNav("publicView")}
                        </Link>
                        <Link
                          href={`/events/${evt.id}/edit`}
                          className="bg-btn link sm"
                        >
                          {tc("edit")}
                        </Link>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {totalPages > 1 && (
              <nav
                aria-label="pagination"
                style={{
                  marginTop: 24,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  fontSize: 13,
                }}
              >
                <span style={{ color: "var(--bg-muted)" }}>
                  {tp("pageOf", { page, totalPages })} · {tp("results", { total })}
                </span>
                <div style={{ display: "flex", gap: 8 }}>
                  {page > 1 && (
                    <Link
                      href={`/events?page=${page - 1}`}
                      className="bg-btn ghost sm"
                    >
                      {tp("previous")}
                    </Link>
                  )}
                  {page < totalPages && (
                    <Link
                      href={`/events?page=${page + 1}`}
                      className="bg-btn ghost sm"
                    >
                      {tp("next")}
                    </Link>
                  )}
                </div>
              </nav>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function formatDateRange(from: Date | null, to: Date | null): string {
  if (!from) return "";
  const fmt = (d: Date) => d.toLocaleDateString();
  if (!to || fmt(from) === fmt(to)) return fmt(from);
  return `${fmt(from)} – ${fmt(to)}`;
}
