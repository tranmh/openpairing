"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { OrgFilterSelects } from "@/components/rankings/org-filter-selects";
import { YOUTH_BRACKETS } from "@/lib/rankings/age-brackets";
import { TALENT_WINDOWS } from "@/lib/rankings/ranking-types";
import { STATE_SLUGS } from "@/lib/rankings/presets";
import type { VerbandOptions } from "@/lib/rankings/verband-options";

/**
 * Filter controls for the talent finder — the youth-only sibling of
 * RankingFilterBar (same navigate-not-fetch pattern; the table is
 * server-rendered). No city/federation/inactive facets: the finder ranks by
 * percentile development, which only exists for players on the active lists.
 */

export interface TalentFilterValues {
  type: string;
  window: string;
  ageBracket: string;
  state: string;
  /** DSB Landesverband entity code (e.g. "C00" Württemberg). */
  lv: string;
  /** DSB Bezirk entity code (e.g. "C03" Neckar-Fils). */
  bezirk: string;
  sex: string;
}

const TYPES = ["DWZ", "FIDE_STANDARD", "FIDE_RAPID", "FIDE_BLITZ"] as const;

export function TalentFilterBar({
  values,
  verbandOptions,
}: {
  values: TalentFilterValues;
  verbandOptions: VerbandOptions;
}) {
  const t = useTranslations("rankings");
  const router = useRouter();

  function navigate(patch: Partial<TalentFilterValues>) {
    const next = { ...values, ...patch };
    const params = new URLSearchParams();
    if (next.type && next.type !== "DWZ") params.set("type", next.type);
    if (next.window && next.window !== "12m")
      params.set("window", next.window);
    if (next.ageBracket && next.ageBracket !== "U25")
      params.set("ageBracket", next.ageBracket);
    if (next.state) params.set("state", next.state);
    if (next.lv) params.set("lv", next.lv);
    if (next.bezirk) params.set("bezirk", next.bezirk);
    if (next.sex) params.set("sex", next.sex);
    // A filter change always restarts at page 1.
    const qs = params.toString();
    router.push(`/public/players/talents${qs ? `?${qs}` : ""}`);
  }

  return (
    <div
      className="print:hidden"
      style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "flex-end" }}
    >
      <label style={labelStyle}>
        {t("filterType")}
        <select value={values.type} onChange={(e) => navigate({ type: e.target.value })}>
          {TYPES.map((type) => (
            <option key={type} value={type}>
              {t(`type_${type}`)}
            </option>
          ))}
        </select>
      </label>
      <label style={labelStyle}>
        {t("filterWindow")}
        <select
          value={values.window}
          onChange={(e) => navigate({ window: e.target.value })}
        >
          {TALENT_WINDOWS.map((w) => (
            <option key={w} value={w}>
              {t(`window_${w}`)}
            </option>
          ))}
        </select>
      </label>
      <label style={labelStyle}>
        {t("filterAgeBracket")}
        <select
          value={values.ageBracket}
          onChange={(e) => navigate({ ageBracket: e.target.value })}
        >
          {YOUTH_BRACKETS.map((bracket) => (
            <option key={bracket} value={bracket}>
              {bracket}
            </option>
          ))}
        </select>
      </label>
      <label style={labelStyle}>
        {t("filterState")}
        <select value={values.state} onChange={(e) => navigate({ state: e.target.value })}>
          <option value="">{t("filterAny")}</option>
          {Object.values(STATE_SLUGS).map((state) => (
            <option key={state} value={state}>
              {state}
            </option>
          ))}
        </select>
      </label>
      <OrgFilterSelects
        lv={values.lv}
        bezirk={values.bezirk}
        options={verbandOptions}
        onChange={(lv, bezirk) => navigate({ lv, bezirk })}
      />
      <label style={labelStyle}>
        {t("filterSex")}
        <select value={values.sex} onChange={(e) => navigate({ sex: e.target.value })}>
          <option value="">{t("filterAny")}</option>
          <option value="F">{t("sexF")}</option>
          <option value="M">{t("sexM")}</option>
        </select>
      </label>
    </div>
  );
}

const labelStyle: React.CSSProperties = { display: "flex", flexDirection: "column" };
