"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { useTranslations } from "next-intl";
import type { ClubMarker } from "./club-map-canvas";
import { apiFetch } from "@/lib/client/api-fetch";

/**
 * Leaflet touches window/document at module load, so the canvas is loaded only
 * via this `ssr:false` dynamic import (legal only inside a Client Component).
 * Mirrors the landing-map wrapper. Fetches markers for the current filters.
 */
const ClubMapCanvas = dynamic(
  () => import("./club-map-canvas").then((m) => m.ClubMapCanvas),
  { ssr: false, loading: () => <div style={{ height: 480 }} /> },
);

export function ClubMap({
  q,
  postalCode,
  city,
}: {
  q: string;
  postalCode: string;
  city: string;
}) {
  const t = useTranslations("clubs");
  const [markers, setMarkers] = useState<ClubMarker[] | null>(null);
  const [error, setError] = useState(false);

  // The map mirrors the active list filters so narrowing the search narrows the
  // pins in lock-step. With no filters, every coordinate-bearing club is shown.
  const filterKey = `${q}|${postalCode}|${city}`;

  useEffect(() => {
    let cancelled = false;
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (postalCode) params.set("postalCode", postalCode);
    if (city) params.set("city", city);
    const qs = params.toString();
    apiFetch<{ clubs: unknown }>(`/api/public/clubs/map${qs ? `?${qs}` : ""}`, { errorBody: "skip" })
      .then((r) => (r.ok ? r.data : Promise.reject(new Error("fetch failed"))))
      .then((d) => {
        if (!cancelled) {
          setMarkers(d.clubs as ClubMarker[]);
          setError(false);
        }
      })
      .catch(() => {
        if (!cancelled) setError(true);
      });
    return () => {
      cancelled = true;
    };
    // filterKey already encodes q/postalCode/city — re-fetch when any changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterKey]);

  if (error) return <p>{t("mapError")}</p>;
  if (!markers) return <div style={{ height: 480 }} />;
  if (markers.length === 0) return <p>{t("mapEmpty")}</p>;

  return <ClubMapCanvas markers={markers} />;
}
