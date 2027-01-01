import { getTranslations } from "next-intl/server";
import { ExpectedStageField, LiveStageTable } from "@/components/follow-up/stage-outlook";
import { FinalPlaces } from "@/components/knockout/final-places";
import { PublicMatchView } from "@/components/match-format/public-match";
import { loadPublicBracket, publicMatchOf } from "@/lib/knockout/load-public-bracket";
import { ArmageddonBidSection } from "./armageddon-bid-section";
import { PageRefresher } from "./page-refresher";
import { PublicBracket } from "./public-bracket";

/** The bracket to look at only, kept current by itself: the bracket page and a knockout's landing page. */
export async function PublicBracketSection({ tournamentId }: { tournamentId: string }) {
  const data = await loadPublicBracket(tournamentId);
  const { bracket, places, team } = data;
  const t = await getTranslations("pairing");
  if (data.isMatch) {
    return (
      <>
        <ArmageddonBidSection tournamentId={tournamentId} />
        <PageRefresher />
        <PublicMatchView match={publicMatchOf(data, true)} players />
      </>
    );
  }
  return (
    <>
      <ArmageddonBidSection tournamentId={tournamentId} />
      <h2 className="bg-h2" style={{ marginBottom: 14 }}>
        {t("bracketView")}
      </h2>
      <PageRefresher />
      <LiveStageTable tournamentId={tournamentId} surface="public" />
      {bracket.sections.length === 0 && <ExpectedStageField tournamentId={tournamentId} surface="public" />}
      {bracket.sections.length === 0 ? (
        <div className="bg-empty">
          <h3>{t("noPairings")}</h3>
        </div>
      ) : (
        <PublicBracket bracket={bracket} tournamentId={tournamentId} players={!team} />
      )}
      {/* Under the tree, which stays on show after the end. */}
      {places && (
        <div style={{ marginTop: 28 }}>
          <FinalPlaces places={places} players={!team} />
        </div>
      )}
    </>
  );
}
