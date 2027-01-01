"use client";

import { useEffect, useState, useCallback } from "react";
import { useTranslations, useLocale } from "next-intl";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { HelpHint } from "@/components/ui/help-hint";
import { ChevronDown, ChevronRight } from "lucide-react";
import { AuditStartingOrderNote } from "./audit-starting-order-note";
import { apiFetch } from "@/lib/client/api-fetch";

type Severity = "INFO" | "NOTICE" | "CRITICAL";
type ActorKind = "USER" | "SYSTEM" | "PORTAL_PLAYER";

type AuditEvent = {
  id: string;
  type: string;
  severity: Severity;
  actorKind: ActorKind;
  actor: { id: string; name: string; email: string } | null;
  actorLabel: string | null;
  entityType: string | null;
  entityId: string | null;
  payload: { before?: Record<string, unknown>; after?: Record<string, unknown>; meta?: Record<string, unknown> };
  createdAt: string;
};

type Page = {
  items: AuditEvent[];
  nextCursor: string | null;
  registry: Record<string, { severity: Severity; i18nKey: string }>;
};

const SEVERITY_OPTIONS: Severity[] = ["INFO", "NOTICE", "CRITICAL"];
const DEFAULT_SEVERITY: Severity[] = ["NOTICE", "CRITICAL"];

async function fetchAuditPage(
  tournamentId: string,
  severity: Severity[],
  cursor: string | null,
): Promise<Page> {
  const params = new URLSearchParams();
  if (severity.length && severity.length < SEVERITY_OPTIONS.length) {
    params.set("severity", severity.join(","));
  }
  if (cursor) params.set("cursor", cursor);
  const res = await apiFetch<Page>(`/api/tournaments/${tournamentId}/audit?${params.toString()}`, {
    errorBody: "skip",
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.data;
}

export function AuditTable({
  tournamentId,
  canExportCsv,
}: {
  tournamentId: string;
  canExportCsv: boolean;
}) {
  const t = useTranslations("audit");
  const tEvents = useTranslations("auditEvents");
  const th = useTranslations("arbiterHelp");
  const locale = useLocale();
  const [items, setItems] = useState<AuditEvent[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [severity, setSeverity] = useState<Severity[]>(DEFAULT_SEVERITY);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  // Event-driven fetch ("Load more" appends with replace=false).
  const fetchPage = useCallback(
    async (cursor: string | null, replace: boolean) => {
      setLoading(true);
      setError(null);
      try {
        const data = await fetchAuditPage(tournamentId, severity, cursor);
        setItems((prev) => (replace ? data.items : [...prev, ...data.items]));
        setNextCursor(data.nextCursor);
      } catch (e) {
        setError(e instanceof Error ? e.message : "error");
      } finally {
        setLoading(false);
      }
    },
    [tournamentId, severity],
  );

  // First page. When the tournament or severity filter changes, reset
  // loading/error while rendering (the mount values already match); the
  // effect only fetches, and the cancel flag drops a stale response.
  const queryKey = `${tournamentId}|${severity.join(",")}`;
  const [prevQueryKey, setPrevQueryKey] = useState(queryKey);
  if (queryKey !== prevQueryKey) {
    setPrevQueryKey(queryKey);
    setLoading(true);
    setError(null);
  }

  useEffect(() => {
    let cancelled = false;
    fetchAuditPage(tournamentId, severity, null)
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
  }, [tournamentId, severity]);

  function toggleSeverity(s: Severity) {
    setSeverity((prev) => (prev.includes(s) ? prev.filter((x) => x !== s) : [...prev, s]));
  }

  function toggleExpand(id: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function exportCsv() {
    const header = ["createdAt", "type", "severity", "actorKind", "actorName", "entityType", "entityId"];
    const lines = [header.join(",")];
    for (const ev of items) {
      lines.push(
        [
          ev.createdAt,
          ev.type,
          ev.severity,
          ev.actorKind,
          ev.actor?.name ?? ev.actorLabel ?? "",
          ev.entityType ?? "",
          ev.entityId ?? "",
        ]
          .map((v) => `"${String(v).replace(/"/g, '""')}"`)
          .join(","),
      );
    }
    const blob = new Blob([lines.join("\n")], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `audit-${tournamentId}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const dateFmt = new Intl.DateTimeFormat(locale, {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium">{t("filters.severity")}:</span>
        <HelpHint text={th("activity.severity")} />
        {SEVERITY_OPTIONS.map((s) => (
          <Button
            key={s}
            variant={severity.includes(s) ? "default" : "outline"}
            size="sm"
            onClick={() => toggleSeverity(s)}
            aria-pressed={severity.includes(s)}
          >
            {t(`severity.${s}`)}
          </Button>
        ))}
        <div className="ml-auto flex items-center gap-2">
          {canExportCsv ? (
            <Button variant="outline" size="sm" onClick={exportCsv} disabled={items.length === 0} title={th("activity.exportCsv")}>
              {t("exportCsv")}
            </Button>
          ) : null}
        </div>
      </div>

      {error ? (
        <div className="rounded-md border border-destructive/50 bg-destructive/10 p-3 text-sm text-destructive">
          {error}
        </div>
      ) : null}

      {loading && items.length === 0 ? (
        <div className="space-y-2" aria-label={t("loading")}>
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      ) : items.length === 0 && !loading ? (
        <div className="rounded-md border border-dashed p-8 text-center text-sm text-muted-foreground">
          {t("empty")}
        </div>
      ) : (
        <ul className="space-y-2">
          {items.map((ev) => {
            const isExpanded = expanded.has(ev.id);
            const actorLabel =
              ev.actorKind === "SYSTEM"
                ? `${t("actor.system")}${ev.actorLabel ? `: ${ev.actorLabel}` : ""}`
                : ev.actorKind === "PORTAL_PLAYER"
                  ? t("actor.portalPlayer")
                  : (ev.actor?.name ?? t("actor.user"));
            const before = ev.payload.before ?? {};
            const after = ev.payload.after ?? {};
            const allKeys = new Set([...Object.keys(before), ...Object.keys(after)]);
            const hasDiff = allKeys.size > 0 || (ev.payload.meta && Object.keys(ev.payload.meta).length > 0);
            return (
              <li
                key={ev.id}
                className="rounded-md border bg-card"
                data-severity={ev.severity}
              >
                <button
                  type="button"
                  className="flex w-full items-start gap-3 px-3 py-2 text-left hover:bg-accent"
                  onClick={() => hasDiff && toggleExpand(ev.id)}
                  aria-expanded={isExpanded}
                >
                  <span
                    aria-hidden
                    className={`mt-1 inline-block h-2 w-2 shrink-0 rounded-full ${
                      ev.severity === "CRITICAL"
                        ? "bg-red-500"
                        : ev.severity === "NOTICE"
                          ? "bg-amber-500"
                          : "bg-gray-400"
                    }`}
                  />
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm">{tEvents(ev.type)}</span>
                    <AuditStartingOrderNote meta={ev.payload.meta} />
                    <span className="block text-xs text-muted-foreground">
                      {dateFmt.format(new Date(ev.createdAt))} · {actorLabel}
                      {ev.entityType ? ` · ${ev.entityType}${ev.entityId ? `:${ev.entityId}` : ""}` : ""}
                    </span>
                  </span>
                  <Badge
                    variant={ev.severity === "CRITICAL" ? "destructive" : "secondary"}
                    className="shrink-0"
                  >
                    {t(`severity.${ev.severity}`)}
                  </Badge>
                  {hasDiff ? (
                    isExpanded ? (
                      <ChevronDown className="size-4 shrink-0" aria-hidden />
                    ) : (
                      <ChevronRight className="size-4 shrink-0" aria-hidden />
                    )
                  ) : (
                    <span className="size-4 shrink-0" />
                  )}
                </button>
                {isExpanded && hasDiff ? (
                  <div className="border-t bg-muted/30 px-3 py-2 text-xs">
                    {allKeys.size > 0 ? (
                      <table className="w-full">
                        <thead>
                          <tr className="text-muted-foreground">
                            <th className="text-left font-normal">field</th>
                            <th className="text-left font-normal">{t("fields.old")}</th>
                            <th className="text-left font-normal">{t("fields.new")}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {[...allKeys].map((k) => (
                            <tr key={k} className="border-t">
                              <td className="py-1 pr-4 font-mono">{k}</td>
                              <td className="py-1 pr-4 font-mono">{formatValue(before[k])}</td>
                              <td className="py-1 font-mono">{formatValue(after[k])}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : null}
                    {ev.payload.meta && Object.keys(ev.payload.meta).length > 0 ? (
                      <pre className="mt-2 overflow-x-auto rounded bg-background p-2 text-[0.625rem]">
                        {JSON.stringify(ev.payload.meta, null, 2)}
                      </pre>
                    ) : null}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      {nextCursor ? (
        <div className="flex justify-center">
          <Button
            variant="outline"
            size="sm"
            onClick={() => fetchPage(nextCursor, false)}
            disabled={loading}
          >
            {t("loadMore")}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

function formatValue(v: unknown): string {
  if (v === null) return "—";
  if (v === undefined) return "";
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  return JSON.stringify(v);
}
