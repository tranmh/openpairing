"use client";

import { useState } from "react";
import { MapPin } from "lucide-react";
import { useTranslations } from "next-intl";
import { apiFetch } from "@/lib/client/api-fetch";

/** Fills in the postal code of where the device is: asked for on click only, kept nowhere. */
export function LocateButton() {
  const t = useTranslations("nearby");
  const [state, setState] = useState<"idle" | "busy" | "failed">("idle");
  const locate = () => {
    if (!navigator.geolocation) return setState("failed");
    setState("busy");
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        void apiFetch<{ plz: string | null }>("/api/public/geo/nearest", { method: "POST", body: { lat: coords.latitude, lng: coords.longitude }, errorBody: "skip" })
          .then((res) => {
            const input = document.getElementById("plz");
            if (!res.ok || !res.data.plz || !(input instanceof HTMLInputElement)) return setState("failed");
            input.value = res.data.plz;
            input.focus();
            setState("idle");
          })
          .catch(() => setState("failed"));
      },
      () => setState("failed"),
      { maximumAge: 0, timeout: 15_000 },
    );
  };
  return (
    <div>
      <button type="button" className="bg-btn ghost" disabled={state === "busy"} onClick={locate} aria-describedby="locate-note">
        <MapPin className="h-4 w-4" aria-hidden="true" /> {t(state === "busy" ? "locating" : "locate")}
      </button>
      <small id="locate-note" role={state === "failed" ? "alert" : undefined} style={{ display: "block", marginTop: 4, fontSize: "0.6875rem", color: state === "failed" ? "var(--bg-err)" : "var(--bg-muted)" }}>
        {t(state === "failed" ? "locateFailed" : "locateNote")}
      </small>
    </div>
  );
}
