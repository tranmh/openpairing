"use client";

import { Search } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import {
  VALID_SORTS,
  VALID_STATUSES,
  VALID_TYPES,
  type FilterState,
  type SortKey,
  type TournamentStatus,
  type TournamentType,
} from "@/lib/landing/explorer-state";
import { reconcileSearchInput } from "@/lib/landing/search-sync";

export type { FilterState };

interface LandingFilterBarProps {
  value: FilterState;
  onChange: (next: FilterState) => void;
  facets?: { byType: Record<string, number>; byStatus: Record<string, number> };
  totalFound?: number;
}

export function LandingFilterBar({ value, onChange, facets, totalFound }: LandingFilterBarProps) {
  const t = useTranslations("landing");
  const tType = useTranslations("tournamentType");
  const tStatus = useTranslations("tournament");

  const [qLocal, setQLocal] = useState(value.q);
  const lastPushedRef = useRef(value.q);
  useEffect(() => {
    const decision = reconcileSearchInput({
      local: qLocal,
      parent: value.q,
      lastPushed: lastPushedRef.current,
    });
    if (!decision) return;
    lastPushedRef.current = decision.lastPushed;
    if (decision.local !== qLocal) setQLocal(decision.local);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value.q]);
  useEffect(() => {
    if (qLocal === lastPushedRef.current) return;
    const id = setTimeout(() => {
      lastPushedRef.current = qLocal;
      onChange({ ...value, q: qLocal });
    }, 300);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qLocal]);

  const toggleArr = <T extends string>(arr: readonly T[], v: T): T[] =>
    arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v];

  const dirty =
    value.q !== "" ||
    value.types.length > 0 ||
    value.statuses.length > 0 ||
    value.sort !== "date_desc";

  return (
    <div>
      <div className="bg-toolbar">
        <h2 className="bg-h2">
          {t("explorerHeading")}
          {typeof totalFound === "number" && (
            <span className="count">{t("explorerFound", { count: totalFound })}</span>
          )}
        </h2>
        <span style={{ flex: 1 }} />
        <div className="search">
          <Search className="ic size-4" aria-hidden="true" />
          <input
            type="search"
            value={qLocal}
            onChange={(e) => setQLocal(e.target.value)}
            placeholder={t("searchPlaceholder")}
            aria-label={t("searchPlaceholder")}
          />
        </div>
        <select
          className="bg-select"
          style={{ width: 180 }}
          value={value.sort}
          onChange={(e) => onChange({ ...value, sort: e.target.value as SortKey })}
          aria-label={t("sort")}
        >
          {VALID_SORTS.map((s) => (
            <option key={s} value={s}>
              {t(`sort${pascal(s)}` as "sortDateDesc")}
            </option>
          ))}
        </select>
        {dirty && (
          <button
            type="button"
            className="bg-btn ghost sm"
            onClick={() =>
              onChange({ q: "", types: [], statuses: [], sort: "date_desc" })
            }
          >
            {t("filterReset")}
          </button>
        )}
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 20 }}>
        <ChipRow label={t("filterType")}>
          {VALID_TYPES.map((type: TournamentType) => {
            const active = value.types.includes(type);
            const count = facets?.byType[type];
            return (
              <button
                key={type}
                type="button"
                className={`bg-chip${active ? " on" : ""}`}
                aria-pressed={active}
                onClick={() => onChange({ ...value, types: toggleArr(value.types, type) })}
              >
                {tType(type)}
                {typeof count === "number" && count > 0 && <span className="n">{count}</span>}
              </button>
            );
          })}
        </ChipRow>
        <ChipRow label={t("filterStatus")}>
          {VALID_STATUSES.map((status: TournamentStatus) => {
            const active = value.statuses.includes(status);
            const count = facets?.byStatus[status];
            const label =
              status === "SETUP"
                ? tStatus("statusSetup")
                : status === "IN_PROGRESS"
                ? tStatus("statusInProgress")
                : tStatus("statusCompleted");
            return (
              <button
                key={status}
                type="button"
                className={`bg-chip${active ? " on" : ""}`}
                aria-pressed={active}
                onClick={() => onChange({ ...value, statuses: toggleArr(value.statuses, status) })}
              >
                {label}
                {typeof count === "number" && count > 0 && <span className="n">{count}</span>}
              </button>
            );
          })}
        </ChipRow>
      </div>
    </div>
  );
}

function ChipRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
      <span
        style={{
          fontFamily: "var(--bg-mono)",
          fontSize: 10,
          letterSpacing: ".14em",
          textTransform: "uppercase",
          color: "var(--bg-muted)",
          width: 64,
        }}
      >
        {label}
      </span>
      {children}
    </div>
  );
}

function pascal(s: string): string {
  return s
    .split("_")
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1).toLowerCase())
    .join("");
}
