import { getKoRoundLabel, type KoTranslator } from "./ranking";

interface KoRoundLabelInput {
  koBracketType: string | null;
  koRoundIndex: number | null;
  koTiebreakStage: string | null;
}

/**
 * Build a fully-resolved KO round label that knows about both the bracket
 * position (final / semi / loser-bracket / grand-final / third-place) AND
 * the tiebreak stage (RAPID / BLITZ / ARMAGEDDON).
 *
 * A tiebreak round shares its parent's `koRoundIndex` (the tiebreak occupies
 * the parent's logical bracket slot — semi-final and its rapid playoff are
 * both "semi-final-position-1"). To distinguish them we read
 * `koTiebreakStage` and append a suffix from the `tiebreakStageSuffix.*`
 * keys in the `knockout` namespace.
 *
 * `t` must resolve keys under `knockout.*` — typically `useTranslations("knockout")`.
 */
export function buildKoRoundLabel(
  round: KoRoundLabelInput,
  totalRounds: number,
  t: KoTranslator,
): string {
  const base = baseLabel(round, totalRounds, t);
  if (round.koTiebreakStage) {
    const suffix = t(
      `tiebreakStageSuffix.${round.koTiebreakStage.toLowerCase()}`,
    );
    return `${base} — ${suffix}`;
  }
  return base;
}

function baseLabel(
  round: KoRoundLabelInput,
  totalRounds: number,
  t: KoTranslator,
): string {
  const idx = round.koRoundIndex ?? 0;
  switch (round.koBracketType) {
    case "PLACEMENT":
      // A placement round has no single bracket position: the same round holds the
      // final, the 3rd-place match and the 7th/8th-place decider at once, so the
      // ROUND is just "Platzierungsrunde n" and the place ranges are per-MATCH
      // labels (`buildPlacementLabel` over `placementMatchLabels`).
      return t("roundLabel.placementRound", { n: idx + 1 });
    case "THIRD_PLACE":
      return t("roundLabel.thirdPlace");
    case "GRAND_FINAL":
      return t("roundLabel.grandFinal");
    case "GRAND_FINAL_RESET":
      return t("roundLabel.grandFinalReset");
    case "LOSER":
      return t("roundLabel.loserRound", { n: idx + 1 });
    case "WINNER":
    case null:
    case undefined:
    default:
      return getKoRoundLabel(idx, Math.max(totalRounds, 1), t);
  }
}
