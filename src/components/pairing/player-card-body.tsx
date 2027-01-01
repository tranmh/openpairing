"use client";

import { useTranslations } from "next-intl";
import { buildKoRoundLabel } from "@/lib/knockout/round-label";
import { getResultLabel } from "@/lib/pairing/result-display";
import type { PlayerCard } from "@/lib/player-card";
import type { Balance } from "@/lib/player-summary";
import { useFormat } from "@/i18n/use-format";

/** The figures and every game of a player, over all stages: in the sheet behind a name and on the player's page. */
export function PlayerCardBody({ card }: { card: Pick<PlayerCard, "points" | "summary" | "games"> }) {
  const t = useTranslations("playerCard");
  const tpl = useTranslations("player");
  const tk = useTranslations("knockout");
  const tc = useTranslations("common");
  const tp = useTranslations("pairing");
  const format = useFormat();
  const { summary } = card;
  const balance = (b: Balance) => `+${b.wins} =${b.draws} −${b.losses}`;
  const figures = [
    { label: tc("score"), value: format.score(card.points) },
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
      <dl className="player-figures" data-testid="player-figures">
        {figures.map((f) => (
          <div key={f.label}>
            <dt>{f.label}</dt>
            <dd className="num">{f.value}</dd>
          </div>
        ))}
      </dl>
      {summary.forfeits > 0 && <p style={{ fontSize: "0.75rem", color: "var(--bg-muted)", margin: 0 }}>{t("forfeits", { count: summary.forfeits })}</p>}
      {card.games.length === 0 ? (
        <p style={{ color: "var(--bg-muted)" }}>{t("noGames")}</p>
      ) : (
        <div style={{ overflowX: "auto" }}>
          <table className="bg-table" style={{ width: "100%" }} data-testid="player-games">
            <thead>
              <tr>
                {stages && <th scope="col">{t("stage")}</th>}
                <th scope="col">{tc("round")}</th>
                <th scope="col">{tp("bd")}</th>
                <th scope="col">{tpl("opponent")}</th>
                <th scope="col">{tpl("color")}</th>
                <th scope="col" className="center">{tc("result")}</th>
              </tr>
            </thead>
            <tbody>
              {card.games.map((g) => (
                <tr key={g.id}>
                  {stages && <td>{g.stage ?? "–"}</td>}
                  <td>{g.bracket ? buildKoRoundLabel(g.bracket, g.bracket.koTotalRounds ?? (g.bracket.koRoundIndex ?? 0) + 1, tk, g.bracket.double) : g.roundNumber}</td>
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
