"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { publicProfileHref } from "@/lib/profile/profile-link";
import { PublicJsonExportButton } from "@/components/public/public-json-export-button";
import { PublicPrintButton } from "@/components/public/public-print-button";
import { formatDwzWithIndex } from "@/lib/dwz/format";
import { apiFetch } from "@/lib/client/api-fetch";

export interface MergedEntry {
  identityKey: string;
  name: string;
  title: string | null;
  club: string | null;
  fideId: string | null;
  pkz: string | null;
  dwzIndex: number | null;
  nationalId: string | null;
  ratings: Partial<Record<string, number>>;
  /** Row synthesized from the DWZ archive (no current rating list) — rendered
   *  with an "Archiv" badge and linked to the archive profile. */
  legacy?: boolean;
}

interface PlayerLookupProps {
  /** Where a result row's name links to. Defaults to the player's public
   *  profile (`publicProfileHref`); the compare page overrides it to build
   *  `?a=…&b=…` URLs. Return null to render the name as plain text. */
  linkFor?: (entry: MergedEntry) => string | null;
  /** Autofocus the name input (default). Pass false when several lookups
   *  render on one page. */
  autoFocus?: boolean;
}

/** Public player rating lookup — search by name/club, results show merged DWZ +
 *  FIDE ratings and link to the player's public profile (or a caller-supplied
 *  target via `linkFor`). */
export function PlayerLookup({ linkFor, autoFocus = true }: PlayerLookupProps = {}) {
  const t = useTranslations("ratingLookup");
  const tArchive = useTranslations("dwzArchive");
  const [q, setQ] = useState("");
  const [club, setClub] = useState("");
  const [entries, setEntries] = useState<MergedEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [touched, setTouched] = useState(false);

  const load = useCallback(async () => {
    if (q.trim().length < 2 && club.trim().length < 2) {
      setEntries([]);
      return;
    }
    setLoading(true);
    setTouched(true);
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (club) params.set("club", club);
    try {
      const res = await apiFetch<{ entries?: MergedEntry[] }>(`/api/public/players/search?${params.toString()}`, {
        errorBody: "skip",
      });
      if (res.ok) {
        const data = res.data;
        setEntries(data.entries ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, [q, club]);

  useEffect(() => {
    const id = setTimeout(load, 250);
    return () => clearTimeout(id);
  }, [load]);

  // Export mirrors the active search; disabled until a term is long enough to
  // search, matching the gating in `load()`.
  const canExport = q.trim().length >= 2 || club.trim().length >= 2;
  const exportParams = new URLSearchParams();
  if (q) exportParams.set("q", q);
  if (club) exportParams.set("club", club);
  const exportHref = `/api/public/players/export.json?${exportParams.toString()}`;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div className="print:hidden" style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
        <PublicJsonExportButton href={exportHref} disabled={!canExport} />
        <PublicPrintButton />
      </div>
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
        <label style={{ display: "flex", flexDirection: "column" }}>
          {t("nameLabel")}
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t("namePlaceholder")}
            autoFocus={autoFocus}
          />
        </label>
        <label style={{ display: "flex", flexDirection: "column" }}>
          {t("clubLabel")}
          <input value={club} onChange={(e) => setClub(e.target.value)} />
        </label>
      </div>

      <p style={{ margin: 0 }}>
        <Link href="/public/dwz-archive">{tArchive("entryLink")}</Link>
      </p>

      <p aria-live="polite">
        {loading
          ? t("searching")
          : touched
            ? t("resultCount", { count: entries.length })
            : t("hint")}
      </p>

      <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr>
              <th style={th}>{t("colName")}</th>
              <th style={th}>{t("colTitle")}</th>
              <th style={th}>{t("colClub")}</th>
              <th style={thNum}>{t("colDwz")}</th>
              <th style={thNum}>{t("colElo")}</th>
              <th style={thNum}>{t("colRapid")}</th>
              <th style={thNum}>{t("colBlitz")}</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((p) => {
              // A caller-supplied `linkFor` always wins (the compare page needs
              // its own target, and returns null for rows it can't compare).
              // Otherwise: archive-only people have no rating-list profile key,
              // so they link to their DWZ-archive page instead of a profile.
              const href = linkFor
                ? linkFor(p)
                : p.legacy && p.pkz
                  ? `/public/dwz-archive/players/${encodeURIComponent(p.pkz)}`
                  : publicProfileHref(p);
              return (
                <tr key={p.identityKey}>
                  <td style={td}>
                    {href ? <Link href={href}>{p.name}</Link> : p.name}
                    {p.legacy ? (
                      <span style={archiveBadge} title={tArchive("badgeHint")}>
                        {tArchive("badge")}
                      </span>
                    ) : null}
                  </td>
                  <td style={td}>{p.title ?? ""}</td>
                  <td style={td}>{p.club ?? ""}</td>
                  <td style={tdNum}>{formatDwzWithIndex(p.ratings.DWZ, p.dwzIndex)}</td>
                  <td style={tdNum}>{p.ratings.FIDE_STANDARD ?? "—"}</td>
                  <td style={tdNum}>{p.ratings.FIDE_RAPID ?? "—"}</td>
                  <td style={tdNum}>{p.ratings.FIDE_BLITZ ?? "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const th: React.CSSProperties = { textAlign: "left", padding: "8px", borderBottom: "1px solid var(--border, #ddd)" };
const thNum: React.CSSProperties = { ...th, textAlign: "right" };
const td: React.CSSProperties = { padding: "8px", borderBottom: "1px solid var(--border, #eee)" };
const tdNum: React.CSSProperties = { ...td, textAlign: "right" };
const archiveBadge: React.CSSProperties = {
  marginLeft: 8,
  padding: "1px 6px",
  fontSize: "0.6875rem",
  borderRadius: 2,
  border: "1px solid var(--bg-rule2, #999)",
  color: "var(--bg-muted, #555)",
  whiteSpace: "nowrap",
};
