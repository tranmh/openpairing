import type { Metadata } from "next";
import { auth } from "@/lib/auth";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { TournamentWizard } from "@/components/tournament/tournament-wizard";
import { PageHeader } from "@/components/board-grid/page-header";
import { canManageTournaments } from "@/lib/auth-helpers";
import { buildPageTitle } from "@/lib/metadata/page-title";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("pageTitle");
  return { title: buildPageTitle({ page: t("newTournament") }) };
}

export default async function NewTournamentPage() {
  const session = await auth();
  if (!session?.user) redirect("/login?next=/tournaments/new");
  // Centralized allow-list (ARBITER / ADMIN / SUPER_ADMIN). Previously a
  // bare `role !== "ARBITER" && role !== "ADMIN"` check bounced
  // SUPER_ADMIN to /tournaments — same single-role-list pattern that hit
  // the /admin layout and requireArbiterOrAdmin. Delegating to the
  // helper keeps the page in lockstep with the API guard
  // (requireArbiterOrAdmin → POST /api/tournaments).
  const role = (session.user as { role?: string }).role ?? "";
  if (!canManageTournaments(role)) redirect("/tournaments");

  const t = await getTranslations("tournament");

  return (
    <div className="bg">
      <PageHeader
        title={t("createTournament")}
        subtitle={t("createTournamentSubtitle")}
      />
      <div style={{ padding: "24px 32px", maxWidth: 1100 }}>
        <TournamentWizard />
      </div>
    </div>
  );
}
