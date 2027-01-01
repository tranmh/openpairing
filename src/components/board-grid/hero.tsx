import type { ReactNode } from "react";

interface HeroProps {
  kicker?: ReactNode;
  title: ReactNode;
  /** The title's heading level; 2 where the page has its own h1. */
  titleLevel?: 1 | 2;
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
  titleLevel = 1,
  crumbs,
  meta,
  actions,
  rightSlot,
  accentColor,
}: HeroProps) {
  const Title = titleLevel === 2 ? "h2" : "h1";
  if (rightSlot) {
    return (
      <div
        className="bg-hero grid grid-cols-1 md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]"
        style={{ padding: 0, borderBottomColor: accentColor }}
      >
        <div className="px-4 pt-8 pb-7 md:px-10 md:pt-11 md:pb-10">
          {crumbs && <div className="crumbs">{crumbs}</div>}
          {kicker}
          <Title className="title" style={{ marginTop: 18 }}>{title}</Title>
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
      <Title className="title" style={{ marginTop: 14 }}>{title}</Title>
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
