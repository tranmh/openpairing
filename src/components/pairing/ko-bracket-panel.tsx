"use client";

import { useTranslations } from "next-intl";
import { buildKoRoundLabel } from "@/lib/knockout";
import { BracketTree } from "./bracket-tree";
import { buildBracketMatches, type KoPairingData, type KoRoundInfo } from "./ko-bracket-logic";

/**
 * KnockoutView's bracket view: the winner bracket, then (double elimination)
 * the loser bracket and the grand final with its reset, each round labelled
 * on its side's scale (`totalKoRounds` for the winner bracket).
 */
export function KoBracketPanel({
  winnerRounds,
  loserRounds,
  grandFinalRounds,
  pairingsMap,
  totalKoRounds,
  koGamesPerMatch,
}: {
  winnerRounds: KoRoundInfo[];
  loserRounds: KoRoundInfo[];
  grandFinalRounds: KoRoundInfo[];
  /** roundId → the round's games. */
  pairingsMap: ReadonlyMap<string, KoPairingData[]>;
  totalKoRounds: number;
  koGamesPerMatch: number;
}) {
  const t = useTranslations("pairing");
  const tk = useTranslations("knockout");

  const totalLoserRounds = loserRounds.length;

  function buildBracketRoundsFor(
    roundsSubset: KoRoundInfo[],
    totalForLabel: number,
  ) {
    return roundsSubset.map((r, i) => {
      const roundPairings = pairingsMap.get(r.id) ?? [];

      const matches = buildBracketMatches(roundPairings, r.status, koGamesPerMatch);

      const labelIdx = r.koRoundIndex ?? i;
      return {
        label: buildKoRoundLabel(
          {
            koBracketType: r.koBracketType ?? null,
            koRoundIndex: labelIdx,
            koTiebreakStage: r.koTiebreakStage ?? null,
          },
          totalForLabel,
          tk,
        ),
        matches,
      };
    });
  }

  const bracketRounds = buildBracketRoundsFor(winnerRounds, totalKoRounds);
  const loserBracketRounds = buildBracketRoundsFor(
    loserRounds,
    Math.max(totalLoserRounds, 1),
  );
  const grandFinalBracketRounds = buildBracketRoundsFor(
    grandFinalRounds,
    1,
  );

  return (
    <div className="bg-form-card" style={{ padding: "20px 24px", marginBottom: 0 }}>
      {bracketRounds.length > 0 ? (
        <div data-testid="bracket-section-winner">
          {loserBracketRounds.length > 0 || grandFinalBracketRounds.length > 0 ? (
            <h3 className="bg-h3 acc" style={{ marginBottom: 10 }}>
              {tk("bracketLabel.winners")}
            </h3>
          ) : null}
          <BracketTree rounds={bracketRounds} bracketType="WINNER" />
        </div>
      ) : (
        <p style={{ color: "var(--bg-muted)" }}>{t("noPairings")}</p>
      )}

      {loserBracketRounds.length > 0 && (
        <div
          data-testid="bracket-section-loser"
          style={{ borderTop: "1px solid var(--bg-rule)", paddingTop: 18, marginTop: 18 }}
        >
          <h3 className="bg-h3" style={{ marginBottom: 10 }}>
            {tk("bracketLabel.losers")}
          </h3>
          <BracketTree rounds={loserBracketRounds} bracketType="LOSER" />
        </div>
      )}

      {grandFinalBracketRounds.length > 0 && (
        <div
          data-testid="bracket-section-grand-final"
          style={{ borderTop: "1px solid var(--bg-rule)", paddingTop: 18, marginTop: 18 }}
        >
          <h3 className="bg-h3 acc" style={{ marginBottom: 10 }}>
            {tk("bracketLabel.grandFinal")}
          </h3>
          <BracketTree rounds={grandFinalBracketRounds} bracketType="GRAND_FINAL" />
        </div>
      )}
    </div>
  );
}
