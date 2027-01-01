import { useLocale } from "next-intl";

/** Points as chess players write them: 3, ½, 2½ (`""` for none yet); a weighted score may need decimals (2,25). */
export function halves(points: number | null, locale = "en"): string {
  if (points === null) return "";
  const whole = Math.floor(points);
  if (points === whole) return String(whole);
  if (points - whole !== 0.5) return new Intl.NumberFormat(locale, { maximumFractionDigits: 3, useGrouping: false }).format(points);
  return `${whole === 0 ? "" : whole}½`;
}

/** `halves` in the reader's language. */
export function useHalves(): (points: number | null) => string {
  const locale = useLocale();
  return (points) => halves(points, locale);
}
