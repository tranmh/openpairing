"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Copy } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ActivityItem, LandingHighlight, LeaderboardEntry } from "@/lib/landing/types";
import { HighlightsSection } from "@/components/landing/highlights-section";

interface LandingSidebarProps {
  activity: ActivityItem[];
  leaderboards: LeaderboardEntry[];
  highlights: LandingHighlight[];
}

export function LandingSidebar({ activity, leaderboards, highlights }: LandingSidebarProps) {
  return (
    <aside style={{ display: "flex", flexDirection: "column", gap: 28 }}>
      <HighlightsSection items={highlights} />
      <ActivitySection items={activity} />
      <LeaderboardSection items={leaderboards} />
      <SubscribeSection />
      <NewTournamentCta />
    </aside>
  );
}

function ActivitySection({ items }: { items: ActivityItem[] }) {
  const t = useTranslations("landing");
  return (
    <section>
      <h3 className="bg-h3">{t("activityTitle")}</h3>
      <div style={{ marginTop: 14 }}>
        {items.length === 0 ? (
          <p style={{ padding: "16px 0", color: "var(--bg-muted)", fontSize: 12 }}>
            {t("activityEmpty")}
          </p>
        ) : (
          items.map((it, idx) => (
            <ActivityRow key={`${it.tournamentId}-${it.type}-${idx}`} item={it} />
          ))
        )}
      </div>
    </section>
  );
}

function ActivityRow({ item }: { item: ActivityItem }) {
  const t = useTranslations("landing");
  let label: string;
  switch (item.type) {
    case "TOURNAMENT_CREATED":
      label = t("activityCreated");
      break;
    case "TOURNAMENT_COMPLETED":
      label = t("activityCompleted");
      break;
    case "ROUND_COMPLETED":
      label = t("activityRoundCompleted", { round: item.roundNumber ?? "" });
      break;
    case "REGISTRATION_OPENED":
      label = t("activityRegistrationOpened");
      break;
  }
  return (
    <Link
      href={`/public/tournaments/${item.publicSlug}`}
      className="bg-stat-row"
      style={{ textDecoration: "none", color: "inherit" }}
    >
      <div>
        <div style={{ fontSize: 12, fontWeight: 500 }}>{label}</div>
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
          {item.tournamentName}
        </div>
      </div>
      <span style={{ fontFamily: "var(--bg-mono)", fontSize: 10, color: "var(--bg-muted)" }}>
        {new Date(item.at).toLocaleDateString(undefined, { month: "numeric", day: "numeric" })}
      </span>
    </Link>
  );
}

function LeaderboardSection({ items }: { items: LeaderboardEntry[] }) {
  const t = useTranslations("landing");
  return (
    <section>
      <h3 className="bg-h3">{t("leaderboardsTitle")}</h3>
      <div style={{ marginTop: 14 }}>
        {items.length === 0 ? (
          <p style={{ padding: "16px 0", color: "var(--bg-muted)", fontSize: 12 }}>
            {t("leaderboardsEmpty")}
          </p>
        ) : (
          items.map((p, idx) => (
            <div key={p.playerId} className="bg-stat-row">
              <div style={{ display: "flex", alignItems: "baseline", gap: 8, minWidth: 0 }}>
                <span
                  style={{
                    fontFamily: "var(--bg-mono)",
                    fontSize: 10,
                    color: idx < 3 ? "var(--bg-accent)" : "var(--bg-muted)",
                    fontWeight: idx < 3 ? 700 : 400,
                    width: 18,
                    flexShrink: 0,
                  }}
                >
                  {idx + 1}
                </span>
                <span
                  style={{
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                    fontSize: 13,
                    minWidth: 0,
                  }}
                  title={p.name}
                >
                  {p.name}
                </span>
              </div>
              <span
                className="mono v"
                style={{ fontFamily: "var(--bg-mono)", fontWeight: 600, flexShrink: 0 }}
              >
                {p.points.toFixed(1)}
                <span
                  style={{ color: "var(--bg-muted)", fontSize: 9, marginLeft: 2, fontWeight: 400 }}
                >
                  P
                </span>
              </span>
            </div>
          ))
        )}
      </div>
    </section>
  );
}

function SubscribeSection() {
  const t = useTranslations("landing");
  const [copied, setCopied] = useState<string | null>(null);
  const [origin, setOrigin] = useState("");
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read window.location once after hydration to build absolute feed URLs
    if (typeof window !== "undefined") setOrigin(window.location.origin);
  }, []);
  const icalUrl = `${origin}/api/public/tournaments.ics`;
  const rssUrl = `${origin}/api/public/tournaments.rss`;
  const handleCopy = async (url: string, key: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(key);
      setTimeout(() => setCopied(null), 1500);
    } catch {
      // ignore
    }
  };
  return (
    <section>
      <h3 className="bg-h3">{t("subscribeTitle")}</h3>
      <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 14 }}>
        <div style={{ display: "flex", gap: 6 }}>
          <a href="/api/public/tournaments.ics" className="bg-btn ghost sm" style={{ flex: 1 }}>
            {t("subscribeIcalLabel")}
          </a>
          <button
            type="button"
            className="bg-btn ghost sm"
            onClick={() => handleCopy(icalUrl, "ical")}
            aria-label={t("subscribeCopy")}
          >
            {copied === "ical" ? "✓" : <Copy className="size-3.5" aria-hidden="true" />}
          </button>
        </div>
        <div style={{ display: "flex", gap: 6 }}>
          <a href="/api/public/tournaments.rss" className="bg-btn ghost sm" style={{ flex: 1 }}>
            {t("subscribeRssLabel")}
          </a>
          <button
            type="button"
            className="bg-btn ghost sm"
            onClick={() => handleCopy(rssUrl, "rss")}
            aria-label={t("subscribeCopy")}
          >
            {copied === "rss" ? "✓" : <Copy className="size-3.5" aria-hidden="true" />}
          </button>
        </div>
      </div>
    </section>
  );
}

function NewTournamentCta() {
  const t = useTranslations("landing");
  return (
    <section>
      <h3 className="bg-h3">{t("newTournamentTitle")}</h3>
      <div style={{ marginTop: 12 }}>
        <Link
          href="/tournaments/new"
          className="bg-btn acc"
          style={{ width: "100%", display: "inline-flex" }}
        >
          {t("createTournamentCta")}
        </Link>
        <p
          style={{
            fontFamily: "var(--bg-mono)",
            fontSize: 11,
            color: "var(--bg-muted)",
            marginTop: 10,
            lineHeight: 1.5,
            letterSpacing: ".02em",
          }}
          dangerouslySetInnerHTML={{ __html: t("newTournamentBlurb") }}
        />
      </div>
    </section>
  );
}
