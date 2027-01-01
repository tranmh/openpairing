import type { Metadata } from "next";
import Link from "next/link";
import { auth } from "@/lib/auth";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { TournamentForm } from "@/components/tournament/tournament-form";
import { PageHeader } from "@/components/board-grid/page-header";
import { canManageTournaments } from "@/lib/auth-helpers";
import { buildPageTitle } from "@/lib/metadata/page-title";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("pageTitle");
  return { title: buildPageTitle({ page: t("newTournament") }) };
}

/**
 * Expert (classic) create surface: the full 9-tab <TournamentForm>. The
 * step-by-step wizard at /tournaments/new is the default entry; this page is
 * the escape hatch for power users who want every option on one screen. Same
 * role guard as the wizard (mirrors requireArbiterOrAdmin on POST).
 */
export default async function ExpertNewTournamentPage() {
  const session = await auth();
  if (!session?.user) redirect("/login");
  const role = (session.user as { role?: string }).role ?? "";
  if (!canManageTournaments(role)) redirect("/tournaments");

  const t = await getTranslations("tournament");
  const tw = await getTranslations("wizard");

  return (
    <div className="bg">
      <PageHeader
        title={t("createTournament")}
        subtitle={t("createTournamentSubtitle")}
      />
      <div style={{ padding: "24px 32px", maxWidth: 1100 }}>
        <p style={{ marginBottom: 16, fontSize: "0.8125rem" }}>
          <Link
            href="/tournaments/new"
            className="underline text-[var(--bg-muted)] hover:text-[var(--bg-ink)]"
          >
            {tw("backToWizard")}
          </Link>
        </p>
        <TournamentForm mode="create" />
      </div>
    </div>
  );
}
