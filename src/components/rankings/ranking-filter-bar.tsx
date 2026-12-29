"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { OrgFilterSelects } from "@/components/rankings/org-filter-selects";
import { AGE_BRACKETS } from "@/lib/rankings/age-brackets";
import { STATE_SLUGS } from "@/lib/rankings/presets";
import type { VerbandOptions } from "@/lib/rankings/verband-options";

/**
 * Filter controls for the ranking directory. The table itself is
 * server-rendered (SEO), so instead of fetching client-side this bar just
 * navigates: every change pushes the merged query onto the DYNAMIC page
 * (/public/players/rankings) — also when the user refines a preset landing,
 * which keeps the canonical preset URLs pristine for crawlers.
 */

export interface RankingFilterValues {
  type: string;
  federation: string;
  state: string;
  /** DSB Landesverband entity code (e.g. "C00" Württemberg). */
  lv: string;
  /** DSB Bezirk entity code (e.g. "C03" Neckar-Fils). */
  bezirk: string;
  city: string;
  /** Club slug carried by deep links from club pages. */
  club: string;
  /** Free-text club-name filter. */
  verein: string;
  ageBracket: string;
  sex: string;
  includeInactive: boolean;
}

const TYPES = ["DWZ", "FIDE_STANDARD", "FIDE_RAPID", "FIDE_BLITZ"] as const;

export function RankingFilterBar({
  values,
  verbandOptions,
}: {
  values: RankingFilterValues;
  verbandOptions: VerbandOptions;
}) {
  const t = useTranslations("rankings");
  const router = useRouter();

  function navigate(patch: Partial<RankingFilterValues>) {
    const next = { ...values, ...patch };
    const params = new URLSearchParams();
    if (next.type && next.type !== "DWZ") params.set("type", next.type);
    if (next.federation) params.set("federation", next.federation);
    if (next.state) params.set("state", next.state);
    if (next.lv) params.set("lv", next.lv);
    if (next.bezirk) params.set("bezirk", next.bezirk);
    if (next.city) params.set("city", next.city);
    if (next.club) params.set("club", next.club);
    if (next.verein) params.set("verein", next.verein);
    if (next.ageBracket) params.set("ageBracket", next.ageBracket);
    if (next.sex) params.set("sex", next.sex);
    if (next.includeInactive) params.set("includeInactive", "true");
    // A filter change always restarts at page 1.
    const qs = params.toString();
    router.push(`/public/players/rankings${qs ? `?${qs}` : ""}`);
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
        {t("filterCity")}
        <input
          defaultValue={values.city}
          onBlur={(e) => {
            if (e.target.value.trim() !== values.city) {
              navigate({ city: e.target.value.trim() });
            }
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              navigate({ city: (e.target as HTMLInputElement).value.trim() });
            }
          }}
        />
      </label>
      <label style={labelStyle}>
        {t("filterVerein")}
        <input
          defaultValue={values.verein}
          onBlur={(e) => {
            if (e.target.value.trim() !== values.verein) {
              navigate({ verein: e.target.value.trim() });
            }
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              navigate({ verein: (e.target as HTMLInputElement).value.trim() });
            }
          }}
        />
      </label>
      <label style={labelStyle}>
        {t("filterAgeBracket")}
        <select
          value={values.ageBracket}
          onChange={(e) => navigate({ ageBracket: e.target.value })}
        >
          <option value="">{t("filterAny")}</option>
          {AGE_BRACKETS.map((bracket) => (
            <option key={bracket} value={bracket}>
              {bracket.startsWith("U")
                ? bracket
                : t("seniorsOption", { age: bracket.slice(1) })}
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
      <label style={{ display: "flex", alignItems: "center", gap: 6 }}>
        <input
          type="checkbox"
          checked={values.includeInactive}
          onChange={(e) => navigate({ includeInactive: e.target.checked })}
        />
        {t("filterIncludeInactive")}
      </label>
    </div>
  );
}

const labelStyle: React.CSSProperties = { display: "flex", flexDirection: "column" };
