import type { KoTranslator } from "./ranking";
import type { PlacementLabel } from "./placement-bracket";

/**
 * Render a structured {@link PlacementLabel} into a human string.
 *
 * The bracket engine deliberately produces translation-free data
 * (`{ type: "placement", placeFrom, placeTo, key }`) so that it stays free of a
 * next-intl dependency; i18n happens here, at display time. `t` must resolve keys
 * under the `knockout` namespace — typically `useTranslations("knockout")` /
 * `await getTranslations("knockout")`.
 *
 * The five `key` values map 1:1 onto `knockout.placement.*`:
 *
 *   `final`       places 1–2   → "Finale"
 *   `thirdPlace`  places 3–4   → "Spiel um Platz 3"
 *   `placeMatch`  any other two-place decider → "Spiel um Platz 5"
 *   `placeSingle` a range holding one real player → "Platz 9"
 *   `placeRange`  a wider range still to be split → "Plätze 5–8"
 */
export function buildPlacementLabel(
  label: PlacementLabel,
  t: KoTranslator,
): string {
  switch (label.key) {
    case "final":
      return t("placement.final");
    case "thirdPlace":
      return t("placement.thirdPlace");
    case "placeMatch":
      return t("placement.placeMatch", { place: label.placeFrom });
    case "placeSingle":
      return t("placement.placeSingle", { place: label.placeFrom });
    case "placeRange":
    default:
      return t("placement.placeRange", {
        from: label.placeFrom,
        to: label.placeTo,
      });
  }
}
