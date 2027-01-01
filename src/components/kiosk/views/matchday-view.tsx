"use client";

/**
 * The kiosk's match day of a league division (team leagues, Phase 6 item 8):
 * the round on show, one card per match — both teams and the score with its
 * marks (unconfirmed / held / official, in words), date, venue, postponed
 * marker, the club's public remark, and the boards: the home and away player
 * with title and rating, the home player's colour, the points of each side
 * (forfeits in words, the played result beside an official score). Names
 * only once the lineup rule makes them public (`MatchCard.lineupsPublic`).
 * The data is `getMatchDaySnapshot` (src/lib/kiosk/matchday-snapshot.ts).
 */
import { useFormatter, useTranslations } from "next-intl";
import type { KioskMatchDaySnapshot } from "@/lib/kiosk/snapshots";
import type { CardBoard, CardPlayer, MatchCard } from "@/lib/league/match-card";
import { LEAGUE_TIME_ZONE } from "@/lib/league/match-facts";
import { renderStageRoundLabel } from "@/lib/stages/round-label";
import { getScoreForBlack, getScoreForWhite } from "@/lib/tiebreak/score";
import type { GameResult } from "@/generated/prisma/client";

const HEAD_FS: React.CSSProperties = { fontSize: "0.75rem" };
const BOARD_CELL: React.CSSProperties = { padding: "10px 14px" };
const MUTED: React.CSSProperties = { color: "var(--bg-muted)" };

/** Points as a kiosk shows them: 2, ½, 2½. */
export function kioskPoints(n: number): string {
  const whole = Math.floor(n);
  const half = n - whole === 0.5;
  if (!half) return String(n);
  return whole === 0 ? "½" : `${whole}½`;
}

/** The match score; "–" while it is held back or nothing is entered yet (as the public match card). */
export function matchScore(card: MatchCard): string {
  if (card.homeScore === null || card.awayScore === null) return "–";
  if (!card.decided && card.boards.every((b) => b.result === null)) return "–";
  return `${kioskPoints(card.homeScore)} : ${kioskPoints(card.awayScore)}`;
}

/** A board's played result as home : away points (shown beside an official score). */
function playedPoints(b: CardBoard): string | null {
  if (!b.result) return null;
  const white = getScoreForWhite(b.result as GameResult);
  const black = getScoreForBlack(b.result as GameResult);
  const [home, away] = b.homeColor === "white" ? [white, black] : [black, white];
  return `${kioskPoints(home)} : ${kioskPoints(away)}`;
}

function PlayerCell({ player, empty }: { player: CardPlayer | null; empty: string }) {
  if (!player) return <span style={MUTED}>{empty}</span>;
  return (
    <span>
      {player.title && <span style={{ fontWeight: 600, marginRight: 6 }}>{player.title}</span>}
      {player.name}
      {player.rating > 0 && <span style={{ ...MUTED, marginLeft: 8, fontSize: "0.9375rem" }}>{player.rating}</span>}
    </span>
  );
}

function MatchDayCard({ card }: { card: MatchCard }) {
  const t = useTranslations("kiosk");
  const tm = useTranslations("matchFacts");
  const format = useFormatter();
  const when = (iso: string) => format.dateTime(new Date(iso), { dateStyle: "medium", timeStyle: "short", timeZone: LEAGUE_TIME_ZONE });
  const headingId = `kiosk-match-${card.id}`;
  const venue = card.facts.venue ? [card.facts.venue.name, card.facts.venue.address].filter(Boolean).join(", ") : null;
  const empty = card.lineupsPublic ? t("emptySeat") : "—";

  return (
    <section
      aria-labelledby={headingId}
      data-testid="kiosk-match-card"
      style={{ border: "1px solid var(--bg-rule)", background: "var(--bg-surface)", padding: "16px 20px" }}
    >
      <h3
        id={headingId}
        style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 16, fontSize: "1.375rem", fontWeight: 600, margin: "0 0 8px" }}
      >
        <span>
          {card.home.name} <span style={{ ...MUTED, fontWeight: 400 }}>–</span> {card.away?.name ?? t("bye")}
        </span>
        <span className="mono" data-testid="kiosk-match-score" style={{ fontFamily: "var(--bg-mono)" }}>
          {matchScore(card)}
        </span>
      </h3>
      {(card.report || card.official) && (
        <p style={{ fontSize: "1rem", margin: "0 0 8px" }} data-testid="kiosk-match-report-mark">
          {card.report === "held" && t("resultAwaitingApproval")}
          {card.report === "unconfirmed" && t("resultUnconfirmed")}
          {card.report && card.official && " · "}
          {card.official && t("officialScoreNote")}
        </p>
      )}
      {/* League WTO port, phase 5 (SVW WTO § 8 (2)). */}
      {(card.struck || card.withdrawalForfeit) && (
        <p style={{ fontSize: "1rem", margin: "0 0 8px" }} data-testid="kiosk-match-withdrawal">
          {card.struck ? t("matchStruck") : t("withdrawalForfeit")}
        </p>
      )}
      <p data-testid="kiosk-match-facts" style={{ ...MUTED, fontSize: "0.9375rem", margin: "0 0 10px" }}>
        {card.facts.at ? when(card.facts.at) : tm("noDate")}
        {card.facts.postponed && (
          <strong style={{ marginLeft: 10 }}>
            {card.facts.postponedFrom ? tm("postponedFrom", { date: when(card.facts.postponedFrom) }) : tm("postponed")}
          </strong>
        )}
        {venue && (
          <span style={{ marginLeft: 10 }}>
            · {venue}
            {card.facts.central && <> ({tm("central")})</>}
          </span>
        )}
      </p>
      {card.facts.clubRemark && (
        <p data-testid="kiosk-match-club-remark" style={{ fontSize: "0.9375rem", margin: "0 0 10px" }}>
          <span style={{ fontWeight: 600 }}>{t("clubRemark")}:</span> {card.facts.clubRemark}
        </p>
      )}
      {card.boards.length === 0 ? (
        <p data-testid="kiosk-match-no-boards" style={{ ...MUTED, fontSize: "1rem", margin: 0 }}>
          {card.away ? t("lineupsPending") : t("bye")}
        </p>
      ) : (
        <>
          {!card.lineupsPublic && (
            <p data-testid="kiosk-match-lineups-hidden" style={{ ...MUTED, fontSize: "0.9375rem", margin: "0 0 8px" }}>
              {t("lineupsNotPublic")}
            </p>
          )}
          <table className="bg-table" style={{ fontSize: "1.125rem" }}>
            <thead>
              <tr>
                <th scope="col" style={{ ...HEAD_FS, width: 70 }}>{t("board")}</th>
                <th scope="col" style={HEAD_FS}>{card.home.name}</th>
                <th scope="col" style={{ ...HEAD_FS, width: 90, textAlign: "center" }}>{t("homeColour")}</th>
                <th scope="col" style={HEAD_FS}>{card.away?.name ?? t("bye")}</th>
                <th scope="col" style={{ ...HEAD_FS, width: 150, textAlign: "center" }}>{t("result")}</th>
              </tr>
            </thead>
            <tbody>
              {card.boards.map((b) => {
                const played = b.officialResult ? playedPoints(b) : null;
                return (
                  <tr key={b.board} data-testid="kiosk-match-board">
                    <td className="num" style={BOARD_CELL}>{b.board}</td>
                    <td style={BOARD_CELL}><PlayerCell player={b.home} empty={empty} /></td>
                    <td style={{ ...BOARD_CELL, textAlign: "center" }}>
                      {b.homeColor === "white" ? t("white") : t("black")}
                    </td>
                    <td style={BOARD_CELL}><PlayerCell player={b.away} empty={empty} /></td>
                    <td className="num center" style={{ ...BOARD_CELL, textAlign: "center", fontWeight: 600 }}>
                      {b.homePoints === null || b.awayPoints === null ? (
                        "–"
                      ) : (
                        <>
                          {`${kioskPoints(b.homePoints)} : ${kioskPoints(b.awayPoints)}`}
                          {b.forfeit && (
                            <span style={{ ...MUTED, display: "block", fontSize: "0.875rem", fontWeight: 400 }}>{t("forfeit")}</span>
                          )}
                          {played && (
                            <span data-testid="kiosk-board-played" style={{ ...MUTED, display: "block", fontSize: "0.875rem", fontWeight: 400 }}>
                              {t("playedAs", { result: played })}
                            </span>
                          )}
                        </>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
}

export function KioskMatchDayView({ snapshot }: { snapshot: KioskMatchDaySnapshot }) {
  const t = useTranslations("kiosk");
  const tRoot = useTranslations();
  const format = useFormatter();

  if (snapshot.variant === "unsupported") {
    return (
      <p data-testid="kiosk-matchday-unsupported" style={{ fontSize: "1.375rem", ...MUTED }}>
        {t("matchDayUnsupported")}
      </p>
    );
  }
  if (snapshot.variant === "empty" || snapshot.matches.length === 0) {
    return <p style={{ fontSize: "1.375rem", ...MUTED }}>{t("noPairingsYet")}</p>;
  }

  const roundLabel = snapshot.stageRoundLabel
    ? renderStageRoundLabel(snapshot.stageRoundLabel, tRoot)
    : t("matchDayHeading", { round: snapshot.round });
  const day = snapshot.date
    ? format.dateTime(new Date(snapshot.date), { dateStyle: "full", timeZone: LEAGUE_TIME_ZONE })
    : null;

  return (
    <div data-testid="kiosk-matchday" style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      <p style={{ fontSize: "0.875rem", ...MUTED, margin: 0, letterSpacing: ".08em" }}>
        {roundLabel}
        {day && <> · {day}</>}
      </p>
      {snapshot.matches.map((card) => (
        <MatchDayCard key={card.id} card={card} />
      ))}
    </div>
  );
}
