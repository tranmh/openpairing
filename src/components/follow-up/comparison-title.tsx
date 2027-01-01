import { useTranslations } from "next-intl";

/** "Best group seconds", "Best of places 3 to 5". */
export function ComparisonTitle({ from, to }: { from: number; to: number | null }) {
  const t = useTranslations("followUp");
  if (to !== from) return <>{t("bestOfPlaces", { places: to === null ? `${from}+` : `${from}–${to}` })}</>;
  return <>{from <= 3 ? t(`bestOfPlace${from as 1 | 2 | 3}`) : t("bestOfPlaces", { places: String(from) })}</>;
}
