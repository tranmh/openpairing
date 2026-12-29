"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { publicProfileHref } from "@/lib/profile/profile-link";
import { formatDwzWithIndex } from "@/lib/dwz/format";

export interface RosterEntry {
  identityKey: string;
  name: string;
  title: string | null;
  fideId: string | null;
  pkz: string | null;
  dwzIndex: number | null;
  nationalId: string | null;
  ratings: Partial<Record<string, number>>;
}

type SortKey = "name" | "DWZ" | "FIDE_STANDARD";

/** Sortable club member roster — one row per player, DWZ + FIDE columns. */
export function ClubRoster({ roster }: { roster: RosterEntry[] }) {
  const t = useTranslations("clubs");
  const [sortKey, setSortKey] = useState<SortKey>("DWZ");
  const [dir, setDir] = useState<"asc" | "desc">("desc");

  const sorted = useMemo(() => {
    const rows = [...roster];
    rows.sort((a, b) => {
      let cmp: number;
      if (sortKey === "name") {
        cmp = a.name.localeCompare(b.name, "de");
      } else {
        cmp = (a.ratings[sortKey] ?? -1) - (b.ratings[sortKey] ?? -1);
      }
      return dir === "asc" ? cmp : -cmp;
    });
    return rows;
  }, [roster, sortKey, dir]);

  function toggle(key: SortKey) {
    if (key === sortKey) {
      setDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setDir(key === "name" ? "asc" : "desc");
    }
  }

  const ariaSort = (key: SortKey) =>
    sortKey === key ? (dir === "asc" ? "ascending" : "descending") : "none";

  if (roster.length === 0) {
    return <p>{t("rosterEmpty")}</p>;
  }

  return (
    <div style={{ overflowX: "auto" }}>
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <thead>
          <tr>
            <th style={th} aria-sort={ariaSort("name")}>
              <button type="button" onClick={() => toggle("name")} style={btn}>
                {t("colName")}
              </button>
            </th>
            <th style={th}>{t("colTitle")}</th>
            <th style={thNum} aria-sort={ariaSort("DWZ")}>
              <button type="button" onClick={() => toggle("DWZ")} style={btn}>
                {t("colDwz")}
              </button>
            </th>
            <th style={thNum} aria-sort={ariaSort("FIDE_STANDARD")}>
              <button type="button" onClick={() => toggle("FIDE_STANDARD")} style={btn}>
                {t("colElo")}
              </button>
            </th>
            <th style={thNum}>{t("colRapid")}</th>
            <th style={thNum}>{t("colBlitz")}</th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((p) => {
            const href = publicProfileHref(p);
            return (
              <tr key={p.identityKey}>
                <td style={td}>{href ? <Link href={href}>{p.name}</Link> : p.name}</td>
                <td style={td}>{p.title ?? ""}</td>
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
  );
}

const th: React.CSSProperties = { textAlign: "left", padding: "8px", borderBottom: "1px solid var(--border, #ddd)" };
const thNum: React.CSSProperties = { ...th, textAlign: "right" };
const td: React.CSSProperties = { padding: "8px", borderBottom: "1px solid var(--border, #eee)" };
const tdNum: React.CSSProperties = { ...td, textAlign: "right" };
const btn: React.CSSProperties = { background: "none", border: "none", font: "inherit", cursor: "pointer", padding: 0 };
