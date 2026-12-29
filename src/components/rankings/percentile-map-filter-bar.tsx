"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { OrgFilterSelects } from "@/components/rankings/org-filter-selects";
import { RANKING_TYPES } from "@/lib/rankings/ranking-types";
import { STATE_SLUGS } from "@/lib/rankings/presets";
import type { VerbandOptions } from "@/lib/rankings/verband-options";

/**
 * Filter controls for the Percentile map — rating type, state, and sex. No age
 * bracket (the whole age axis is the chart). Same navigate-not-fetch pattern as
 * TalentIndexFilterBar; the chart is server-rendered from query params.
 */

export interface PercentileMapFilterValues {
  type: string;
  state: string;
  /** DSB Landesverband entity code (e.g. "C00" Württemberg). */
  lv: string;
  /** DSB Bezirk entity code (e.g. "C03" Neckar-Fils). */
  bezirk: string;
  sex: string;
}

export function PercentileMapFilterBar({
  values,
  verbandOptions,
}: {
  values: PercentileMapFilterValues;
  verbandOptions: VerbandOptions;
}) {
  const t = useTranslations("rankings");
  const router = useRouter();

  function navigate(patch: Partial<PercentileMapFilterValues>) {
    const next = { ...values, ...patch };
    const params = new URLSearchParams();
    if (next.type && next.type !== "DWZ") params.set("type", next.type);
    if (next.state) params.set("state", next.state);
    if (next.lv) params.set("lv", next.lv);
    if (next.bezirk) params.set("bezirk", next.bezirk);
    if (next.sex) params.set("sex", next.sex);
    const qs = params.toString();
    router.push(`/public/players/percentile-map${qs ? `?${qs}` : ""}`);
  }

  return (
    <div
      className="print:hidden"
      style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "flex-end" }}
    >
      <label style={labelStyle}>
        {t("filterType")}
        <select value={values.type} onChange={(e) => navigate({ type: e.target.value })}>
          {RANKING_TYPES.map((type) => (
            <option key={type} value={type}>
              {t(`type_${type}`)}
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
