"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { OrgFilterSelects } from "@/components/rankings/org-filter-selects";
import { STATE_SLUGS } from "@/lib/rankings/presets";
import { PIPELINE_SORTS } from "@/lib/clubs/talent-pipeline-constants";
import type { VerbandOptions } from "@/lib/rankings/verband-options";

/**
 * Filter controls for the club Talent-Pipeline leaderboard — sort, state and a
 * free-text club-name search. Navigate-not-fetch like the talent-finder filter
 * bar (the table is server-rendered); every change restarts at page 1.
 */

export interface PipelineFilterValues {
  sort: string;
  state: string;
  /** DSB Landesverband entity code of the club (e.g. "C00" Württemberg). */
  lv: string;
  /** DSB Bezirk entity code of the club (e.g. "C03" Neckar-Fils). */
  bezirk: string;
  q: string;
}

/** name_asc reuses the directory's existing label; the rest are pipeline-specific. */
function sortLabelKey(sort: string): string {
  return sort === "name_asc" ? "sort_name_asc" : `sort_${sort}`;
}

export function TalentPipelineFilterBar({
  values,
  verbandOptions,
}: {
  values: PipelineFilterValues;
  verbandOptions: VerbandOptions;
}) {
  const t = useTranslations("clubs");
  const tRankings = useTranslations("rankings");
  const router = useRouter();
  const [q, setQ] = useState(values.q);

  function navigate(patch: Partial<PipelineFilterValues>) {
    const next = { ...values, q, ...patch };
    const params = new URLSearchParams();
    if (next.sort && next.sort !== "youthDelta_desc")
      params.set("sort", next.sort);
    if (next.state) params.set("state", next.state);
    if (next.lv) params.set("lv", next.lv);
    if (next.bezirk) params.set("bezirk", next.bezirk);
    if (next.q) params.set("q", next.q);
    const qs = params.toString();
    router.push(`/public/clubs/talent-pipeline${qs ? `?${qs}` : ""}`);
  }

  return (
    <form
      className="print:hidden"
      style={{
        display: "flex",
        gap: 12,
        flexWrap: "wrap",
        alignItems: "flex-end",
      }}
      onSubmit={(e) => {
        e.preventDefault();
        navigate({});
      }}
    >
      <label style={labelStyle}>
        {t("sortLabel")}
        <select
          value={values.sort}
          onChange={(e) => navigate({ sort: e.target.value })}
        >
          {PIPELINE_SORTS.map((sort) => (
            <option key={sort} value={sort}>
              {t(sortLabelKey(sort))}
            </option>
          ))}
        </select>
      </label>
      <label style={labelStyle}>
        {tRankings("filterState")}
        <select
          value={values.state}
          onChange={(e) => navigate({ state: e.target.value })}
        >
          <option value="">{tRankings("filterAny")}</option>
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
        {t("filterName")}
        <input
          value={q}
          placeholder={t("filterNamePlaceholder")}
          onChange={(e) => setQ(e.target.value)}
          onBlur={() => navigate({})}
        />
      </label>
      <button type="submit">{t("filterApply")}</button>
    </form>
  );
}

const labelStyle: React.CSSProperties = {
  display: "flex",
  flexDirection: "column",
};
