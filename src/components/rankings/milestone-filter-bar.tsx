"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { MILESTONE_THRESHOLDS } from "@/lib/rankings/milestones";
import { STATE_SLUGS } from "@/lib/rankings/presets";
import { OrgFilterSelects } from "@/components/rankings/org-filter-selects";
import type { VerbandOptions } from "@/lib/rankings/verband-options";

/**
 * Filter controls for the milestone record boards — the youngest-to-X sibling
 * of TalentFilterBar (same navigate-not-fetch pattern; the table is
 * server-rendered). Threshold + type + sex + state facets plus a toggle that
 * reveals left-censored ("≤", minimum-known-age) rows, which are hidden by
 * default because their ages are only upper bounds.
 */

export interface MilestoneFilterValues {
  type: string;
  threshold: string;
  sex: string;
  state: string;
  /** DSB Landesverband entity code (e.g. "C00" Württemberg). */
  lv: string;
  /** DSB Bezirk entity code (e.g. "C03" Neckar-Fils). */
  bezirk: string;
  includeCensored: boolean;
}

const TYPES = ["DWZ", "FIDE_STANDARD", "FIDE_RAPID", "FIDE_BLITZ"] as const;

export function MilestoneFilterBar({
  values,
  verbandOptions,
}: {
  values: MilestoneFilterValues;
  verbandOptions: VerbandOptions;
}) {
  const t = useTranslations("rankings");
  const tm = useTranslations("milestones");
  const router = useRouter();

  function navigate(patch: Partial<MilestoneFilterValues>) {
    const next = { ...values, ...patch };
    const params = new URLSearchParams();
    if (next.type && next.type !== "DWZ") params.set("type", next.type);
    if (next.threshold && next.threshold !== "1800")
      params.set("threshold", next.threshold);
    if (next.sex) params.set("sex", next.sex);
    if (next.state) params.set("state", next.state);
    if (next.lv) params.set("lv", next.lv);
    if (next.bezirk) params.set("bezirk", next.bezirk);
    if (next.includeCensored) params.set("includeCensored", "true");
    // A filter change always restarts at page 1.
    const qs = params.toString();
    router.push(`/public/players/milestones${qs ? `?${qs}` : ""}`);
  }

  return (
    <div
      className="print:hidden"
      style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "flex-end" }}
    >
      <label style={labelStyle}>
        {tm("filterThreshold")}
        <select
          value={values.threshold}
          onChange={(e) => navigate({ threshold: e.target.value })}
        >
          {MILESTONE_THRESHOLDS.map((th) => (
            <option key={th} value={String(th)}>
              {th}
            </option>
          ))}
        </select>
      </label>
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
        {t("filterSex")}
        <select value={values.sex} onChange={(e) => navigate({ sex: e.target.value })}>
          <option value="">{t("filterAny")}</option>
          <option value="F">{t("sexF")}</option>
          <option value="M">{t("sexM")}</option>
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
      <label
        style={{ display: "flex", gap: 6, alignItems: "center", paddingBottom: 4 }}
      >
        <input
          type="checkbox"
          checked={values.includeCensored}
          onChange={(e) => navigate({ includeCensored: e.target.checked })}
        />
        {tm("includeCensored")}
      </label>
    </div>
  );
}

const labelStyle: React.CSSProperties = { display: "flex", flexDirection: "column" };
