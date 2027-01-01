"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Copy } from "lucide-react";
import { useTranslations } from "next-intl";
import { useFormat } from "@/i18n/use-format";
import type { ActivityItem, LandingHighlight } from "@/lib/landing/types";
import { groupActivity, type ActivityGroup } from "@/lib/landing/group-activity";
import { HighlightsSection } from "@/components/landing/highlights-section";

interface LandingSidebarProps {
  activity: ActivityItem[];
  highlights: LandingHighlight[];
}

export function LandingSidebar({ activity, highlights }: LandingSidebarProps) {
  return (
    <aside style={{ display: "flex", flexDirection: "column", gap: 28 }}>
      <HighlightsSection items={highlights} />
      <ActivitySection items={activity} />
      <SubscribeSection />
      <NewTournamentCta />
    </aside>
  );
}

function ActivitySection({ items }: { items: ActivityItem[] }) {
  const t = useTranslations("landing");
  return (
    <section>
      <h2 className="bg-h3">{t("activityTitle")}</h2>
      <div style={{ marginTop: 6 }}>
        {items.length === 0 ? (
          <p style={{ padding: "16px 0", color: "var(--bg-muted)", fontSize: "0.75rem" }}>
            {t("activityEmpty")}
          </p>
        ) : (
          groupActivity(items).map((group) => <ActivityGroupRow key={group.tournamentId} group={group} />)
        )}
      </div>
    </section>
  );
}

function ActivityGroupRow({ group }: { group: ActivityGroup }) {
  const t = useTranslations("landing");
  const format = useFormat();
  const labelOf = (item: ActivityItem): string => {
    switch (item.type) {
      case "TOURNAMENT_CREATED":
        return t("activityCreated");
      case "TOURNAMENT_COMPLETED":
        return t("activityCompleted");
      case "ROUND_COMPLETED":
        return t("activityRoundCompleted", { round: item.roundNumber ?? "" });
      case "REGISTRATION_OPENED":
        return t("activityRegistrationOpened");
    }
  };
  return (
    <div className="landing-activity">
      <Link href={`/public/tournaments/${group.publicSlug}`}>{group.tournamentName}</Link>
      <ul>
        {group.items.map((item, idx) => (
          <li key={`${item.type}-${item.roundNumber ?? ""}-${idx}`}>
            <span>{labelOf(item)}</span>
            <span>{format.instantDayMonth(item.at)}</span>
          </li>
        ))}
      </ul>
    </div>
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
      <h2 className="bg-h3">{t("subscribeTitle")}</h2>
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
      <h2 className="bg-h3">{t("newTournamentTitle")}</h2>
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
            fontSize: "0.6875rem",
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
