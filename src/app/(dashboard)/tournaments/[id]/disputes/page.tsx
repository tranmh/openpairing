import { resolutionLabel } from "@/lib/league/dispute-resolution";
import type { Metadata } from "next";
import { redirect, notFound } from "next/navigation";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { getTranslations } from "next-intl/server";
import { TournamentHero } from "@/components/tournament/tournament-hero";
import { getTournamentAccess } from "@/lib/tournament-access";
import { Tag, type StatusKind } from "@/components/board-grid";
import { isTeamTournament } from "@/lib/tournament-types";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { getTournamentMeta } from "@/lib/metadata/dashboard-meta";
import { tournamentContexts } from "@/lib/metadata/tournament-meta";
import { requireTournamentPage } from "@/lib/page-guards/tournament";

interface PageProps {
  params: Promise<{ id: string }>;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const t = await getTranslations("pageTitle");
  const tournament = await getTournamentMeta(id);
  if (!tournament) return {};
  return {
    title: buildPageTitle({
      page: t("disputes"),
      contexts: tournamentContexts(tournament),
    }),
  };
}

export default async function DisputesPage({ params }: PageProps) {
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
  // getTournamentAccess — the same helper the layout uses, so page and shell
  // can't drift. Foreign arbiters (READ_ONLY) and no-access visitors are
  // bounced; OWNER/FULL/OPERATIONS — admin tier, owner, or collaborator,
  // including an ADMIN with a stale JWT role — stay. Collaborators handle
  // results, and disputes are about results.
  const access = await getTournamentAccess(id);
  if (!access || access.readOnly) redirect(`/tournaments/${id}`);

  const t = await getTranslations("disputes");
  const disputes = await db.resultDispute.findMany({
    where: {
      OR: [
        { pairing: { round: { tournamentId: id } } },
        { boardPairing: { teamPairing: { round: { tournamentId: id } } } },
      ],
    },
    include: {
      raisedBy: { select: { id: true, name: true } },
      pairing: {
        include: {
          round: { select: { roundNumber: true } },
          whitePlayer: { select: { name: true } },
          blackPlayer: { select: { name: true } },
        },
      },
      boardPairing: {
        include: {
          teamPairing: { include: { round: { select: { roundNumber: true } } } },
          whitePlayer: { select: { name: true } },
          blackPlayer: { select: { name: true } },
        },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  const statusToVariant: Record<string, "warn" | "ok" | "err"> = {
    PENDING: "warn",
    RESOLVED: "ok",
    REJECTED: "err",
  };
  const statusToPanel: Record<string, string> = {
    PENDING: "bg-panel live",
    RESOLVED: "bg-panel done",
    REJECTED: "bg-panel warn",
  };

  const isTeam = isTeamTournament(tournament.type);
  const pendingCount = disputes.filter((d) => d.status === "PENDING").length;
  const resolvedCount = disputes.length - pendingCount;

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
      <div className="px-4 py-6 sm:px-6 lg:px-8 space-y-4">
        <h2 className="bg-h2">
          {t("title")}{" "}
          <span className="count">
            {pendingCount} {t("statusPending")}
            {resolvedCount > 0 && ` · ${resolvedCount} ${t("statusResolved")}`}
          </span>
        </h2>

        {disputes.length === 0 && (
          <div className="bg-empty">
            <h3>{t("empty")}</h3>
          </div>
        )}

        {disputes.map((d) => {
          const round = d.pairing?.round.roundNumber ?? d.boardPairing?.teamPairing.round.roundNumber;
          const white = d.pairing?.whitePlayer.name ?? d.boardPairing?.whitePlayer.name;
          const black = d.pairing?.blackPlayer?.name ?? d.boardPairing?.blackPlayer?.name;
          return (
            <div key={d.id} className={statusToPanel[d.status] ?? "bg-panel"}>
              <div className="bg-panel-pad">
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "baseline",
                    gap: 12,
                    flexWrap: "wrap",
                    marginBottom: 8,
                  }}
                >
                  <span
                    style={{
                      fontSize: "0.625rem",
                      letterSpacing: ".14em",
                      textTransform: "uppercase",
                      color: "var(--bg-muted)",
                    }}
                  >
                    {t("round")} {round}
                  </span>
                  <Tag variant={statusToVariant[d.status] ?? "default"}>
                    {d.status}
                  </Tag>
                </div>
                <h3 style={{ margin: "4px 0 10px", fontSize: "1rem" }}>
                  {white} vs {black ?? "(BYE)"}
                </h3>
                <dl style={{ fontSize: "0.8125rem", lineHeight: 1.6, margin: 0 }}>
                  <div>
                    <strong>{t("raisedBy")}:</strong> {d.raisedBy?.name ?? t("raisedByTeamOfficial")}
                  </div>
                  <div>
                    <strong>{t("claimed")}:</strong> {d.claimedResult}
                  </div>
                  <div>
                    <strong>{t("reason")}:</strong> {d.reason}
                  </div>
                  {d.resolution && (
                    <div>
                      <strong>{t("resolution")}:</strong> {resolutionLabel(d.resolution, t)}
                    </div>
                  )}
                </dl>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
