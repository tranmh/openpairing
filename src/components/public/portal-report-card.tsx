"use client";

import { useTranslations } from "next-intl";
import { FileText } from "lucide-react";

export interface PortalReport {
  playerId: string;
  name: string;
  /** The report route; the portal cookie authorizes it. */
  href: string;
}

interface Props {
  reports: PortalReport[];
}

/**
 * "Personal report" card of a finished tournament's portal
 * (docs/plans/player-journey-bundle.md, C1): one link per player of the
 * logged-in email — the players the tournament-completed mail named.
 */
export function PortalReportCard({ reports }: Props) {
  const t = useTranslations("portal.report");
  if (!reports.length) return null;

  return (
    <div className="bg-form-card">
      <h2 style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
        <FileText className="h-5 w-5" aria-hidden="true" />
        {t("title")}
      </h2>
      <p style={{ fontSize: "0.8125rem", color: "var(--bg-muted)", lineHeight: 1.55, margin: "0 0 12px" }}>{t("hint")}</p>
      <ul style={{ display: "flex", flexDirection: "column", gap: 8, listStyle: "none", margin: 0, padding: 0 }}>
        {reports.map((r) => (
          <li
            key={r.playerId}
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              flexWrap: "wrap",
              gap: 12,
              padding: "8px 12px",
              background: "var(--bg-surface)",
              border: "1px solid var(--bg-rule)",
            }}
          >
            <span>{r.name}</span>
            <a
              href={r.href}
              target="_blank"
              rel="noopener"
              className="bg-btn link"
              aria-label={t("openFor", { name: r.name })}
            >
              {t("open")}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
