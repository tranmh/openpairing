"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { ClubKindBadge } from "./club-kind-badge";
import { ClubMap } from "./club-map";
import { PublicJsonExportButton } from "@/components/public/public-json-export-button";
import { PublicPrintButton } from "@/components/public/public-print-button";
import { apiFetch } from "@/lib/client/api-fetch";
import { CLUB_VIEWS, type ClubView } from "@/lib/clubs/kind";

interface OfficialClub {
  kind: "official";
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

interface Group {
  kind: "group";
  id: string;
  name: string;
  city: string | null;
  memberCount: number;
}

interface ClubsResponse {
  clubs: (OfficialClub | Group)[];
  total: number;
  page: number;
  pageSize: number;
  hasMore: boolean;
}

const SORTS = ["members_desc", "avgDwz_desc", "avgElo_desc", "name_asc"] as const;
/** Groups have no rating average. */
const GROUP_SORTS: readonly (typeof SORTS)[number][] = ["members_desc", "name_asc"];

interface ClubDirectoryProps {
  /** The state in the page's address. */
  initial: { view: ClubView; q: string; postalCode: string; city: string };
  canCreateGroup: boolean;
  /** Shown above the official clubs. */
  officialIntro: ReactNode;
}

export function ClubDirectory({ initial, canCreateGroup, officialIntro }: ClubDirectoryProps) {
  const t = useTranslations("clubs");
  const tl = useTranslations("league");
  const [view, setView] = useState(initial.view);
  const [q, setQ] = useState(initial.q);
  const [postalCode, setPostalCode] = useState(initial.postalCode);
  const [city, setCity] = useState(initial.city);
  const groups = view === "groups";
  const [sort, setSort] = useState<(typeof SORTS)[number]>("members_desc");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<ClubsResponse | null>(null);
  const [loading, setLoading] = useState(true);

  // The view and the search stay in the address: a reload or a shared link shows the same.
  useEffect(() => {
    const params = new URLSearchParams();
    if (view !== "official") params.set("view", view);
    for (const [key, value] of Object.entries({ q, postalCode, city })) if (value) params.set(key, value);
    const search = params.size > 0 ? `?${params}` : "";
    if (search !== window.location.search) window.history.replaceState(null, "", `${window.location.pathname}${search}`);
  }, [view, q, postalCode, city]);

  const load = useCallback(async (isCurrent: () => boolean) => {
    setLoading(true);
    const params = new URLSearchParams({ view });
    if (q) params.set("q", q);
    if (postalCode) params.set("postalCode", postalCode);
    if (city) params.set("city", city);
    params.set("sort", sort);
    params.set("page", String(page));
    try {
      const res = await apiFetch<ClubsResponse>(`/api/public/clubs?${params.toString()}`, {
        errorBody: "skip",
      });
      if (res.ok && isCurrent()) setData(res.data);
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, [view, q, postalCode, city, sort, page]);

  useEffect(() => {
    // An answer to an earlier view or search is dropped.
    let current = true;
    const id = setTimeout(() => load(() => current), 200);
    return () => {
      current = false;
      clearTimeout(id);
    };
  }, [load]);

  /** The other view with the same search. */
  function switchView(next: ClubView) {
    if (next === view) return;
    setView(next);
    setData(null);
    setLoading(true);
    setPage(1);
    if (next === "groups" && !GROUP_SORTS.includes(sort)) setSort("members_desc");
  }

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
      <div role="group" aria-label={t("viewToggle")} style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 16 }}>
        {CLUB_VIEWS.map((v) => (
          <button
            key={v}
            type="button"
            aria-pressed={v === view}
            className={v === view ? "bg-btn" : "bg-btn ghost"}
            onClick={() => switchView(v)}
            data-testid={`club-view-${v}`}
          >
            {t(v === "official" ? "viewOfficial" : "viewGroups")}
          </button>
        ))}
      </div>
      {groups ? <p style={{ color: "var(--bg-muted, #666)" }}>{t("groupsHint")}</p> : officialIntro}
      <div className="print:hidden" style={{ display: "flex", flexWrap: "wrap", justifyContent: "flex-end", gap: 8 }}>
        {groups && canCreateGroup && (
          <Link href="/league/clubs/new" className="bg-btn acc" data-testid="club-new">
            {tl("clubs.create")}
          </Link>
        )}
        {!groups && <PublicJsonExportButton href={exportHref} />}
        <PublicPrintButton />
      </div>
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "flex-end" }}>
        <label style={{ display: "flex", flexDirection: "column" }}>
          {t("filterName")}
          <input className="bg-input" value={q} onChange={onFilterChange(setQ)} placeholder={t("filterNamePlaceholder")} />
        </label>
        <label style={{ display: "flex", flexDirection: "column" }}>
          {t("filterPostalCode")}
          <input className="bg-input" value={postalCode} onChange={onFilterChange(setPostalCode)} inputMode="numeric" />
        </label>
        <label style={{ display: "flex", flexDirection: "column" }}>
          {t("filterCity")}
          <input className="bg-input" value={city} onChange={onFilterChange(setCity)} />
        </label>
        <label style={{ display: "flex", flexDirection: "column" }}>
          {t("sortLabel")}
          <select
            className="bg-select"
            value={sort}
            onChange={(e) => {
              setPage(1);
              setSort(e.target.value as (typeof SORTS)[number]);
            }}
          >
            {(groups ? GROUP_SORTS : SORTS).map((s) => (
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
      {!groups && <ClubMap q={q} postalCode={postalCode} city={city} />}

      <p aria-live="polite">
        {loading
          ? t("loading")
          : groups
            ? `${t("viewGroups")}: ${data?.total ?? 0}`
            : t("resultCount", { count: data?.total ?? 0 })}
      </p>
      <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr>
              <th style={th}>{t(groups ? "filterName" : "colName")}</th>
              <th style={th}>{t("colCity")}</th>
              <th style={thNum}>{t("colMembers")}</th>
              {!groups && <th style={thNum}>{t("colAvgDwz")}</th>}
              {!groups && <th style={thNum}>{t("colAvgElo")}</th>}
            </tr>
          </thead>
          <tbody>
            {(data?.clubs ?? []).map((c) => (
              <tr key={c.kind === "official" ? c.slug : c.id}>
                <td style={td}>
                  <Link href={c.kind === "official" ? `/public/clubs/${c.slug}` : `/public/clubs/groups/${c.id}`}>{c.name}</Link>{" "}
                  <ClubKindBadge kind={c.kind} />
                </td>
                <td style={td}>
                  {[c.kind === "official" && c.postalCode, c.city].filter(Boolean).join(" ") || "—"}
                </td>
                <td style={tdNum}>{c.memberCount}</td>
                {c.kind === "official" && <td style={tdNum}>{c.avgDwz ?? "—"}</td>}
                {c.kind === "official" && <td style={tdNum}>{c.avgElo ?? "—"}</td>}
              </tr>
            ))}
            {!loading && (data?.clubs.length ?? 0) === 0 && (
              <tr>
                <td style={td} colSpan={groups ? 3 : 5}>
                  {groups ? "—" : t("noResults")}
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
