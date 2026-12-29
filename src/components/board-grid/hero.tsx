import type { ReactNode } from "react";

interface HeroProps {
  kicker?: ReactNode;
  title: ReactNode;
  crumbs?: ReactNode;
  meta?: ReactNode;
  actions?: ReactNode;
  /** When provided, becomes the right-hand column of the hero (e.g. chess board on landing). */
  rightSlot?: ReactNode;
  /** Override the bottom accent rule. Defaults to var(--bg-accent). */
  accentColor?: string;
}

export function Hero({
  kicker,
  title,
  crumbs,
  meta,
  actions,
  rightSlot,
  accentColor,
}: HeroProps) {
  if (rightSlot) {
    return (
      <div
        className="bg-hero"
        style={{
          padding: 0,
          display: "grid",
          gridTemplateColumns: "minmax(0, 1.5fr) minmax(0, 1fr)",
          borderBottomColor: accentColor,
        }}
      >
        <div style={{ padding: "44px 40px 40px" }}>
          {crumbs && <div className="crumbs">{crumbs}</div>}
          {kicker}
          <h1 style={{ marginTop: 18 }}>{title}</h1>
          {meta && (
            <div className="bg-meta dark" style={{ marginTop: 22 }}>
              {meta}
            </div>
          )}
          {actions && (
            <div style={{ marginTop: 26, display: "flex", gap: 12, flexWrap: "wrap" }}>
              {actions}
            </div>
          )}
        </div>
        <div className="hidden md:block">{rightSlot}</div>
      </div>
    );
  }
  return (
    <div className="bg-hero" style={accentColor ? { borderBottomColor: accentColor } : undefined}>
      {crumbs && <div className="crumbs">{crumbs}</div>}
      {kicker}
      <h1 style={{ marginTop: 14 }}>{title}</h1>
      {meta && (
        <div className="bg-meta dark" style={{ marginTop: 20 }}>
          {meta}
        </div>
      )}
      {actions && (
        <div style={{ marginTop: 24, display: "flex", gap: 10, flexWrap: "wrap" }}>
          {actions}
        </div>
      )}
    </div>
  );
}
