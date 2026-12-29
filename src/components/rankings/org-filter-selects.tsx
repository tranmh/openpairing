"use client";

import { useTranslations } from "next-intl";
import type { VerbandOptions } from "@/lib/rankings/verband-options";

/**
 * The dependent Verband → Bezirk select pair shared by every public ranking
 * filter bar (rankings, talents, talent-index, percentile-map, perf-gap,
 * milestones, stats, club talent pipeline).
 *
 * Renders nothing while the Verband table is empty (no DWZ import yet). Once
 * a Verband is chosen the Bezirk select stays visible even when that
 * Landesverband has no Bezirke (e.g. Berlin — its clubs hang directly under
 * the LV): it renders disabled with an explanatory option instead of
 * vanishing, so the facet doesn't look broken.
 */
export function OrgFilterSelects({
  lv,
  bezirk,
  options,
  onChange,
}: {
  /** Selected DSB Landesverband entity code (e.g. "C00" Württemberg). */
  lv: string;
  /** Selected DSB Bezirk entity code (e.g. "C03" Neckar-Fils). */
  bezirk: string;
  options: VerbandOptions;
  /** Receives the full new pair — switching the Verband resets the Bezirk. */
  onChange: (lv: string, bezirk: string) => void;
}) {
  const t = useTranslations("rankings");
  const bezirke = lv ? (options.bezirkeByVerband[lv] ?? []) : [];

  if (options.verbaende.length === 0) return null;

  return (
    <>
      <label style={labelStyle}>
        {t("filterVerband")}
        <select value={lv} onChange={(e) => onChange(e.target.value, "")}>
          <option value="">{t("filterAny")}</option>
          {options.verbaende.map((v) => (
            <option key={v.code} value={v.code}>
              {v.name}
            </option>
          ))}
        </select>
      </label>
      {lv && (
        <label style={labelStyle}>
          {t("filterBezirk")}
          <select
            value={bezirk}
            disabled={bezirke.length === 0}
            onChange={(e) => onChange(lv, e.target.value)}
          >
            {bezirke.length === 0 ? (
              <option value="">{t("filterNoBezirke")}</option>
            ) : (
              <>
                <option value="">{t("filterAny")}</option>
                {bezirke.map((b) => (
                  <option key={b.code} value={b.code}>
                    {b.name}
                  </option>
                ))}
              </>
            )}
          </select>
        </label>
      )}
    </>
  );
}

const labelStyle: React.CSSProperties = { display: "flex", flexDirection: "column" };
