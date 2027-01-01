"use client";

import { useTranslations } from "next-intl";
import type { KioskLatestResultsSnapshot } from "@/lib/kiosk/snapshots";
import { formatKioskResult } from "./result-format";

const ITEM: React.CSSProperties = {
  border: "1px solid var(--bg-rule)",
  background: "var(--bg-surface)",
  padding: "18px 20px",
  fontSize: "1.375rem",
  display: "flex",
  alignItems: "baseline",
  justifyContent: "space-between",
  gap: 16,
};

const META: React.CSSProperties = {
  fontSize: "0.8125rem",
  letterSpacing: ".06em",
  color: "var(--bg-muted)",
  marginRight: 10,
};

export function KioskLatestResultsView({
  snapshot,
}: {
  snapshot: KioskLatestResultsSnapshot;
}) {
  const t = useTranslations("kiosk");

  if (snapshot.entries.length === 0) {
    return <p style={{ fontSize: "1.375rem", color: "var(--bg-muted)" }}>{t("noResultsYet")}</p>;
  }

  return (
    <ul
      data-testid="kiosk-latest-results"
      style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 10 }}
    >
      {snapshot.entries.map((entry) => {
        if (entry.kind === "team-match") {
          return (
            <li key={entry.pairingId} style={ITEM}>
              <span>
                <span style={META}>R{entry.roundNumber}</span>
                {entry.homeTeamName}{" "}
                <span style={{ color: "var(--bg-muted)" }}>vs</span>{" "}
                {entry.awayTeamName ?? t("bye")}
              </span>
              <span className="mono" style={{ fontFamily: "var(--bg-mono)", fontWeight: 700 }}>
                {entry.homeScore} — {entry.awayScore}
                {/* Team leagues, Phase 5 review M1: a captain's result not approved yet. */}
                {entry.report === "unconfirmed" && (
                  <span style={{ ...META, marginLeft: 8 }} data-testid="kiosk-result-unconfirmed">
                    {t("resultUnconfirmed")}
                  </span>
                )}
              </span>
            </li>
          );
        }
        return (
          <li key={entry.pairingId} style={ITEM}>
            <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              <span style={META}>
                R{entry.roundNumber} · {t("board")} {entry.boardNumber}
              </span>
              {entry.whitePlayerName}{" "}
              <span style={{ color: "var(--bg-muted)" }}>vs</span>{" "}
              {entry.blackPlayerName ?? t("bye")}
            </span>
            <span
              className="mono"
              style={{ fontFamily: "var(--bg-mono)", fontWeight: 700, whiteSpace: "nowrap" }}
            >
              {entry.encounterScore ?? formatKioskResult(entry.result)}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
