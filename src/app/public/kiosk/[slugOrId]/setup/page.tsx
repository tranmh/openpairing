import type { Metadata } from "next";
import { db } from "@/lib/db";
import { resolvePublicTournament } from "@/lib/public/resolve-tournament";
import { getTranslations } from "next-intl/server";
import { isTeamTournament, isSystem } from "@/lib/tournament-types";
import { hasKnockoutBracket } from "@/lib/stages/public-surface";
import { loadIsLeagueDivision } from "@/lib/league/played-matches-load";
import { KioskSetupForm } from "@/components/kiosk/setup-form";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { getPublicTournamentMeta, tournamentContexts } from "@/lib/metadata/tournament-meta";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slugOrId: string }>;
}): Promise<Metadata> {
  const { slugOrId } = await params;
  const t = await getTranslations("pageTitle");
  const tournament = await getPublicTournamentMeta(slugOrId);
  if (!tournament) return {};
  return {
    title: buildPageTitle({
      page: t("kioskSetup"),
      contexts: tournamentContexts(tournament),
    }),
  };
}

export default async function KioskSetupPage({
  params,
}: {
  params: Promise<{ slugOrId: string }>;
}) {
  const { slugOrId } = await params;
  const tournament = await resolvePublicTournament(slugOrId);
  const t = await getTranslations("kiosk");

  const supportedBuiltins: string[] = ["pairings", "standings", "latest"];
  if (!isTeamTournament(tournament.type) && !isSystem(tournament.type, "WAM")) {
    supportedBuiltins.push("crosstable");
  } else if (isSystem(tournament.type, "RR_TEAM")) {
    supportedBuiltins.push("crosstable");
  }
  if (isTeamTournament(tournament.type)) {
    supportedBuiltins.push("team-standings");
  }
  // A knockout type, or a pipeline with a knockout stage (a Swiss → KO pipeline,
  // or a conversion to knockout mid-event — `type` stays stage 0's system). The
  // snapshot draws the bracket stage's rounds only.
  if (await hasKnockoutBracket(tournament)) {
    supportedBuiltins.push("ko-bracket");
  }
  // Live boards — offered once the tournament has a broadcast source.
  const broadcastSourceCount = await db.broadcastSource.count({
    where: { tournamentId: tournament.id },
  });
  if (broadcastSourceCount > 0) {
    supportedBuiltins.push("games");
  }
  // Team leagues, Phase 6 item 8: the match day with its match cards — a
  // division of a league season only (the kiosk drops the token elsewhere).
  if (await loadIsLeagueDivision(tournament)) {
    supportedBuiltins.push("matchday");
  }

  const slug = tournament.publicSlug ?? tournament.id;
  const kioskBasePath = `/public/kiosk/${slug}`;

  return (
    <div className="bg" style={{ minHeight: "100vh", padding: 0 }}>
      <div className="bg-kiosk-head">
        <div>
          <h1>{t("setupTitle")}</h1>
          <div className="ksub">
            {t("setupSubtitle", { name: tournament.name })}
          </div>
        </div>
      </div>
      <div style={{ padding: "32px 40px", maxWidth: 880, margin: "0 auto" }}>
        <KioskSetupForm
          kioskBasePath={kioskBasePath}
          supportedBuiltins={supportedBuiltins}
          isTeamTournament={isTeamTournament(tournament.type)}
        />
      </div>
    </div>
  );
}
