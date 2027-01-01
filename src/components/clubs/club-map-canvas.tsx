"use client";

import { MapContainer, TileLayer, Marker, Popup } from "react-leaflet";
import MarkerClusterGroup from "react-leaflet-cluster";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { useTranslations } from "next-intl";

/**
 * The Leaflet canvas for clubs. Statically imports react-leaflet/leaflet (which
 * touch window/document), so it MUST only load through the `ssr:false` dynamic
 * import in `club-map.tsx` — never on the server. Mirrors landing/map-canvas.
 */

export interface ClubMarker {
  slug: string;
  name: string;
  city: string | null;
  latitude: number;
  longitude: number;
  memberCount: number;
  avgDwz: number | null;
}

const icon = L.divIcon({
  className: "bg-map-marker",
  html: `<span style="--c:#2563eb"></span>`,
  iconSize: [16, 16],
});

export function ClubMapCanvas({ markers }: { markers: ClubMarker[] }) {
  const t = useTranslations("clubs");

  return (
    <MapContainer center={[51, 10]} zoom={6} scrollWheelZoom style={{ height: 480, width: "100%" }}>
      <TileLayer
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
      />
      <MarkerClusterGroup chunkedLoading>
        {markers.map((m) => (
          <Marker key={m.slug} title={m.name} position={[m.latitude, m.longitude]} icon={icon}>
            <Popup>
              <strong>{m.name}</strong>
              <br />
              {m.city ?? ""}
              <br />
              {t("colMembers")}: {m.memberCount}
              {m.avgDwz != null && (
                <>
                  <br />
                  {t("colAvgDwz")}: {m.avgDwz}
                </>
              )}
              <br />
              <a href={`/public/clubs/${m.slug}`}>{t("viewClub")}</a>
            </Popup>
          </Marker>
        ))}
      </MarkerClusterGroup>
    </MapContainer>
  );
}
