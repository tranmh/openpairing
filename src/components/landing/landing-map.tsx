"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { useTranslations } from "next-intl";
import type { FilterState } from "@/lib/landing/explorer-state";
import type { MapResponse } from "@/lib/landing/types";
import { apiFetch } from "@/lib/client/api-fetch";

/**
 * Leaflet touches `window`/`document` at module load, so the canvas can never
 * render on the server. `ssr:false` is only legal inside a Client Component —
 * hence the "use client" at the top of this wrapper. The Leaflet JS + CSS are
 * only fetched once this component mounts (i.e. when the user switches to map).
 */
const MapCanvas = dynamic(
  () => import("./map-canvas").then((m) => m.MapCanvas),
  { ssr: false, loading: () => <div className="bg-map-skeleton" /> },
);

export function LandingMap({ filter }: { filter: FilterState }) {
  const t = useTranslations("landing");
  const [data, setData] = useState<MapResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  // Re-fetch whenever the active filter changes. The map endpoint only takes
  // q/type/status — no sort or page (every matching pin is shown, up to cap).
  const filterKey = JSON.stringify([
    filter.q,
    [...filter.types].sort(),
    [...filter.statuses].sort(),
  ]);

  // Reset loading + error while rendering when the filter changes (instead of
  // a synchronous setState in the fetch effect); the mount values already
  // match the reset state.
  const [prevFilterKey, setPrevFilterKey] = useState(filterKey);
  if (filterKey !== prevFilterKey) {
    setPrevFilterKey(filterKey);
    setLoading(true);
    setError(false);
  }

  useEffect(() => {
    let cancelled = false;
    const params = new URLSearchParams();
    if (filter.q) params.set("q", filter.q);
    if (filter.types.length) params.set("type", filter.types.join(","));
    if (filter.statuses.length) params.set("status", filter.statuses.join(","));
    const qs = params.toString();
    apiFetch<MapResponse>(`/api/public/tournaments/map${qs ? `?${qs}` : ""}`, { errorBody: "skip" })
      .then((r) => (r.ok ? r.data : Promise.reject(new Error("fetch failed"))))
      .then((d: MapResponse) => {
        if (!cancelled) setData(d);
      })
      .catch(() => {
        if (!cancelled) setError(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterKey]);

  if (loading) return <div className="bg-map-skeleton" />;

  if (error || !data || data.points.length === 0) {
    return <p className="bg-empty">{t("mapWithoutCoords")}</p>;
  }

  return (
    <>
      <MapCanvas points={data.points} />
      {data.capped && (
        <p className="bg-map-cap-note">
          {t("mapCapped", { returned: data.returned, matched: data.matched })}
        </p>
      )}
    </>
  );
}
