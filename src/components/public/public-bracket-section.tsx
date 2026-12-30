import { getTranslations } from "next-intl/server";
import { FinalPlaces } from "@/components/knockout/final-places";
import { loadPublicBracket } from "@/lib/knockout/load-public-bracket";
import { ArmageddonBidSection } from "./armageddon-bid-section";
import { PageRefresher } from "./page-refresher";
import { PublicBracket } from "./public-bracket";

/** The bracket to look at only, kept current by itself: the bracket page and a knockout's landing page. */
export async function PublicBracketSection({ tournamentId }: { tournamentId: string }) {
  const { bracket, places } = await loadPublicBracket(tournamentId);
  const t = await getTranslations("pairing");
  return (
    <>
      <ArmageddonBidSection tournamentId={tournamentId} />
      <h2 className="bg-h2" style={{ marginBottom: 14 }}>
        {t("bracketView")}
      </h2>
      <PageRefresher />
      {bracket.sections.length === 0 ? (
        <div className="bg-empty">
          <h3>{t("noPairings")}</h3>
        </div>
      ) : (
        <PublicBracket bracket={bracket} tournamentId={tournamentId} />
      )}
      {/* Under the tree, which stays on show after the end. */}
      {places && (
        <div style={{ marginTop: 28 }}>
          <FinalPlaces places={places} />
        </div>
      )}
    </>
  );
}
