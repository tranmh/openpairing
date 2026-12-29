/**
 * The "online only" notice of a season-wide public league page in the
 * offline binary (docs/plans/team-leagues.md, Phase 6; feature
 * `leagueSeasonPages`, src/lib/offline/features.ts): the binary carries the
 * divisions it holds, not the season and the club directory.
 */
import { getTranslations } from "next-intl/server";
import { isOffInOfflineProfile } from "@/lib/offline/features";

/** True in the offline profile: the season-wide league pages show `LeagueOnlineOnly` instead. */
export function leagueSeasonPagesOffline(): boolean {
  return isOffInOfflineProfile("leagueSeasonPages");
}

export async function LeagueOnlineOnly() {
  const t = await getTranslations("offlineProfile");
  return (
    <section className="mx-auto max-w-6xl" style={{ padding: "0 32px 24px" }} data-testid="league-online-only">
      <div className="bg-empty">
        <h3>{t("featureUnavailable")}</h3>
      </div>
    </section>
  );
}
