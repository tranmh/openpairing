"use client";

import { useTranslations } from "next-intl";
import type { ViewMode } from "@/lib/landing/explorer-state";

interface LandingViewToggleProps {
  view: ViewMode;
  onChange: (v: ViewMode) => void;
}

/**
 * Grid ↔ Map switch for the landing explorer. Uses `aria-pressed` so screen
 * readers announce the active surface; the filter bar stays put in both modes.
 */
export function LandingViewToggle({ view, onChange }: LandingViewToggleProps) {
  const t = useTranslations("landing");
  return (
    <div className="bg-view-toggle" role="group" aria-label={t("viewGrid") + " / " + t("viewMap")}>
      <button
        type="button"
        className={`bg-btn ghost sm${view === "grid" ? " on" : ""}`}
        aria-pressed={view === "grid"}
        onClick={() => onChange("grid")}
      >
        {t("viewGrid")}
      </button>
      <button
        type="button"
        className={`bg-btn ghost sm${view === "map" ? " on" : ""}`}
        aria-pressed={view === "map"}
        onClick={() => onChange("map")}
      >
        {t("viewMap")}
      </button>
    </div>
  );
}
