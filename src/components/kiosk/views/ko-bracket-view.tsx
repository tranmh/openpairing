"use client";

import { useTranslations } from "next-intl";
import { renderStageRoundLabel } from "@/lib/stages/round-label";
import { Tag } from "@/components/board-grid/tag";
import type { KioskKoBracketSnapshot } from "@/lib/kiosk/snapshots";
import { Chess960SpChip } from "@/components/chess960/position-block";
import { MatchScore } from "@/components/match-format/match-score";
import { formatKioskResult } from "./result-format";

function isWhiteWin(result: string): boolean {
  return result === "WHITE_WIN" || result === "WHITE_WIN_FORFEIT";
}
function isBlackWin(result: string): boolean {
  return result === "BLACK_WIN" || result === "BLACK_WIN_FORFEIT";
}

const CARD: React.CSSProperties = {
  background: "var(--bg-surface)",
  border: "1px solid var(--bg-rule)",
  padding: "12px 16px",
};

const ROW: React.CSSProperties = {
  display: "flex",
  justifyContent: "space-between",
  alignItems: "baseline",
  fontSize: "0.9375rem",
  gap: 10,
};

export function KioskKoBracketView({
  snapshot,
}: {
  snapshot: KioskKoBracketSnapshot;
}) {
  const t = useTranslations("kiosk");
  // Root-scoped: bracket labels live under `knockout.roundLabel.*`.
  const tRoot = useTranslations();

  if (snapshot.rounds.length === 0) {
    return <p style={{ fontSize: "1.375rem", color: "var(--bg-muted)" }}>{t("noPairingsYet")}</p>;
  }

  if (snapshot.match?.view) return <MatchScore match={snapshot.match.view} levelIsDraw={snapshot.match.levelIsDraw} />;

  return (
    <div data-testid="kiosk-ko-bracket" style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      {snapshot.bracketFormat && (
        <p
          style={{ fontSize: "0.8125rem", letterSpacing: ".08em", color: "var(--bg-muted)", margin: 0 }}
        >
          {t("bracketFormat")}: {snapshot.bracketFormat}
          {snapshot.grandFinalMode ? ` · ${snapshot.grandFinalMode}` : ""}
        </p>
      )}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: `repeat(${snapshot.rounds.length}, minmax(220px, 1fr))`,
          gap: 18,
          overflowX: "auto",
        }}
      >
        {snapshot.rounds.map((r) => (
          <div key={r.roundNumber}>
            <h3 className="bg-h3" style={{ marginBottom: 12 }}>
              {r.stageRoundLabel ? (
                renderStageRoundLabel(r.stageRoundLabel, tRoot)
              ) : (
                <>
                  {t("round")} {r.roundNumber}
                </>
              )}
              {r.chess960Sp != null && (
                <span style={{ marginLeft: 8 }}>
                  <Chess960SpChip sp={r.chess960Sp} />
                </span>
              )}
            </h3>
            {r.matches.length === 0 ? (
              <p style={{ color: "var(--bg-muted)", fontSize: "0.875rem" }}>{t("noMatches")}</p>
            ) : (
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: 12,
                  justifyContent: "space-around",
                  height: "100%",
                }}
              >
                {r.matches.map((m, idx) => {
                  const home = m.whitePlayerName ?? m.whiteTeamName ?? "?";
                  // No black player / away team: the match is a bye.
                  const away = m.blackPlayerName ?? m.blackTeamName ?? t("bye");
                  const isTeamMatch = m.whiteTeamName !== null;
                  const resultStr = isTeamMatch ? m.result : formatKioskResult(m.result);

                  // For individual matches, we can highlight the winner.
                  // For team matches, leave equal weight (homeScore vs awayScore not exposed here).
                  const homeWin = !isTeamMatch && isWhiteWin(m.result);
                  const awayWin = !isTeamMatch && isBlackWin(m.result);

                  const boardsLive = m.boards?.some((b) => b.liveGame?.live) ?? false;
                  return (
                    <div key={`${r.roundNumber}-${idx}`} style={CARD}>
                      {(m.liveGame?.live || boardsLive) && (
                        <div style={{ marginBottom: 6 }}>
                          <Tag variant="live" dot>
                            LIVE
                          </Tag>
                        </div>
                      )}
                      {snapshot.chess960Mode === "GAME" && m.chess960Sp != null && (
                        <div style={{ marginBottom: 6 }}>
                          <Chess960SpChip sp={m.chess960Sp} />
                        </div>
                      )}
                      <div
                        style={{
                          ...ROW,
                          fontWeight: homeWin ? 700 : 400,
                          color: "var(--bg-ink)",
                        }}
                      >
                        <span>{home}</span>
                        <span
                          className="mono"
                          style={{
                            fontFamily: "var(--bg-mono)",
                            color: homeWin ? "var(--bg-accent)" : "var(--bg-muted)",
                          }}
                        >
                          {/* For team matches, render the full result on the first row */}
                          {isTeamMatch ? resultStr : homeWin ? "1" : awayWin ? "0" : resultStr.split(" — ")[0] ?? "·"}
                        </span>
                      </div>
                      <div
                        style={{
                          ...ROW,
                          marginTop: 6,
                          fontWeight: awayWin ? 700 : 400,
                          color: "var(--bg-ink)",
                        }}
                      >
                        <span>{away}</span>
                        <span
                          className="mono"
                          style={{
                            fontFamily: "var(--bg-mono)",
                            color: awayWin ? "var(--bg-accent)" : "var(--bg-muted)",
                          }}
                        >
                          {isTeamMatch ? "" : awayWin ? "1" : homeWin ? "0" : resultStr.split(" — ")[1] ?? "·"}
                        </span>
                      </div>
                      {/* Team leagues, Phase 5 review M1 / m19 (a team knockout in league mode). */}
                      {(m.report || m.official) && (
                        <div style={{ marginTop: 6, fontSize: "0.75rem", color: "var(--bg-muted)" }} data-testid="kiosk-ko-report-mark">
                          {m.report === "held" && t("resultAwaitingApproval")}
                          {m.report === "unconfirmed" && t("resultUnconfirmed")}
                          {m.report && m.official && " · "}
                          {m.official && t("officialScoreNote")}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
