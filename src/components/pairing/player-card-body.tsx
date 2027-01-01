"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useGameFormat } from "@/components/match-format/game-format";
import { MATCH_FORMATS } from "@/lib/match-format/sections";
import { buildKoRoundLabel } from "@/lib/knockout/round-label";
import { getResultLabel } from "@/lib/pairing/result-display";
import type { PlayerCard } from "@/lib/player-card";
import { summaryOf, type Balance } from "@/lib/player-summary";
import type { TimeControlType } from "@/generated/prisma/client";
import { useFormat } from "@/i18n/use-format";

/** The figures and every game of a player, over all stages: in the sheet behind a name and on the player's page. */
export function PlayerCardBody({ card }: { card: Pick<PlayerCard, "points" | "summary" | "games"> }) {
  const t = useTranslations("playerCard");
  const tpl = useTranslations("player");
  const tk = useTranslations("knockout");
  const tc = useTranslations("common");
  const tp = useTranslations("pairing");
  const format = useFormat();
  const tm = useTranslations("matchFormat");
  const formatLabel = useGameFormat();
  const [shown, setShown] = useState<TimeControlType | "ALL">("ALL");
  const formats = MATCH_FORMATS.filter((f) => card.games.some((g) => g.format === f));
  // One format: nothing to choose, the card as ever.
  const several = formats.length > 1;
  const all = !several || shown === "ALL";
  const games = all ? card.games : card.games.filter((g) => g.format === shown);
  const summary = all ? card.summary : summaryOf(games);
  // Of one format: the plain points, without the factors of a match score.
  const points = all ? card.points : summary.wins + summary.draws / 2;
  const balance = (b: Balance) => `+${b.wins} =${b.draws} −${b.losses}`;
  const figures = [
    { label: tc("score"), value: format.score(points) },
    { label: t("wins"), value: summary.wins },
    { label: t("draws"), value: summary.draws },
    { label: t("losses"), value: summary.losses },
    { label: t("withWhite"), value: balance(summary.white) },
    { label: t("withBlack"), value: balance(summary.black) },
    { label: t("averageOpponent"), value: summary.averageOpponent ?? "–" },
    { label: t("performance"), value: summary.performance ?? "–" },
  ];
  const stages = card.games.some((g) => g.stage !== null);
  return (
    <>
      {several && (
        <label className="bg-field" style={{ maxWidth: 220 }}>
          <span className="bg-label">{tm("format")}</span>
          <select className="bg-select" value={shown} onChange={(e) => setShown(e.target.value as typeof shown)} data-testid="player-format">
            <option value="ALL">{tm("allFormats")}</option>
            {formats.map((f) => (
              <option key={f} value={f}>
                {tm(f)}
              </option>
            ))}
          </select>
        </label>
      )}
      <dl className="player-figures" data-testid="player-figures">
        {figures.map((f) => (
          <div key={f.label}>
            <dt>{f.label}</dt>
            <dd className="num">{f.value}</dd>
          </div>
        ))}
      </dl>
      {summary.forfeits > 0 && <p style={{ fontSize: "0.75rem", color: "var(--bg-muted)", margin: 0 }}>{t("forfeits", { count: summary.forfeits })}</p>}
      {games.length === 0 ? (
        <p style={{ color: "var(--bg-muted)" }}>{t("noGames")}</p>
      ) : (
        <div style={{ overflowX: "auto" }}>
          <table className="bg-table" style={{ width: "100%" }} data-testid="player-games">
            <thead>
              <tr>
                {stages && <th scope="col">{t("stage")}</th>}
                <th scope="col">{tc("round")}</th>
                {several && <th scope="col">{tm("format")}</th>}
                <th scope="col">{tp("bd")}</th>
                <th scope="col">{tpl("opponent")}</th>
                <th scope="col">{tpl("color")}</th>
                <th scope="col" className="center">{tc("result")}</th>
              </tr>
            </thead>
            <tbody>
              {games.map((g) => (
                <tr key={g.id}>
                  {stages && <td>{g.stage ?? "–"}</td>}
                  <td>{g.bracket ? buildKoRoundLabel(g.bracket, g.bracket.koTotalRounds ?? (g.bracket.koRoundIndex ?? 0) + 1, tk, g.bracket.double) : g.roundNumber}</td>
                  {several && <td>{formatLabel(g) || "–"}</td>}
                  <td className="num">{g.colour === null ? "–" : g.board}</td>
                  <td style={{ overflowWrap: "anywhere" }}>
                    {g.opponent ?? (g.colour === null ? tp("byeParens") : "–")}
                    {g.opponentRating !== null && <span style={{ color: "var(--bg-muted)", whiteSpace: "nowrap" }}> ({g.opponentRating})</span>}
                  </td>
                  <td>{g.colour === null ? "–" : g.colour === "white" ? tc("white") : tc("black")}</td>
                  <td className="num center" style={{ whiteSpace: "nowrap" }}>{ownResult(g)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

/** The result from the player's side; a drawn Armageddon counts 1 for Black and ½ for White. */
function ownResult(g: PlayerCard["games"][number]): string {
  if (g.result === "NOT_PLAYED") return "–";
  if (g.result === "DRAW" && g.bracket?.koTiebreakStage === "ARMAGEDDON") return g.colour === "white" ? "½ - 1" : "1 - ½";
  return getResultLabel(g.result);
}
