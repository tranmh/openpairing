"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { apiFetch } from "@/lib/client/api-fetch";

interface RefreshResult {
  clubCount: number;
  emptiedCount: number;
  totalMembers: number;
}
interface CoordResult {
  total: number;
  matched: number;
  unmatched: number;
}

/** Current club count, or null when the (informational) stats call fails. */
async function fetchClubCount(): Promise<number | null> {
  try {
    const res = await apiFetch<{ clubCount?: number }>("/api/public/clubs/stats", { errorBody: "skip" });
    if (!res.ok) return null;
    const data = res.data;
    return data.clubCount ?? 0;
  } catch {
    /* non-fatal: the count is informational */
    return null;
  }
}

/**
 * Admin surface for the materialized club directory: shows the current club
 * count, lets an admin rebuild the directory from the rating lists, and upload
 * a club-coordinates CSV to place clubs on the map.
 */
export function ClubsAdmin() {
  const t = useTranslations("clubsAdmin");
  const [clubCount, setClubCount] = useState<number | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const loadCount = useCallback(async () => {
    const count = await fetchClubCount();
    if (count !== null) setClubCount(count);
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetchClubCount().then((count) => {
      if (!cancelled && count !== null) setClubCount(count);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleRefresh() {
    setRefreshing(true);
    setMessage(null);
    setError(null);
    try {
      const res = await apiFetch<RefreshResult>("/api/admin/clubs/refresh", { method: "POST", errorBody: "strict" });
      if (!res.ok) throw new Error(res.error ?? "error");
      const r = res.data;
      setMessage(
        t("refreshDone", {
          clubs: r.clubCount,
          members: r.totalMembers,
          emptied: r.emptiedCount,
        }),
      );
      await loadCount();
    } catch (e) {
      setError(e instanceof Error ? e.message : t("genericError"));
    } finally {
      setRefreshing(false);
    }
  }

  async function handleUpload() {
    const file = fileRef.current?.files?.[0];
    if (!file) {
      setError(t("noFileChosen"));
      return;
    }
    setUploading(true);
    setMessage(null);
    setError(null);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await apiFetch<CoordResult>("/api/admin/clubs/coordinates", {
        method: "POST",
        rawBody: form,
        errorBody: "strict",
      });
      if (!res.ok) throw new Error(res.error ?? "error");
      const r = res.data;
      setMessage(
        t("uploadDone", {
          matched: r.matched,
          unmatched: r.unmatched,
          total: r.total,
        }),
      );
      if (fileRef.current) fileRef.current.value = "";
    } catch (e) {
      setError(e instanceof Error ? e.message : t("genericError"));
    } finally {
      setUploading(false);
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 24, maxWidth: 640 }}>
      <section className="card" style={{ padding: 20 }}>
        <h2 style={{ marginTop: 0 }}>{t("refreshTitle")}</h2>
        <p style={{ color: "var(--muted, #666)" }}>{t("refreshHelp")}</p>
        <p>
          {t("currentCount", { count: clubCount ?? "…" })}
        </p>
        <button
          type="button"
          className="btn primary"
          onClick={handleRefresh}
          disabled={refreshing}
        >
          {refreshing ? t("refreshing") : t("refreshNow")}
        </button>
      </section>

      <section className="card" style={{ padding: 20 }}>
        <h2 style={{ marginTop: 0 }}>{t("coordsTitle")}</h2>
        <p style={{ color: "var(--muted, #666)" }}>{t("coordsHelp")}</p>
        <input ref={fileRef} type="file" accept=".csv,text/csv" aria-label={t("coordsFileLabel")} />
        <div style={{ marginTop: 12 }}>
          <button
            type="button"
            className="btn primary"
            onClick={handleUpload}
            disabled={uploading}
          >
            {uploading ? t("uploading") : t("upload")}
          </button>
        </div>
      </section>

      {message && (
        <p role="status" style={{ color: "var(--success, #157f3b)" }}>
          {message}
        </p>
      )}
      {error && (
        <p role="alert" style={{ color: "var(--danger, #b00020)" }}>
          {error}
        </p>
      )}
    </div>
  );
}
