import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { auth } from "@/lib/auth";
import { canManageTournaments } from "@/lib/auth-helpers";
import { ContentWrapper } from "@/components/nav/content-wrapper";
import { ClubForm } from "@/components/league/club-form";
import { buildPageTitle } from "@/lib/metadata/page-title";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("league");
  return { title: buildPageTitle({ page: t("clubs.create") }) };
}

export default async function NewLeagueClubPage() {
  const session = await auth();
  if (!session?.user) redirect("/login");
  if (!canManageTournaments((session.user as { role?: string }).role ?? "")) redirect("/tournaments");
  const t = await getTranslations("league");
  return (
    <ContentWrapper>
      <h1 className="mb-6 text-2xl font-bold">{t("clubs.create")}</h1>
      <ClubForm mode="create" />
    </ContentWrapper>
  );
}
