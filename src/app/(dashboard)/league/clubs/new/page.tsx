import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { auth } from "@/lib/auth";
import { ContentWrapper } from "@/components/nav/content-wrapper";
import { ClubForm } from "@/components/league/club-form";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { getFormat } from "@/i18n/get-format";
import { nextClubAllowedAt } from "@/lib/league/club-create";
import { requireCurrentLeagueSession } from "@/lib/page-guards/league";
import { isAdminTier } from "@/lib/roles";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("league");
  return { title: buildPageTitle({ page: t("clubs.create") }) };
}

/** Every account may create a club, one per month, an admin any number (club-create.ts). */
export default async function NewLeagueClubPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/login?next=/league/clubs/new");
  await requireCurrentLeagueSession();
  const nextAt = await nextClubAllowedAt(session.user, new Date());
  const format = await getFormat();
  const t = await getTranslations("league");
  const tClubs = await getTranslations("clubs");
  return (
    <ContentWrapper>
      <h1 className="mb-6 text-2xl font-bold">{t("clubs.create")}</h1>
      {nextAt ? (
        <p className="bg-form-card text-sm" data-testid="club-monthly-limit">
          {t("clubs.monthlyLimit", { date: format.date(nextAt) })}
        </p>
      ) : (
        <>
          <p className="mb-4 text-sm text-muted-foreground">
            {tClubs("groupsHint")} {t("clubs.createHint")}
            {!isAdminTier(session.user.role) && <> {t("clubs.oneClubPerMonth")}</>}
          </p>
          <ClubForm mode="create" />
        </>
      )}
    </ContentWrapper>
  );
}
