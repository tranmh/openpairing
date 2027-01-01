"use client";

import { MapContainer, TileLayer, Marker, Popup } from "react-leaflet";
import MarkerClusterGroup from "react-leaflet-cluster";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { useTranslations } from "next-intl";
import { StatusBar, type StatusKind } from "@/components/board-grid/status-bar";
import { markerColor, type MapTournament } from "@/lib/landing/map-data";

/**
 * The actual Leaflet canvas. This module statically imports react-leaflet and
 * leaflet (which touch `window`/`document` at load) so it MUST only ever be
 * loaded through the `ssr:false` dynamic import in `landing-map.tsx` — never
 * during server rendering.
 */
export function MapCanvas({ points }: { points: MapTournament[] }) {
  const t = useTranslations("landing");

  // A divIcon sidesteps Leaflet's default marker, whose image assets break
  // under bundlers; the colored dot is driven entirely by our CSS token.
  const iconFor = ({ status, live }: MapTournament) =>
    L.divIcon({
      className: "bg-map-marker" + (live ? " live" : ""),
      html: `<span style="--c:${markerColor(status)}"></span>`,
      iconSize: [16, 16],
    });

  return (
    <MapContainer
      center={[50, 10]}
      zoom={4}
      scrollWheelZoom
      style={{ height: 480, width: "100%" }}
    >
      <TileLayer
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
      />
      <MarkerClusterGroup chunkedLoading>
        {points.map((p) => (
          <Marker key={p.id} title={p.name} position={[p.lat, p.lng]} icon={iconFor(p)}>
            <Popup>
              <strong>{p.name}</strong>
              <br />
              <StatusBar status={p.status as StatusKind} live={p.live} />
              <br />
              <a href={p.slug ? `/public/tournaments/${p.slug}` : "#"}>
                {t("viewTournament")}
              </a>
            </Popup>
          </Marker>
        ))}
      </MarkerClusterGroup>
    </MapContainer>
  );
}
