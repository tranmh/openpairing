import type { Metadata } from "next";
import { db } from "@/lib/db";
import { auth } from "@/lib/auth";
import { redirect, notFound } from "next/navigation";
import { CheckInDashboard } from "@/components/tournament/check-in-dashboard";
import { SectionHelp } from "@/components/ui/section-help";
import { getTournamentAccess } from "@/lib/tournament-access";
import { DashboardPrintRow } from "@/components/print/dashboard-print-row";
import { TournamentHero } from "@/components/tournament/tournament-hero";
import type { StatusKind } from "@/components/board-grid";
import { isTeamTournament } from "@/lib/tournament-types";
import { getTranslations } from "next-intl/server";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { getTournamentMeta } from "@/lib/metadata/dashboard-meta";
import { tournamentContexts } from "@/lib/metadata/tournament-meta";
import { requireTournamentPage } from "@/lib/page-guards/tournament";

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
      page: t("checkIn"),
      contexts: tournamentContexts(tournament),
    }),
  };
}

export default async function CheckInPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await auth();
  if (!session?.user) redirect("/login");

  const { id } = await params;
  await requireTournamentPage(id);

  const tournament = await db.tournament.findUnique({
    where: { id },
    include: {
      players: {
        where: { active: true },
        include: { checkIn: true },
        orderBy: { startingRank: "asc" },
      },
      roundsList: {
        where: { status: "COMPLETED" },
        select: { id: true },
        take: 1,
      },
      _count: { select: { teams: true } },
    },
  });

  if (!tournament) notFound();

  // Read-only (foreign arbiter) access: check-in exposes player emails and
  // toggle actions — redirect to the overview. APIs already 403.
  const access = await getTournamentAccess(id);
  if (access?.readOnly) redirect(`/tournaments/${id}`);

  const players = tournament.players.map((p) => ({
    id: p.id,
    name: p.name,
    startingRank: p.startingRank,
    email: p.email,
    checkedIn: !!p.checkIn,
    checkInMethod: p.checkIn?.method || null,
    checkedAt: p.checkIn?.checkedAt?.toISOString() || null,
  }));

  const checkedIn = players.filter((p) => p.checkedIn).length;
  const hasCompletedRounds = tournament.roundsList.length > 0;

  const t = await getTranslations("checkIn");
  const th = await getTranslations("arbiterHelp");
  const isTeam = isTeamTournament(tournament.type);

  return (
    <div>
      <TournamentHero
        id={tournament.id}
        name={tournament.name}
        type={tournament.type}
        status={tournament.status as StatusKind}
        publicSlug={tournament.publicSlug}
        totalRounds={tournament.rounds}
        playerCount={players.length}
        teamCount={isTeam ? tournament._count.teams : undefined}
        timeControlType={tournament.timeControlType}
        federation={tournament.federation}
        registrationOpen={tournament.registrationOpen}
        checkInEnabled={tournament.checkInEnabled}
      />
      <div className="px-4 py-6 sm:px-6 lg:px-8 space-y-4">
        <DashboardPrintRow
          slugOrId={tournament.publicSlug ?? tournament.id}
          surface="check-in"
        />

        {/* Stat tiles: checked-in / pending / total — same composition as ArbCheckIn */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
            gap: 12,
            marginBottom: 8,
          }}
        >
          <CheckInStat label={t("checkedIn")} value={checkedIn} variant="live" />
          <CheckInStat
            label={t("pending")}
            value={Math.max(0, players.length - checkedIn)}
            variant="warn"
          />
          <CheckInStat label={t("total")} value={players.length} />
        </div>

        <h2 className="bg-h2">
          {t("checkIn")}{" "}
          <span className="count">
            {checkedIn} / {players.length}
          </span>
        </h2>
        <SectionHelp text={th("checkIn.section")} />
        <CheckInDashboard
          players={players}
          tournamentId={id}
          total={players.length}
          checkedIn={checkedIn}
          readOnly={hasCompletedRounds}
        />
      </div>
    </div>
  );
}

function CheckInStat({
  label,
  value,
  variant,
}: {
  label: string;
  value: number;
  variant?: "live" | "warn";
}) {
  return (
    <div className={`bg-panel${variant ? " " + variant : ""}`}>
      <div className="bg-panel-pad">
        <div
          style={{
            fontSize: "0.625rem",
            color: "var(--bg-muted)",
            letterSpacing: ".14em",
            textTransform: "uppercase",
          }}
        >
          {label}
        </div>
        <div style={{ fontSize: "1.875rem", fontWeight: 600, marginTop: 6 }}>{value}</div>
      </div>
    </div>
  );
}
