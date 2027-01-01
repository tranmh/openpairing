import { PlayerCardScope } from "@/components/pairing/player-card";
import type { Metadata } from "next";
import { db } from "@/lib/db";
import { auth } from "@/lib/auth";
import { getTournamentAccess } from "@/lib/tournament-access";
import { notFound, redirect } from "next/navigation";
import { ContentWrapper } from "@/components/nav/content-wrapper";
import { TestCopyBanner } from "@/components/tournament/test-copy-banner";
import { StageBar } from "@/components/follow-up/stage-bar";
import { CheckoutBanner } from "@/components/offline/checkout-banner";
import { LocalSyncChip } from "@/components/offline/local-sync-chip";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { getTournamentMeta } from "@/lib/metadata/dashboard-meta";
import { tournamentContexts } from "@/lib/metadata/tournament-meta";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const tournament = await getTournamentMeta(id);
  if (!tournament) return {};
  return {
    title: buildPageTitle({ contexts: tournamentContexts(tournament) }),
  };
}

export default async function TournamentLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  const tournament = await db.tournament.findUnique({
    where: { id },
    select: {
      id: true,
      name: true,
      type: true,
      status: true,
      registrationOpen: true,
      checkInEnabled: true,
      createdById: true,
      publicSlug: true,
      isTestCopy: true,
      testCopyOf: { select: { id: true, name: true } },
      // The offline sync's checkout (docs/plans/offline-single-binary.md).
      checkedOutAt: true,
      checkedOutById: true,
      checkedOutDevice: true,
      lastPushAt: true,
      roundsList: {
        where: { status: "COMPLETED" },
        select: { id: true },
        take: 1,
      },
    },
  });

  if (!tournament) notFound();

  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  const access = await getTournamentAccess(id);
  // PLAYER / VIEWER (no dashboard tier) still get the public view. A foreign
  // ARBITER now resolves to READ_ONLY and renders the dashboard shell with
  // edit controls hidden; mutations stay 403 at the API layer.
  if (!access) {
    redirect(`/public/tournaments/${tournament.publicSlug ?? tournament.id}`);
  }

  // Hero + tabs are now rendered per-page (via <TournamentHero>) so the
  // breadcrumb sits ABOVE the tab strip the way the Board Grid design
  // mandates. The layout just provides edge-to-edge container so the hero
  // can paint full width.

  return (
    <ContentWrapper className="!max-w-none !mx-0 !px-0 !py-0">
      {/* Test copy (Phase 6): unmissable on every dashboard page. */}
      {tournament.isTestCopy && <TestCopyBanner original={tournament.testCopyOf} />}
      <StageBar tournamentId={tournament.id} surface="dashboard" remind={access.canAccessConfig} />
      {/* Run on a laptop with the offline app: every edit here waits. */}
      {tournament.checkedOutAt ? (
        <CheckoutBanner
          tournamentId={tournament.id}
          holderName={
            tournament.checkedOutById
              ? (await db.user.findUnique({ where: { id: tournament.checkedOutById }, select: { name: true } }))?.name ?? null
              : null
          }
          device={tournament.checkedOutDevice}
          since={tournament.checkedOutAt}
          lastPushAt={tournament.lastPushAt}
          canRelease={access.access === "OWNER" || tournament.checkedOutById === access.userId}
        />
      ) : null}
      {/* Offline profile: the sync state of a tournament taken offline (nothing elsewhere). */}
      <LocalSyncChip tournamentId={tournament.id} />
      <PlayerCardScope tournamentId={tournament.id}>{children}</PlayerCardScope>
    </ContentWrapper>
  );
}
