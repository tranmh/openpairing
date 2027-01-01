"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import type { LiveStanding } from "@/lib/landing/types";
import { useFormat } from "@/i18n/use-format";
import { apiFetch } from "@/lib/client/api-fetch";

export function LiveTicker({ initial }: { initial: LiveStanding[] }) {
  const t = useTranslations("landing");
  const format = useFormat();
  const [items, setItems] = useState(initial);

  useEffect(() => {
    let aborted = false;
    const id = setInterval(async () => {
      try {
        const r = await apiFetch<LiveStanding[]>("/api/public/live-standings", { errorBody: "skip" });
        if (r.ok && !aborted) setItems(r.data);
      } catch {
        // ignore transient polling errors
      }
    }, 30000);
    return () => {
      aborted = true;
      clearInterval(id);
    };
  }, []);

  if (items.length === 0) return null;

  return (
    <section
      aria-label={t("liveTickerTitle")}
      style={{
        background: "var(--bg-mono-bg, #14110d)",
        borderTop: "1px solid var(--bg-line, rgba(255,255,255,.08))",
        borderBottom: "1px solid var(--bg-line, rgba(255,255,255,.08))",
        color: "var(--bg-fg-inv, #f5efe2)",
        padding: "12px 0",
      }}
    >
      <div
        className="bg-scroll-dark"
        style={{
          display: "flex",
          alignItems: "stretch",
          gap: 16,
          overflowX: "auto",
          whiteSpace: "nowrap",
          padding: "0 24px",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            flexShrink: 0,
            fontSize: "0.75rem",
            fontWeight: 700,
            letterSpacing: ".06em",
            textTransform: "uppercase",
          }}
        >
          <span
            aria-hidden="true"
            className="bgPulse"
            style={{
              width: 8,
              height: 8,
              borderRadius: "50%",
              background: "#3ecf6a",
              display: "inline-block",
            }}
          />
          {t("liveTickerTitle")}
        </div>
        {items.map((it, idx) => {
          const card = (
            <div
              style={{
                flexShrink: 0,
                minWidth: 200,
                padding: "6px 14px",
                borderLeft: "1px solid var(--bg-line, rgba(255,255,255,.12))",
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "baseline",
                  gap: 8,
                  maxWidth: 240,
                }}
              >
                <span
                  style={{
                    fontSize: "0.75rem",
                    fontWeight: 600,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                  title={it.tournamentName}
                >
                  {it.tournamentName}
                </span>
                <span
                  style={{
                    fontSize: "0.6875rem",
                    color: "var(--bg-muted-on-dark)",
                    flexShrink: 0,
                  }}
                >
                  {t("liveRoundOf", { round: it.currentRound })}
                </span>
              </div>
              <div
                style={{
                  display: "flex",
                  gap: 12,
                  marginTop: 4,
                  fontSize: "0.6875rem",
                }}
              >
                {it.top3.map((r, i) => (
                  // Ranks are tie-aware (tied leaders share rank 1), so the
                  // rank alone is not unique — key on the position instead.
                  <span key={i} style={{ color: "var(--bg-muted-on-dark)" }}>
                    <span style={{ color: "var(--bg-accent-on-dark)", fontWeight: 700 }}>
                      #{r.rank}
                    </span>{" "}
                    {r.name}{" "}
                    <span style={{ color: "var(--bg-fg-inv, #f5efe2)", fontWeight: 600 }}>
                      {format.score(r.score)}
                    </span>
                  </span>
                ))}
              </div>
            </div>
          );
          return it.publicSlug ? (
            <Link
              key={`${it.tournamentName}-${idx}`}
              href={`/public/tournaments/${it.publicSlug}`}
              style={{ textDecoration: "none", color: "inherit" }}
            >
              {card}
            </Link>
          ) : (
            <div key={`${it.tournamentName}-${idx}`}>{card}</div>
          );
        })}
      </div>
    </section>
  );
}
