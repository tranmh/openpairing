"use client";

import { MapContainer, TileLayer, Marker, Popup } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

/**
 * Single-club Leaflet canvas: one marker centered on the club. Statically imports
 * react-leaflet/leaflet (which touch window/document), so it MUST only load through
 * the `ssr:false` dynamic import in `club-location-map.tsx` — never on the server.
 * Mirrors club-map-canvas, minus the cluster group (only one point).
 */

const icon = L.divIcon({
  className: "bg-map-marker",
  html: `<span style="--c:#2563eb"></span>`,
  iconSize: [16, 16],
});

export function ClubLocationMapCanvas({
  name,
  latitude,
  longitude,
}: {
  name: string;
  latitude: number;
  longitude: number;
}) {
  return (
    <MapContainer
      center={[latitude, longitude]}
      zoom={13}
      scrollWheelZoom
      style={{ height: 320, width: "100%" }}
    >
      <TileLayer
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
      />
      <Marker position={[latitude, longitude]} title={name} icon={icon}>
        <Popup>
          <strong>{name}</strong>
        </Popup>
      </Marker>
    </MapContainer>
  );
}
