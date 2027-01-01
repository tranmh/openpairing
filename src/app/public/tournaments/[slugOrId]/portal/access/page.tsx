import type { Metadata } from "next";
import { redirect, notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { resolvePublicTournamentForApi as resolvePublicTournament } from "@/lib/public/resolve-public-tournament";
import { WALK_IN_QUERY, walkInExchangePath } from "@/lib/access-slips/walk-in";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { getPublicTournamentMeta, tournamentContexts } from "@/lib/metadata/tournament-meta";
import { SlipAccess } from "@/components/public/slip-access";

interface PageProps {
  params: Promise<{ slugOrId: string }>;
  searchParams: Promise<{ t?: string; [WALK_IN_QUERY]?: string }>;
}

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
    // An access slip's code may sit in this page's URL fragment: never pass
    // the address on (Phase 4 threat model).
    referrer: "no-referrer",
    robots: { index: false, follow: false },
    title: buildPageTitle({
      page: t("portalAccess"),
      contexts: tournamentContexts(tournament),
    }),
  };
}

export default async function PortalAccessPage({ params, searchParams }: PageProps) {
  const { slugOrId } = await params;
  const query = await searchParams;
  const token = query.t;
  if (token) {
    // A walk-in link (findings 80 / 85): the cookie can only be set by a Route
    // Handler, so the token goes to the exchange route, which signs in and
    // answers the clean portal URL. Before anything is read or rendered.
    redirect(walkInExchangePath(slugOrId, token));
  }
  const t = await getTranslations("magicLink");
  const tApi = await getTranslations("apiError");
  const tournament = await resolvePublicTournament(slugOrId);
  if (!tournament) notFound();
  const walkIn = query[WALK_IN_QUERY];

  // Access slips (docs/plans/offline-single-binary.md, Phase 4 D): the code
  // arrives in the fragment (QR) or is typed here.
  return (
    <div className="mx-auto max-w-md px-4 py-12">
      <h2 style={{ fontSize: "1.375rem", fontWeight: 600, marginBottom: 12 }}>{tournament.name}</h2>
      {walkIn === "invalid" || walkIn === "limited" ? (
        <p role="alert" data-testid="walk-in-invalid" className="mb-4 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
          {walkIn === "limited" ? tApi("slipTooManyAttempts") : t("invalidOrExpiredAccessToken")}
        </p>
      ) : null}
      <SlipAccess slugOrId={slugOrId} />
    </div>
  );
}
