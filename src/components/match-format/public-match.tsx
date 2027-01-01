import { getTranslations } from "next-intl/server";
import type { PublicMatch } from "@/lib/knockout/load-public-bracket";
import { MatchScore } from "./match-score";

/** A 1-against-1 match where it is only looked at: public page, print-out, projector, club page. */
export async function PublicMatchView({ match, players = false }: { match: PublicMatch; players?: boolean }) {
  if (match.view) return <MatchScore match={match.view} levelIsDraw={match.levelIsDraw} players={players} />;
  const t = await getTranslations("pairing");
  return (
    <div className="bg-empty">
      <h3>{t("noPairings")}</h3>
    </div>
  );
}
