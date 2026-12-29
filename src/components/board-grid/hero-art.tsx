/**
 * Decorative chessboard illustration for the landing hero
 * (`public/icons/openpairing-chess-hero.svg`, 900 × 760, transparent
 * background). The image fills the hero's right column with
 * `object-fit: contain`, so it scales with the column and keeps its
 * aspect ratio at every size.
 */
export const HERO_ART_SRC = "/icons/openpairing-chess-hero.svg";

export function HeroArt() {
  return (
    <div
      aria-hidden="true"
      style={{ position: "relative", height: "100%", minHeight: 360 }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={HERO_ART_SRC}
        alt=""
        width={900}
        height={760}
        style={{
          position: "absolute",
          inset: 0,
          width: "100%",
          height: "100%",
          padding: 16,
          boxSizing: "border-box",
          objectFit: "contain",
          objectPosition: "center",
        }}
      />
    </div>
  );
}
