import { PlayerCardScope } from "@/components/pairing/player-card";
import type { Metadata } from "next";
import { Suspense } from "react";
import { resolvePublicTournament } from "@/lib/public/resolve-tournament";
import { PrintBanner } from "@/components/print/print-banner";
import { PublicPrintButton } from "@/components/public/public-print-button";
import { PublicExportMenu } from "@/components/public/public-export-menu";
import { getTranslations } from "next-intl/server";
import { getFormat } from "@/i18n/get-format";
import { headers } from "next/headers";
import { buildPublicTournamentUrl } from "@/lib/url/public-url";
import {
  buildPageTitle,
  BRAND_TITLE_TEMPLATE,
} from "@/lib/metadata/page-title";
import { getPublicTournamentMeta, tournamentContexts } from "@/lib/metadata/tournament-meta";
import { JsonLd } from "@/components/public/json-ld";
import { buildTournamentJsonLd } from "@/lib/public/tournament-jsonld";
import { getServerBaseUrl } from "@/lib/url/server-base-url";
import { getPushConfig } from "@/lib/push/config";
import { isTeamTournament } from "@/lib/tournament-types";
import { StageBar } from "@/components/follow-up/stage-bar";
import { NotifyButton, type NotifyButtonProps } from "@/components/public/push/notify-button";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slugOrId: string }>;
}): Promise<Metadata> {
  const { slugOrId } = await params;
  const tournament = await getPublicTournamentMeta(slugOrId);
  if (!tournament) return {};
  const format = await getFormat();
  // Return `title` as an object (not a bare string) so this layout re-declares
  // the brand-suffix template for its child segments. A plain string title
  // here resolves the template down to `null`, which strips the " — OpenPairing"
  // suffix from deeper pages (pairings, players, …) that set their own titles.
  // `default` is what the overview page — which has no `generateMetadata` of
  // its own — inherits, and it is itself resolved against the root template.
  return {
    title: {
      default: buildPageTitle({ contexts: tournamentContexts(tournament) }),
      template: BRAND_TITLE_TEMPLATE,
    },
    description: [
      tournament.name,
      (await getTranslations("tournamentType"))(tournament.isMatch ? "MATCH" : tournament.type),
      (await getTranslations("count"))("rounds", { count: tournament.rounds }),
      format.dayRange(tournament.dateFrom, tournament.dateTo),
      tournament.location,
    ].filter(Boolean).join(" · "),
    // "./" is the page's own path. The page under the internal id is the same
    // page as the one under the slug: only the slug names itself.
    ...(tournament.publicSlug && slugOrId === tournament.publicSlug ? { alternates: { canonical: "./" } } : {}),
  };
}

/**
 * What the "Notify me" button needs (docs/plans/web-push-notifications.md §6),
 * or null when push is not configured (Journey E: no button). This layout
 * only renders for published tournaments (`resolvePublicTournament` 404s for
 * drafts and test copies), so those never show it.
 *
 * No query: the layout renders on every public page view, so the name list
 * is loaded by the dialog from …/push/targets when it is first opened.
 */
function notifyProps(tournament: { id: string; type: string; publicSlug: string | null }): NotifyButtonProps | null {
  const config = getPushConfig();
  if (!config) return null;
  return {
    slugOrId: tournament.publicSlug ?? tournament.id,
    vapidPublicKey: config.publicKey,
    isTeam: isTeamTournament(tournament.type),
  };
}

export default async function PublicTournamentLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ slugOrId: string }>;
}) {
  const { slugOrId } = await params;
  const tournament = await resolvePublicTournament(slugOrId);
  const tc = await getTranslations("common");
  const format = await getFormat();

  // Best-effort live-URL guess for the print banner (only shown on paper).
  // We can't read the actual sub-path here (server layout); land on the
  // tournament's public landing page, which is good enough for the banner —
  // the on-screen Save-Paper dialog uses the precise pathname client-side.
  const hdrs = await headers();
  const origin =
    hdrs.get("x-forwarded-proto") && hdrs.get("host")
      ? `${hdrs.get("x-forwarded-proto")}://${hdrs.get("host")}`
      : `https://${hdrs.get("host") ?? "openpairing.org"}`;
  const liveUrlForBanner = buildPublicTournamentUrl(
    origin,
    tournament.publicSlug ?? tournament.id
  );

  const notify = notifyProps(tournament);

  const dateRange = format.dayRange(tournament.dateFrom, tournament.dateTo);

  return (
    <div className="bg">
      <JsonLd
        data={buildTournamentJsonLd({
          ...tournament,
          url: buildPublicTournamentUrl(getServerBaseUrl(), tournament.publicSlug, "", tournament.id),
        })}
      />
      <div className="hidden print:block mb-4 mx-auto max-w-6xl px-4" data-testid="print-header">
        <h1 className="text-lg font-bold">{tournament.name}</h1>
        {dateRange && <p className="text-xs">{dateRange}</p>}
        <PrintBanner liveUrl={liveUrlForBanner} />
      </div>
      <StageBar tournamentId={tournament.id} surface="public" />
      <div className="mx-auto max-w-6xl px-4 pt-3 pb-1 print:hidden flex flex-wrap justify-end gap-2">
        {notify && (
          // useSearchParams (`?follow=`) needs a Suspense boundary.
          <Suspense fallback={null}>
            <NotifyButton {...notify} />
          </Suspense>
        )}
        <PublicExportMenu slug={tournament.publicSlug ?? tournament.id} />
        <PublicPrintButton />
      </div>
      {/*
        Each tab page renders its own <PublicTournamentChrome activeTab=... />
        so the active tab survives a hard refresh without relying on the
        client-side `usePathname()` we used to need before the redesign.
      */}
      <div className="print:max-w-none print:px-0 print:py-0">
        <PlayerCardScope tournamentId={tournament.id} publicSlug={tournament.publicSlug ?? tournament.id}>{children}</PlayerCardScope>
      </div>
      <footer
        className="print:hidden"
        style={{
          borderTop: "1px solid var(--bg-rule)",
          padding: "16px 32px",
          color: "var(--bg-muted)",
          fontSize: "0.75rem",
          textAlign: "center",
          background: "var(--bg-bg)",
        }}
      >
        {tc("poweredBy")}
        {" · "}
        <a href="/help" style={{ color: "var(--bg-muted)", textDecoration: "underline" }}>
          {tc("help")}
        </a>
      </footer>
    </div>
  );
}
