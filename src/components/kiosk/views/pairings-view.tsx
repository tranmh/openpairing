"use client";

import { useFormatter, useTranslations } from "next-intl";
import { renderStageRoundLabel } from "@/lib/stages/round-label";
import { Tag } from "@/components/board-grid/tag";
import type {
  KioskPairingsSnapshot,
  KioskPairingRowIndividual,
  KioskChess960Info,
  KioskMatchFacts,
} from "@/lib/kiosk/snapshots";
import { Chess960PositionBlock, Chess960SpChip } from "@/components/chess960/position-block";
import { formatKioskResult } from "./result-format";
import { LEAGUE_TIME_ZONE } from "@/lib/league/match-facts";

const HEAD_FS: React.CSSProperties = { fontSize: "0.75rem" };
const CELL: React.CSSProperties = { padding: "18px 14px" };

function boardBadge(n: number | string) {
  return (
    <span
      className="rank"
      style={{
        background: "var(--bg-accent)",
        color: "var(--bg-inv)",
        padding: "4px 10px",
        minWidth: 30,
        textAlign: "center",
        display: "inline-block",
        fontFamily: "var(--bg-mono)",
        fontSize: "1rem",
        fontWeight: 600,
      }}
    >
      {n}
    </span>
  );
}

function shell(children: React.ReactNode) {
  return (
    <div style={{ border: "1px solid var(--bg-rule)", background: "var(--bg-surface)" }}>
      {children}
    </div>
  );
}

function chess960Banner(chess960: KioskChess960Info | null) {
  if (!chess960 || chess960.sp === null) return null;
  return <Chess960PositionBlock sp={chess960.sp} />;
}

function IndividualTable({
  pairings,
  testId,
  showSp = false,
}: {
  pairings: KioskPairingRowIndividual[];
  testId?: string;
  showSp?: boolean;
}) {
  const t = useTranslations("kiosk");
  return (
    <table className="bg-table" data-testid={testId} style={{ fontSize: "1.375rem" }}>
      <thead>
        <tr>
          <th style={{ ...HEAD_FS, width: 90 }}>{t("board")}</th>
          <th style={HEAD_FS}>{t("white")}</th>
          <th style={{ ...HEAD_FS, width: 200, textAlign: "center" }}>{t("result")}</th>
          <th style={HEAD_FS}>{t("black")}</th>
        </tr>
      </thead>
      <tbody>
        {pairings.map((p) => {
          const isDraw = p.result === "DRAW";
          const cellColor = p.blackPlayer && isDraw ? "var(--bg-muted)" : "var(--bg-ink)";
          return (
            <tr key={p.id}>
              <td style={CELL}>
                {boardBadge(p.boardNumber)}
                {showSp && p.blackPlayer && p.chess960Sp != null && (
                  <span style={{ marginLeft: 8 }}>
                    <Chess960SpChip sp={p.chess960Sp} />
                  </span>
                )}
              </td>
              <td style={{ ...CELL, fontWeight: 500 }}>{p.whitePlayer.name}</td>
              <td
                className="num center"
                style={{ ...CELL, fontWeight: 600, color: cellColor, textAlign: "center" }}
              >
                {p.blackPlayer ? (p.encounterScore ?? formatKioskResult(p.result)) : "BYE"}
                {p.liveGame?.live && (
                  <span style={{ marginLeft: 8 }}>
                    <Tag variant="live" dot>
                      LIVE
                    </Tag>
                  </span>
                )}
              </td>
              <td style={{ ...CELL, fontWeight: 500 }}>{p.blackPlayer?.name ?? "—"}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

export function KioskPairingsView({ snapshot }: { snapshot: KioskPairingsSnapshot }) {
  const t = useTranslations("kiosk");
  // Root-scoped translator: a stage round label resolves `stages.roundLabel.*` for
  // score rounds and `knockout.roundLabel.*` for bracket rounds.
  const tRoot = useTranslations();

  // Multi-stage pipeline only. A classic tournament's snapshot carries no
  // `stageRoundLabel`, so the bare "Runde N" below is rendered exactly as before.
  const stageRoundHeading = snapshot.stageRoundLabel
    ? renderStageRoundLabel(snapshot.stageRoundLabel, tRoot)
    : null;

  if (snapshot.variant === "empty") {
    return <p style={{ fontSize: "1.375rem", color: "var(--bg-muted)" }}>{t("noPairingsYet")}</p>;
  }

  if (snapshot.variant === "wam") {
    return (
      <div data-testid="kiosk-pairings-wam" style={{ display: "flex", flexDirection: "column", gap: 24 }}>
        <p style={{ fontSize: "0.875rem", color: "var(--bg-muted)", margin: 0, letterSpacing: ".08em" }}>
          {stageRoundHeading ?? <>{t("round")} {snapshot.round}</>}
        </p>
        {chess960Banner(snapshot.chess960)}
        {snapshot.groups.map((g) => (
          <div key={g.groupName}>
            <h3 style={{ fontSize: "1.5rem", fontWeight: 600, margin: "0 0 10px" }}>
              {t("group")} {g.groupName}
            </h3>
            {shell(
              <IndividualTable
                pairings={g.pairings}
                showSp={snapshot.chess960?.mode === "GAME"}
              />,
            )}
          </div>
        ))}
      </div>
    );
  }

  if (snapshot.variant === "team") {
    return (
      <div data-testid="kiosk-pairings-team" style={{ display: "flex", flexDirection: "column", gap: 20 }}>
        <p style={{ fontSize: "0.875rem", color: "var(--bg-muted)", margin: 0, letterSpacing: ".08em" }}>
          {stageRoundHeading ?? <>{t("round")} {snapshot.round}</>}
        </p>
        {chess960Banner(snapshot.chess960)}
        {snapshot.teamPairings.map((tp) => (
          <div
            key={tp.id}
            style={{ border: "1px solid var(--bg-rule)", background: "var(--bg-surface)", padding: "16px 20px" }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "baseline",
                fontSize: "1.375rem",
                fontWeight: 600,
                marginBottom: 12,
              }}
            >
              <span>
                {tp.homeTeam.name}{" "}
                <span style={{ color: "var(--bg-muted)", fontWeight: 400 }}>vs</span>{" "}
                {tp.awayTeam?.name ?? t("bye")}
              </span>
              <span className="mono" style={{ fontFamily: "var(--bg-mono)" }}>
                {tp.homeScore} — {tp.awayScore}
              </span>
            </div>
            {tp.facts && <KioskFactsLine facts={tp.facts} />}
            {/* Team leagues, Phase 5 review M1 / m19: a captain's result awaiting approval, an official score. */}
            {(tp.report || tp.official) && (
              <p style={{ fontSize: "1rem", color: "var(--bg-muted)", margin: "0 0 10px" }} data-testid="kiosk-match-report-mark">
                {tp.report === "held" && t("resultAwaitingApproval")}
                {tp.report === "unconfirmed" && t("resultUnconfirmed")}
                {tp.report && tp.official && " · "}
                {tp.official && t("officialScoreNote")}
              </p>
            )}
            {/* League WTO port, phase 5 (SVW WTO § 8 (2)): a struck team's match. */}
            {tp.struck && (
              <p style={{ fontSize: "1rem", color: "var(--bg-muted)", margin: "0 0 10px" }} data-testid="kiosk-match-struck">
                {tRoot("pairing.matchStruck")}
              </p>
            )}
            {/* Phase 6 review M1: a lineup division's boards stay unnamed until its lineup rule allows. */}
            {tp.lineupsHidden && (
              <p style={{ fontSize: "1rem", color: "var(--bg-muted)", margin: "0 0 10px" }} data-testid="kiosk-lineups-hidden">
                {tRoot("pairing.lineupsNotPublic")}
              </p>
            )}
            <table className="bg-table" style={{ fontSize: "1.125rem" }}>
              <thead>
                <tr>
                  <th style={{ ...HEAD_FS, width: 70 }}>{t("board")}</th>
                  <th style={HEAD_FS}>{t("white")}</th>
                  <th style={{ ...HEAD_FS, width: 140, textAlign: "center" }}>{t("result")}</th>
                  <th style={HEAD_FS}>{t("black")}</th>
                </tr>
              </thead>
              <tbody>
                {tp.boards.map((b) => (
                  <tr key={b.boardNumber}>
                    <td className="num" style={{ padding: "12px 14px" }}>
                      {b.boardNumber}
                      {snapshot.chess960?.mode === "GAME" && b.blackPlayerName && b.chess960Sp != null && (
                        <span style={{ marginLeft: 8 }}>
                          <Chess960SpChip sp={b.chess960Sp} />
                        </span>
                      )}
                    </td>
                    <td style={{ padding: "12px 14px" }}>{tp.lineupsHidden ? "—" : b.whitePlayerName}</td>
                    <td className="num center" style={{ padding: "12px 14px", textAlign: "center", fontWeight: 600 }}>
                      {formatKioskResult(b.result)}
                      {b.officialResult && (
                        <span style={{ display: "block", fontSize: "0.875rem", fontWeight: 400, color: "var(--bg-muted)" }}>
                          {t("officialScoreBoard", { result: formatKioskResult(b.officialResult) })}
                        </span>
                      )}
                      {b.liveGame?.live && (
                        <span style={{ marginLeft: 8 }}>
                          <Tag variant="live" dot>
                            LIVE
                          </Tag>
                        </span>
                      )}
                    </td>
                    <td style={{ padding: "12px 14px" }}>{tp.lineupsHidden ? "—" : (b.blackPlayerName ?? "—")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <p style={{ fontSize: "0.875rem", color: "var(--bg-muted)", margin: 0, letterSpacing: ".08em" }}>
        {stageRoundHeading ?? <>{t("round")} {snapshot.round}</>}
      </p>
      {chess960Banner(snapshot.chess960)}
      {shell(
        <IndividualTable
          pairings={snapshot.pairings}
          testId="kiosk-pairings"
          showSp={snapshot.chess960?.mode === "GAME"}
        />,
      )}
    </div>
  );
}

/** A team match's date, venue and postponed marker (team leagues, Phase 3); the marker in words, not colour alone. */
function KioskFactsLine({ facts }: { facts: KioskMatchFacts }) {
  const t = useTranslations("matchFacts");
  const format = useFormatter();
  const when = (iso: string) => format.dateTime(new Date(iso), { dateStyle: "medium", timeStyle: "short", timeZone: LEAGUE_TIME_ZONE });
  return (
    <p data-testid="kiosk-match-facts" style={{ fontSize: "0.9375rem", color: "var(--bg-muted)", margin: "0 0 12px" }}>
      {facts.at ? when(facts.at) : t("noDate")}
      {facts.postponed && (
        <strong style={{ marginLeft: 10 }}>
          {facts.postponedFrom ? t("postponedFrom", { date: when(facts.postponedFrom) }) : t("postponed")}
        </strong>
      )}
      {facts.venueName && <span style={{ marginLeft: 10 }}>· {[facts.venueName, facts.venueAddress].filter(Boolean).join(", ")}</span>}
    </p>
  );
}
