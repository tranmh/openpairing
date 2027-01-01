"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import type { LandingHighlight } from "@/lib/landing/types";
import { HIGHLIGHT_META, formatHighlightDescription } from "@/lib/landing/highlight-format";

export function HighlightsSection({ items }: { items: LandingHighlight[] }) {
  const t = useTranslations("landing");
  if (items.length === 0) return null;
  return (
    <section>
      <h2 className="bg-h3">{t("highlightsTitle")}</h2>
      <div style={{ marginTop: 14 }}>
        {items.map((it) => <HighlightRow key={it.id} item={it} />)}
      </div>
    </section>
  );
}

function HighlightRow({ item }: { item: LandingHighlight }) {
  const t = useTranslations("landing");
  const meta = HIGHLIGHT_META[item.type];
  // next-intl's `t` is overloaded with statically-known keys; the formatter
  // builds keys at runtime, so adapt it to the plain (key, vars) -> string shape.
  const translate = (key: string, vars?: Record<string, unknown>): string =>
    (t as unknown as (k: string, v?: Record<string, unknown>) => string)(key, vars);
  const description = formatHighlightDescription(item.type, item.payload, translate);
  return (
    <Link
      href={`/public/tournaments/${item.publicSlug ?? item.tournamentId}`}
      className="bg-stat-row"
      style={{ textDecoration: "none", color: "inherit" }}
    >
      <div style={{ display: "flex", alignItems: "baseline", gap: 8, minWidth: 0 }}>
        <span style={{ fontSize: "0.875rem", flexShrink: 0 }} aria-hidden="true">
          {meta.icon}
        </span>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: "0.75rem", fontWeight: 500 }}>{description}</div>
          <div
            style={{
              fontSize: "0.625rem",
              color: "var(--bg-muted)",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
              maxWidth: 200,
            }}
            title={item.tournamentName}
          >
            {item.playerName}
          </div>
        </div>
      </div>
    </Link>
  );
}
