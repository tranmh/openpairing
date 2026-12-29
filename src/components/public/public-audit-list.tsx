"use client";

import { useEffect, useState, useCallback } from "react";
import { useTranslations, useLocale } from "next-intl";
import { apiFetch } from "@/lib/client/api-fetch";

type Severity = "INFO" | "NOTICE" | "CRITICAL";
type ActorRole = "arbiter" | "system" | "player";

type PublicAuditEvent = {
  id: string;
  type: string;
  severity: Severity;
  actorRole: ActorRole;
  entityType: string | null;
  entityId: string | null;
  payload: { before?: Record<string, unknown>; after?: Record<string, unknown>; meta?: Record<string, unknown> };
  createdAt: string;
};

type Page = {
  items: PublicAuditEvent[];
  nextCursor: string | null;
  registry: Record<string, { severity: Severity; i18nKey: string }>;
};

async function fetchPublicAuditPage(
  slugOrId: string,
  pageSize: number | undefined,
  cursor: string | null,
): Promise<Page> {
  const params = new URLSearchParams();
  if (cursor) params.set("cursor", cursor);
  if (pageSize) params.set("limit", String(pageSize));
  const res = await apiFetch<Page>(`/api/public/tournaments/${slugOrId}/audit?${params.toString()}`, {
    errorBody: "skip",
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.data;
}

export function PublicAuditList({
  slugOrId,
  pageSize,
  showLoadMore,
}: {
  slugOrId: string;
  pageSize?: number;
  showLoadMore?: boolean;
}) {
  const t = useTranslations("audit");
  const tEvents = useTranslations("auditEvents");
  const locale = useLocale();
  const [items, setItems] = useState<PublicAuditEvent[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Event-driven fetch ("Load more" appends with replace=false).
  const fetchPage = useCallback(
    async (cursor: string | null, replace: boolean) => {
      setLoading(true);
      setError(null);
      try {
        const data = await fetchPublicAuditPage(slugOrId, pageSize, cursor);
        setItems((prev) => (replace ? data.items : [...prev, ...data.items]));
        setNextCursor(data.nextCursor);
      } catch (e) {
        setError(e instanceof Error ? e.message : "error");
      } finally {
        setLoading(false);
      }
    },
    [slugOrId, pageSize],
  );

  // First page. When the source changes, reset loading/error while rendering
  // (the mount values already match); the effect only fetches, and the cancel
  // flag drops a stale response.
  const sourceKey = `${slugOrId}|${pageSize ?? ""}`;
  const [prevSourceKey, setPrevSourceKey] = useState(sourceKey);
  if (sourceKey !== prevSourceKey) {
    setPrevSourceKey(sourceKey);
    setLoading(true);
    setError(null);
  }

  useEffect(() => {
    let cancelled = false;
    fetchPublicAuditPage(slugOrId, pageSize, null)
      .then((data) => {
        if (cancelled) return;
        setItems(data.items);
        setNextCursor(data.nextCursor);
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : "error");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [slugOrId, pageSize]);

  const dateFmt = new Intl.DateTimeFormat(locale, {
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });

  if (loading && items.length === 0) {
    return (
      <div aria-label={t("loading")}>
        {[0, 1, 2].map((i) => (
          <div
            key={i}
            style={{
              display: "grid",
              gridTemplateColumns: "120px 1fr auto",
              padding: "14px 18px",
              borderBottom: i < 2 ? "1px solid var(--bg-rule)" : 0,
              alignItems: "baseline",
              gap: 18,
            }}
          >
            <div
              style={{
                background: "var(--bg-bg2)",
                height: 14,
                width: 80,
                animation: "bgPulse 1.4s ease-in-out infinite",
              }}
            />
            <div
              style={{
                background: "var(--bg-bg2)",
                height: 14,
                width: "60%",
                animation: "bgPulse 1.4s ease-in-out infinite",
              }}
            />
            <div
              style={{
                background: "var(--bg-bg2)",
                height: 14,
                width: 60,
                animation: "bgPulse 1.4s ease-in-out infinite",
              }}
            />
          </div>
        ))}
      </div>
    );
  }

  if (error) {
    return (
      <div
        style={{
          background: "var(--bg-surface)",
          border: "1px solid var(--bg-err)",
          color: "var(--bg-err)",
          padding: "12px 16px",
          fontSize: 13,
        }}
      >
        {error}
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="bg-empty">
        <p>{t("empty")}</p>
      </div>
    );
  }

  return (
    <div>
      <div>
        {items.map((ev, i) => {
          const tagClass =
            ev.severity === "CRITICAL"
              ? "bg-tag err"
              : ev.severity === "NOTICE"
                ? "bg-tag warn"
                : "bg-tag muted";
          const tagLabel = t(`severity.${ev.severity}`);
          return (
            <div
              key={ev.id}
              style={{
                display: "grid",
                gridTemplateColumns: "120px 1fr auto",
                padding: "14px 18px",
                borderBottom: i < items.length - 1 ? "1px solid var(--bg-rule)" : 0,
                alignItems: "baseline",
                gap: 18,
              }}
            >
              <span
                style={{
                  fontFamily: "var(--bg-mono)",
                  fontSize: 11,
                  color: "var(--bg-muted)",
                }}
              >
                {dateFmt.format(new Date(ev.createdAt))}
              </span>
              <div>
                <div style={{ fontWeight: 500 }}>{tEvents(ev.type)}</div>
                <div
                  style={{
                    fontFamily: "var(--bg-mono)",
                    fontSize: 11,
                    color: "var(--bg-muted)",
                    marginTop: 2,
                  }}
                >
                  {t(
                    `actor.${ev.actorRole === "arbiter" ? "user" : ev.actorRole === "system" ? "system" : "portalPlayer"}`,
                  )}
                </div>
              </div>
              <span className={tagClass}>{tagLabel}</span>
            </div>
          );
        })}
      </div>

      {showLoadMore && nextCursor ? (
        <div style={{ display: "flex", justifyContent: "center", paddingTop: 12 }}>
          <button
            type="button"
            className="bg-btn ghost sm"
            onClick={() => fetchPage(nextCursor, false)}
            disabled={loading}
          >
            {t("loadMore")}
          </button>
        </div>
      ) : null}
    </div>
  );
}
