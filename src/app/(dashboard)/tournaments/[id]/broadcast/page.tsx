import type { Metadata } from "next";
import { auth } from "@/lib/auth";
import { redirect, notFound } from "next/navigation";
import { db } from "@/lib/db";
import { getTournamentAccess } from "@/lib/tournament-access";
import { TournamentHero } from "@/components/tournament/tournament-hero";
import type { StatusKind } from "@/components/board-grid";
import { BroadcastTab, type MatchTarget } from "@/components/tournament/broadcast-tab";
import { isTeamTournament } from "@/lib/tournament-types";
import { getTranslations } from "next-intl/server";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { getTournamentMeta } from "@/lib/metadata/dashboard-meta";
import { tournamentContexts } from "@/lib/metadata/tournament-meta";
import { TEAM_MATCH_ORDER } from "@/lib/team/match-order";
import { requireTournamentPage } from "@/lib/page-guards/tournament";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const t = await getTranslations("broadcast");
  const tournament = await getTournamentMeta(id);
  if (!tournament) return {};
  return {
    title: buildPageTitle({ page: t("title"), contexts: tournamentContexts(tournament) }),
  };
}

export default async function BroadcastPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  const { id } = await params;
  await requireTournamentPage(id);

  const tournament = await db.tournament.findUnique({
    where: { id },
    select: {
      id: true,
      name: true,
      type: true,
      status: true,
      createdById: true,
      publicSlug: true,
      rounds: true,
      timeControlType: true,
      federation: true,
      registrationOpen: true,
      checkInEnabled: true,
      _count: { select: { players: true, teams: true } },
    },
  });
  if (!tournament) notFound();

  // Access resolves through the request-cached, DB-authoritative
  // getTournamentAccess — the same gate as the tournament layout. Foreign
  // arbiters (READ_ONLY) and no-access visitors are bounced; OWNER/FULL/
  // OPERATIONS — including an ADMIN with a stale JWT role — stay.
  const access = await getTournamentAccess(id);
  if (!access || access.readOnly) redirect(`/tournaments/${id}`);

  const isTeam = isTeamTournament(tournament.type);

  const rounds = await db.round.findMany({
    where: { tournamentId: id },
    orderBy: { roundNumber: "asc" },
    select: { id: true, roundNumber: true },
  });

  // Manual-match targets per round (≤500 in-tournament rows by design).
  const matchTargets: Record<string, MatchTarget[]> = {};
  if (isTeam) {
    const teamPairings = await db.teamPairing.findMany({
      where: { round: { tournamentId: id } },
      // The order the pairings list them in (venue boards count across matches).
      orderBy: TEAM_MATCH_ORDER,
      select: {
        roundId: true,
        homeTeam: { select: { name: true } },
        awayTeam: { select: { name: true } },
        boardPairings: {
          orderBy: { boardNumber: "asc" },
          select: {
            id: true,
            boardNumber: true,
            whitePlayer: { select: { name: true } },
            blackPlayer: { select: { name: true } },
          },
        },
      },
    });
    for (const tp of teamPairings) {
      const list = (matchTargets[tp.roundId] ??= []);
      for (const bp of tp.boardPairings) {
        list.push({
          id: bp.id,
          kind: "boardPairing",
          label: `${tp.homeTeam.name} – ${tp.awayTeam?.name ?? "—"} · ${bp.boardNumber}: ${bp.whitePlayer.name} – ${bp.blackPlayer?.name ?? "—"}`,
        });
      }
    }
  } else {
    const pairings = await db.pairing.findMany({
      where: { round: { tournamentId: id } },
      orderBy: [{ boardNumber: "asc" }, { koMatchNumber: "asc" }],
      select: {
        id: true,
        roundId: true,
        boardNumber: true,
        whitePlayer: { select: { name: true } },
        blackPlayer: { select: { name: true } },
      },
    });
    for (const p of pairings) {
      (matchTargets[p.roundId] ??= []).push({
        id: p.id,
        kind: "pairing",
        label: `${p.boardNumber}: ${p.whitePlayer.name} – ${p.blackPlayer?.name ?? "—"}`,
      });
    }
  }

  return (
    <div>
      <TournamentHero
        id={tournament.id}
        name={tournament.name}
        type={tournament.type}
        status={tournament.status as StatusKind}
        publicSlug={tournament.publicSlug}
        totalRounds={tournament.rounds}
        playerCount={tournament._count.players}
        teamCount={isTeam ? tournament._count.teams : undefined}
        timeControlType={tournament.timeControlType}
        federation={tournament.federation}
        registrationOpen={tournament.registrationOpen}
        checkInEnabled={tournament.checkInEnabled}
      />
      <div className="px-4 py-6 sm:px-6 lg:px-8">
        <BroadcastTab
          tournamentId={tournament.id}
          rounds={rounds}
          matchTargets={matchTargets}
        />
      </div>
    </div>
  );
}
