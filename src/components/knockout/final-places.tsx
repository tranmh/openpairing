import { PlayerName } from "@/components/pairing/player-card";
import { useTranslations } from "next-intl";
import { placeText, type FinalPlace } from "@/lib/knockout/final-table";

/** The final table of a finished bracket, the first three set off. No hooks but the texts (see MatchTable). */
export function FinalPlaces({ places, players = false }: { places: readonly FinalPlace[]; players?: boolean }) {
  const t = useTranslations("knockout");
  const tp = useTranslations("prize");
  const tk = useTranslations("kiosk");
  return (
    <section data-testid="ko-final-places" style={{ marginBottom: 24 }}>
      <h2 className="bg-h2" style={{ marginBottom: 10 }}>
        {t("places.title")}
      </h2>
      <table className="bg-table ko-places">
        <thead>
          <tr>
            <th scope="col" className="rank">{tp("place")}</th>
            <th scope="col">{tk("name")}</th>
          </tr>
        </thead>
        <tbody>
          {places.map((p) => (
            <tr key={p.id} className={p.from <= 3 ? `top p${p.from}` : undefined}>
              <td className="num">{placeText(p)}</td>
              <td><PlayerName id={players ? p.id : undefined} name={p.name} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
