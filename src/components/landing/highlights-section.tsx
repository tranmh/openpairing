"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import type { LandingHighlight } from "@/lib/landing/types";
import { HIGHLIGHT_META, formatHighlightDescription } from "@/lib/landing/highlight-format";

export function HighlightsSection({ items }: { items: LandingHighlight[] }) {
  const t = useTranslations("landing");
  return (
    <section>
      <h3 className="bg-h3">{t("highlightsTitle")}</h3>
      <div style={{ marginTop: 14 }}>
        {items.length === 0 ? (
          <p style={{ padding: "16px 0", color: "var(--bg-muted)", fontSize: 12 }}>
            {t("highlightsEmpty")}
          </p>
        ) : (
          items.map((it) => <HighlightRow key={it.id} item={it} />)
        )}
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
      href={item.publicSlug ? `/public/tournaments/${item.publicSlug}` : "#"}
      className="bg-stat-row"
      style={{ textDecoration: "none", color: "inherit" }}
    >
      <div style={{ display: "flex", alignItems: "baseline", gap: 8, minWidth: 0 }}>
        <span style={{ fontSize: 14, flexShrink: 0 }} aria-hidden="true">
          {meta.icon}
        </span>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 12, fontWeight: 500 }}>{description}</div>
          <div
            style={{
              fontFamily: "var(--bg-mono)",
              fontSize: 10,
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
