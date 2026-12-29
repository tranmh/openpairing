"use client";

import dynamic from "next/dynamic";

/**
 * Leaflet touches window/document at module load, so the canvas is loaded only
 * via this `ssr:false` dynamic import (legal only inside a Client Component).
 * Mirrors club-map.tsx. Coordinates are passed in directly from the server page
 * — no fetch needed, the Club row already carries them.
 */
const ClubLocationMapCanvas = dynamic(
  () => import("./club-location-map-canvas").then((m) => m.ClubLocationMapCanvas),
  { ssr: false, loading: () => <div style={{ height: 320 }} /> },
);

export function ClubLocationMap({
  name,
  latitude,
  longitude,
}: {
  name: string;
  latitude: number;
  longitude: number;
}) {
  return <ClubLocationMapCanvas name={name} latitude={latitude} longitude={longitude} />;
}
