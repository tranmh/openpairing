import { useTranslations } from "next-intl";
import { tiebreakAbbreviation, tiebreakName } from "@/lib/tiebreak/label-key";

/** A tiebreak column's heading: the short form in the reader's language, the full name as its tooltip. */
export function TiebreakLabel({ column }: { column: { type: string; abbreviation: string } }) {
  const t = useTranslations("tiebreak");
  return (
    <abbr title={tiebreakName(column, (key) => t(`labels.${key}`))} style={{ textDecoration: "none" }}>
      {tiebreakAbbreviation(column, (key) => t(`abbreviations.${key}`))}
    </abbr>
  );
}
