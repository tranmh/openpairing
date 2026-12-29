"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { ClubMap } from "./club-map";
import { PublicJsonExportButton } from "@/components/public/public-json-export-button";
import { PublicPrintButton } from "@/components/public/public-print-button";
import { apiFetch } from "@/lib/client/api-fetch";

interface ClubSummary {
  slug: string;
  name: string;
  federation: string | null;
  city: string | null;
  postalCode: string | null;
  latitude: number | null;
  longitude: number | null;
  memberCount: number;
  avgDwz: number | null;
  topDwz: number | null;
  avgElo: number | null;
  topElo: number | null;
}

interface ClubsResponse {
  clubs: ClubSummary[];
  total: number;
  page: number;
  pageSize: number;
  hasMore: boolean;
}

const SORTS = ["members_desc", "avgDwz_desc", "avgElo_desc", "name_asc"] as const;

export function ClubDirectory() {
  const t = useTranslations("clubs");
  const [q, setQ] = useState("");
  const [postalCode, setPostalCode] = useState("");
  const [city, setCity] = useState("");
  const [sort, setSort] = useState<(typeof SORTS)[number]>("members_desc");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<ClubsResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (postalCode) params.set("postalCode", postalCode);
    if (city) params.set("city", city);
    params.set("sort", sort);
    params.set("page", String(page));
    try {
      const res = await apiFetch<ClubsResponse>(`/api/public/clubs?${params.toString()}`, {
        errorBody: "skip",
      });
      if (res.ok) setData(res.data);
    } finally {
      setLoading(false);
    }
  }, [q, postalCode, city, sort, page]);

  useEffect(() => {
    const id = setTimeout(load, 200);
    return () => clearTimeout(id);
  }, [load]);

  // Any filter change resets to page 1.
  function onFilterChange(setter: (v: string) => void) {
    return (e: React.ChangeEvent<HTMLInputElement>) => {
      setPage(1);
      setter(e.target.value);
    };
  }

  // Export mirrors the active directory view (filters + sort), unpaginated.
  const exportParams = new URLSearchParams();
  if (q) exportParams.set("q", q);
  if (postalCode) exportParams.set("postalCode", postalCode);
  if (city) exportParams.set("city", city);
  exportParams.set("sort", sort);
  const exportHref = `/api/public/clubs/export.json?${exportParams.toString()}`;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div className="print:hidden" style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
        <PublicJsonExportButton href={exportHref} />
        <PublicPrintButton />
      </div>
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "flex-end" }}>
        <label style={{ display: "flex", flexDirection: "column" }}>
          {t("filterName")}
          <input value={q} onChange={onFilterChange(setQ)} placeholder={t("filterNamePlaceholder")} />
        </label>
        <label style={{ display: "flex", flexDirection: "column" }}>
          {t("filterPostalCode")}
          <input value={postalCode} onChange={onFilterChange(setPostalCode)} inputMode="numeric" />
        </label>
        <label style={{ display: "flex", flexDirection: "column" }}>
          {t("filterCity")}
          <input value={city} onChange={onFilterChange(setCity)} />
        </label>
        <label style={{ display: "flex", flexDirection: "column" }}>
          {t("sortLabel")}
          <select
            value={sort}
            onChange={(e) => {
              setPage(1);
              setSort(e.target.value as (typeof SORTS)[number]);
            }}
          >
            {SORTS.map((s) => (
              <option key={s} value={s}>
                {t(`sort_${s}`)}
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* The map is always shown above the list and mirrors the active filters,
          so it's the first thing a visitor sees and it narrows in lock-step as
          the list does. */}
      <ClubMap q={q} postalCode={postalCode} city={city} />

      <p aria-live="polite">
        {loading ? t("loading") : t("resultCount", { count: data?.total ?? 0 })}
      </p>
      <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr>
              <th style={th}>{t("colName")}</th>
              <th style={th}>{t("colCity")}</th>
              <th style={thNum}>{t("colMembers")}</th>
              <th style={thNum}>{t("colAvgDwz")}</th>
              <th style={thNum}>{t("colAvgElo")}</th>
            </tr>
          </thead>
          <tbody>
            {(data?.clubs ?? []).map((c) => (
              <tr key={c.slug}>
                <td style={td}>
                  <Link href={`/public/clubs/${c.slug}`}>{c.name}</Link>
                </td>
                <td style={td}>
                  {[c.postalCode, c.city].filter(Boolean).join(" ") || "—"}
                </td>
                <td style={tdNum}>{c.memberCount}</td>
                <td style={tdNum}>{c.avgDwz ?? "—"}</td>
                <td style={tdNum}>{c.avgElo ?? "—"}</td>
              </tr>
            ))}
            {!loading && (data?.clubs.length ?? 0) === 0 && (
              <tr>
                <td style={td} colSpan={5}>
                  {t("noResults")}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
        <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
          {t("prev")}
        </button>
        <span>{t("pageLabel", { page })}</span>
        <button type="button" disabled={!data?.hasMore} onClick={() => setPage((p) => p + 1)}>
          {t("next")}
        </button>
      </div>
    </div>
  );
}

const th: React.CSSProperties = { textAlign: "left", padding: "8px", borderBottom: "1px solid var(--border, #ddd)" };
const thNum: React.CSSProperties = { ...th, textAlign: "right" };
const td: React.CSSProperties = { padding: "8px", borderBottom: "1px solid var(--border, #eee)" };
const tdNum: React.CSSProperties = { ...td, textAlign: "right" };
