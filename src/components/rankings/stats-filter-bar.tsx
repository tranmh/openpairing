"use client";

import { useRouter } from "next/navigation";
import { OrgFilterSelects } from "@/components/rankings/org-filter-selects";
import type { VerbandOptions } from "@/lib/rankings/verband-options";

/**
 * DSB-organization filter for the public stats page ("Zahlen"): Verband →
 * Bezirk, cloned from the ranking directory's filter bar. The page is
 * server-rendered, so the bar just navigates — every change pushes the merged
 * query onto /public/stats.
 */

export interface StatsFilterValues {
  /** DSB Landesverband entity code (e.g. "C00" Württemberg). */
  lv: string;
  /** DSB Bezirk entity code (e.g. "C03" Neckar-Fils). */
  bezirk: string;
}

export function StatsFilterBar({
  values,
  verbandOptions,
}: {
  values: StatsFilterValues;
  verbandOptions: VerbandOptions;
}) {
  const router = useRouter();

  function navigate(patch: Partial<StatsFilterValues>) {
    const next = { ...values, ...patch };
    const params = new URLSearchParams();
    if (next.lv) params.set("lv", next.lv);
    if (next.bezirk) params.set("bezirk", next.bezirk);
    const qs = params.toString();
    router.push(`/public/stats${qs ? `?${qs}` : ""}`);
  }

  if (verbandOptions.verbaende.length === 0) return null;

  return (
    <div
      className="print:hidden"
      style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "flex-end" }}
    >
      <OrgFilterSelects
        lv={values.lv}
        bezirk={values.bezirk}
        options={verbandOptions}
        onChange={(lv, bezirk) => navigate({ lv, bezirk })}
      />
    </div>
  );
}
