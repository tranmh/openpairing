/**
 * Pure helpers for the landing tournament map view.
 *
 * Kept free of React/Leaflet so they are unit-testable in plain Node (the
 * project's vitest runs without jsdom). The map UI imports from here.
 */

import type { MapTournament } from "./types";

export type { MapTournament };

/**
 * Hard ceiling on markers returned by the map endpoint. Past a few thousand
 * pins the cluster layer stops being useful and the payload bloats; we cap and
 * surface a "showing N of M" note rather than silently truncating.
 */
export const MAP_CAP = 2000;

/**
 * True only when BOTH coordinates are present finite numbers. Note that 0 is a
 * valid coordinate (Greenwich / equator), so this checks for null explicitly
 * rather than relying on truthiness.
 */
export function hasCoords(t: {
  latitude: number | null;
  longitude: number | null;
}): boolean {
  return (
    t.latitude != null &&
    t.longitude != null &&
    typeof t.latitude === "number" &&
    typeof t.longitude === "number"
  );
}

/**
 * CSS custom-property color for a marker, keyed on tournament status. Falls
 * back to the board-green accent for any unknown status.
 */
export function markerColor(status: string): string {
  switch (status) {
    case "IN_PROGRESS":
      return "var(--bg-live)";
    case "SETUP":
      return "var(--bg-warn)";
    case "COMPLETED":
      return "var(--bg-muted)";
    default:
      return "var(--bg-accent)";
  }
}

/**
 * Project a tournament DB row onto the lean map wire shape, or null when it
 * lacks coordinates (so the caller can filter it out).
 */
export function toMapTournament(row: {
  id: string;
  name: string;
  publicSlug: string | null;
  latitude: number | null;
  longitude: number | null;
  status: string;
  type: string;
  live?: boolean;
}): MapTournament | null {
  if (!hasCoords(row)) return null;
  return {
    id: row.id,
    name: row.name,
    slug: row.publicSlug,
    lat: row.latitude!,
    lng: row.longitude!,
    status: row.status,
    type: row.type,
    ...(row.live ? { live: true } : {}),
  };
}
