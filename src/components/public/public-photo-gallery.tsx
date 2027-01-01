"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";

export interface GalleryPhoto {
  id: string;
  thumbUrl: string;
  fullUrl: string;
  caption: string | null;
  width: number;
  height: number;
}

/**
 * Public photo gallery: a responsive thumbnail grid with a lightbox overlay.
 * Plain <img> against same-origin /api file routes (no next/image config
 * needed). Keyboard: Esc closes, ←/→ navigate.
 */
export function PublicPhotoGallery({ photos }: { photos: GalleryPhoto[] }) {
  const t = useTranslations("tournamentImages");
  const [openIndex, setOpenIndex] = useState<number | null>(null);

  const close = useCallback(() => setOpenIndex(null), []);
  const move = useCallback(
    (delta: number) =>
      setOpenIndex((i) => (i === null ? i : (i + delta + photos.length) % photos.length)),
    [photos.length],
  );

  useEffect(() => {
    if (openIndex === null) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") close();
      else if (e.key === "ArrowRight") move(1);
      else if (e.key === "ArrowLeft") move(-1);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openIndex, close, move]);

  if (photos.length === 0) {
    return <p style={{ color: "var(--bg-muted)" }}>{t("noPhotos")}</p>;
  }

  const active = openIndex === null ? null : photos[openIndex];

  return (
    <>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fill, minmax(180px, 1fr))",
          gap: 12,
        }}
      >
        {photos.map((photo, i) => (
          <button
            key={photo.id}
            type="button"
            onClick={() => setOpenIndex(i)}
            aria-label={photo.caption ?? t("openPhoto")}
            style={{
              padding: 0,
              border: "none",
              cursor: "pointer",
              background: "var(--bg-bg2)",
              borderRadius: 8,
              overflow: "hidden",
              aspectRatio: "4 / 3",
            }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={photo.thumbUrl}
              alt={photo.caption ?? ""}
              loading="lazy"
              style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
            />
          </button>
        ))}
      </div>

      {active && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={active.caption ?? t("photo")}
          onClick={close}
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.88)",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 1000,
            padding: 24,
          }}
        >
          <button
            type="button"
            onClick={close}
            aria-label={t("close")}
            style={{
              position: "absolute",
              top: 16,
              right: 20,
              fontSize: "1.75rem",
              color: "#fff",
              background: "none",
              border: "none",
              cursor: "pointer",
            }}
          >
            ×
          </button>
          {photos.length > 1 && (
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); move(-1); }}
              aria-label={t("previous")}
              style={navBtnStyle("left")}
            >
              ‹
            </button>
          )}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={active.fullUrl}
            alt={active.caption ?? ""}
            onClick={(e) => e.stopPropagation()}
            style={{ maxWidth: "90vw", maxHeight: "80vh", objectFit: "contain" }}
          />
          {active.caption && (
            <p style={{ color: "#eee", marginTop: 14, maxWidth: "90vw", textAlign: "center" }}>
              {active.caption}
            </p>
          )}
          {photos.length > 1 && (
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); move(1); }}
              aria-label={t("next")}
              style={navBtnStyle("right")}
            >
              ›
            </button>
          )}
        </div>
      )}
    </>
  );
}

function navBtnStyle(side: "left" | "right"): React.CSSProperties {
  return {
    position: "absolute",
    [side]: 16,
    top: "50%",
    transform: "translateY(-50%)",
    fontSize: "2.75rem",
    lineHeight: 1,
    color: "#fff",
    background: "none",
    border: "none",
    cursor: "pointer",
  };
}
