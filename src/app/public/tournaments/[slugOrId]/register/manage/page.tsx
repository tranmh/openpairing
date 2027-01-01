import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PublicTournamentChrome } from "@/components/public/public-tournament-chrome";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { getPublicTournamentMeta, tournamentContexts } from "@/lib/metadata/tournament-meta";
import { loadChromeData } from "@/lib/public/chrome-data";
import { ownRegistration, registrationByToken, withReceipts } from "@/lib/registration/manage";
import { requiredFields } from "@/lib/registration/requirements";
import { mayChangeRegistration } from "@/lib/registration/state";
import { waitlistPlaces } from "@/lib/registration/waitlist";
import { ManageClient } from "./manage-client";

type Props = { params: Promise<{ slugOrId: string }>; searchParams: Promise<{ token?: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slugOrId } = await params;
  const t = await getTranslations("pageTitle");
  const tournament = await getPublicTournamentMeta(slugOrId);
  if (!tournament) return {};
  // The address holds a secret: not for search engines, not for other sites.
  return { title: buildPageTitle({ page: t("register"), contexts: tournamentContexts(tournament) }), robots: { index: false }, referrer: "no-referrer" };
}

/** The personal link of a registration made without an account (docs/plans/self-registration-v2.md). Opening it changes nothing. */
export default async function ManageRegistrationPage({ params, searchParams }: Props) {
  const { slugOrId } = await params;
  const { token } = await searchParams;
  const chrome = await loadChromeData(slugOrId);
  const { tournament, basePath } = chrome;
  const t = await getTranslations("registration");
  const registration = await registrationByToken(tournament.id, typeof token === "string" ? token : null);
  return (
    <>
      <PublicTournamentChrome
        activeTab="register"
        basePath={basePath}
        tournament={tournament}
        currentRound={chrome.currentRound}
        roundsPlayed={chrome.roundsPlayed}
        event={chrome.event}
        editHref={chrome.editHref}
        playerCount={chrome.playerCount}
        hasBroadcastGames={chrome.hasBroadcastGames}
      />
      <div className="mx-auto max-w-6xl px-3 py-6 sm:px-8">
        <div style={{ maxWidth: 620 }}>
          {registration ? (
            <ManageClient
              slugOrId={tournament.publicSlug || tournament.id}
              registration={await withReceipts(registration, ownRegistration(registration, (await waitlistPlaces(tournament.id)).get(registration.id)))}
              token={token!}
              canChange={mayChangeRegistration(tournament)}
              beforeStart={tournament.status === "SETUP"}
              currency={tournament.prizeCurrency}
              required={requiredFields(tournament.registrationRequiredFields)}
              schoolTournament={tournament.isSchoolTournament}
            />
          ) : (
            <div className="bg-empty">
              <h3>{t("manageInvalid")}</h3>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
