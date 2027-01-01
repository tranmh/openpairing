"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { useFormat } from "@/i18n/use-format";
import { apiFetch } from "@/lib/client/api-fetch";

interface RunSummary {
  id: string;
  kind: string;
  trigger: string;
  status: string;
  startedAt: string;
  finishedAt: string | null;
  error: string | null;
  metadata: unknown;
  triggeredBy: { id: string; name: string; email: string } | null;
}

function formatDuration(
  startedAt: string,
  finishedAt: string | null,
  now: number,
): string {
  const start = new Date(startedAt).getTime();
  const end = finishedAt ? new Date(finishedAt).getTime() : now;
  const ms = Math.max(0, end - start);
  if (ms < 1000) return `${ms}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  const m = Math.floor(ms / 60_000);
  const s = Math.floor((ms % 60_000) / 1000);
  return `${m}m ${s}s`;
}

function statusTagVariant(status: string): string {
  if (status === "RUNNING") return "live";
  if (status === "SUCCESS") return "ok";
  return "err";
}

export function JobRunRow({ run }: { run: RunSummary }) {
  const t = useTranslations("admin");
  const format = useFormat();
  const [open, setOpen] = useState(false);
  const [output, setOutput] = useState("");
  const [liveStatus, setLiveStatus] = useState(run.status);
  // Captured at expand time so the SSE 'end' event updating liveStatus
  // doesn't trigger a useEffect re-run that refetches and overwrites the
  // freshly-streamed output.
  const initialStatusRef = useRef(run.status);
  const eventSourceRef = useRef<EventSource | null>(null);
  const preRef = useRef<HTMLPreElement | null>(null);

  // Hydration-safe time rendering: render nothing time-dependent until mount,
  // then tick once per second while the run is still in progress so the
  // displayed duration stays live.
  const [mounted, setMounted] = useState(false);
  const [now, setNow] = useState<number>(() =>
    new Date(run.finishedAt ?? run.startedAt).getTime(),
  );
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time hydration flip to render client-only time strings
    setMounted(true);
    if (run.finishedAt) {
      setNow(new Date(run.finishedAt).getTime());
      return;
    }
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [run.finishedAt]);

  useEffect(() => {
    if (!open) {
      if (eventSourceRef.current) {
        eventSourceRef.current.close();
        eventSourceRef.current = null;
      }
      return;
    }

    initialStatusRef.current = run.status;

    if (initialStatusRef.current !== "RUNNING") {
      // No ok check: the body of either status is parsed and its `output` shown.
      apiFetch<{ output?: string }, { output?: string }>(`/api/admin/jobs/${run.id}`, { errorBody: "strict" })
        .then((r) => (r.ok ? r.data : r.body))
        .then((d: { output?: string }) => setOutput(d.output ?? ""));
      return;
    }

    const es = new EventSource(`/api/admin/jobs/${run.id}/stream`);
    eventSourceRef.current = es;

    es.addEventListener("snapshot", (ev) => {
      const data = JSON.parse((ev as MessageEvent).data) as {
        output: string;
        status: string;
      };
      setOutput(data.output);
      setLiveStatus(data.status);
    });
    es.addEventListener("line", (ev) => {
      const line = JSON.parse((ev as MessageEvent).data) as string;
      setOutput(
        (prev) =>
          prev +
          (prev.endsWith("\n") || prev.length === 0 ? "" : "\n") +
          line +
          "\n",
      );
      if (preRef.current) preRef.current.scrollTop = preRef.current.scrollHeight;
    });
    es.addEventListener("end", (ev) => {
      const data = JSON.parse((ev as MessageEvent).data) as { status: string };
      setLiveStatus(data.status);
      es.close();
    });
    es.onerror = () => {
      es.close();
    };

    return () => {
      es.close();
      eventSourceRef.current = null;
    };
  }, [open, run.id, run.status]);

  const triggeredByLabel = run.triggeredBy
    ? run.triggeredBy.name
    : run.trigger === "CRON"
      ? t("anonymous")
      : "—";

  const fideListType =
    run.kind === "FIDE_SYNC" &&
    run.metadata &&
    typeof run.metadata === "object" &&
    "fideListType" in run.metadata &&
    typeof (run.metadata as { fideListType?: unknown }).fideListType ===
      "string"
      ? (run.metadata as { fideListType: string }).fideListType
      : null;

  const kindLabel = fideListType
    ? `${t(`kind${kindToKey(run.kind)}`)} · ${t(`fideListType${fideListType}`)}`
    : t(`kind${kindToKey(run.kind)}`);

  // The output region is named by this row's kind and start-time cells, so
  // several open runs of one kind stay distinguishable (axe landmark-unique).
  const kindCellId = `job-run-${run.id}-kind`;
  const startedCellId = `job-run-${run.id}-started`;

  return (
    <>
      <tr>
        <td id={kindCellId} style={{ fontWeight: 500 }}>{kindLabel}</td>
        <td className="num">{t(`trigger${triggerToKey(run.trigger)}`)}</td>
        <td>
          <span className={`bg-tag ${statusTagVariant(liveStatus)}`}>
            {t(`status${statusToKey(liveStatus)}`)}
          </span>
        </td>
        <td id={startedCellId} className="num" style={{ color: "var(--bg-muted)" }}>
          {mounted ? format.dateTime(run.startedAt) : ""}
        </td>
        <td className="num right">
          {mounted ? formatDuration(run.startedAt, run.finishedAt, now) : ""}
        </td>
        <td className="num" style={{ color: "var(--bg-muted)" }}>
          {triggeredByLabel}
        </td>
        <td style={{ textAlign: "right" }}>
          <button
            type="button"
            className="bg-btn ghost sm"
            onClick={() => setOpen((o) => !o)}
          >
            {open ? t("hideOutput") : t("viewOutput")}
          </button>
        </td>
      </tr>
      {open ? (
        <tr>
          <td colSpan={7} style={{ padding: 0, background: "var(--bg-bg2)" }}>
            {/* Focusable, named scroll region: a long output scrolls
                inside the 60vh cap and keyboard users must be able to reach
                it (axe scrollable-region-focusable). Named by its row's kind
                and start time (see kindCellId). */}
            <pre
              ref={preRef}
              role="region"
              aria-labelledby={`${kindCellId} ${startedCellId}`}
              tabIndex={0}
              style={{
                fontFamily: "var(--bg-mono)",
                fontSize: 12,
                whiteSpace: "pre-wrap",
                padding: 14,
                maxHeight: "60vh",
                overflow: "auto",
                margin: 0,
              }}
            >
              {output || "…"}
              {run.error ? `\n${run.error}` : ""}
            </pre>
          </td>
        </tr>
      ) : null}
    </>
  );
}

function kindToKey(kind: string): string {
  if (kind === "DWZ_SYNC") return "DwzSync";
  if (kind === "FIDE_SYNC") return "FideSync";
  if (kind === "DB_BACKUP") return "DbBackup";
  if (kind === "BACKUP_PURGE") return "BackupPurge";
  if (kind === "CLUB_REFRESH") return "ClubRefresh";
  if (kind === "RANKING_REFRESH") return "RankingRefresh";
  if (kind === "PERCENTILE_BACKFILL") return "PercentileBackfill";
  if (kind === "MILESTONE_BACKFILL") return "MilestoneBackfill";
  if (kind === "INGEST_SYNC") return "IngestSync";
  if (kind === "INGEST_BACKFILL") return "IngestBackfill";
  if (kind === "BROADCAST_POLL") return "BroadcastPoll";
  if (kind === "PLAYER_SPLIT") return "PlayerSplit";
  if (kind === "PUSH_PRUNE") return "PushPrune";
  return kind;
}
function triggerToKey(trigger: string): string {
  if (trigger === "MANUAL") return "Manual";
  if (trigger === "CRON") return "Cron";
  return trigger;
}
function statusToKey(status: string): string {
  if (status === "RUNNING") return "Running";
  if (status === "SUCCESS") return "Success";
  return "Failed";
}
