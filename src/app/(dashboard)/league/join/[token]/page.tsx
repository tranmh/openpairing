import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ContentWrapper } from "@/components/nav/content-wrapper";
import { JoinClubButton } from "@/components/league/rating/join-button";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { leagueInviteTokenHash } from "@/lib/invite-token";
import { buildPageTitle } from "@/lib/metadata/page-title";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("clubRating");
  return { title: buildPageTitle({ page: t("join") }) };
}

/** The invitation link of a club member: links the signed-in account to them. */
export default async function JoinClubPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const session = await auth();
  if (!session?.user?.id) redirect(`/login?callbackUrl=${encodeURIComponent(`/league/join/${token}`)}`);
  const member = await db.clubMember.findFirst({
    where: { inviteTokenHash: leagueInviteTokenHash(token), active: true, inviteExpiresAt: { gt: new Date() } },
    select: { name: true, club: { select: { name: true } } },
  });
  const t = await getTranslations("clubRating");
  return (
    <ContentWrapper>
      <h1 className="mb-4 text-2xl font-bold">{t("join")}</h1>
      {member ? (
        <div className="space-y-4">
          <p>{t("joinAs", { member: member.name, club: member.club.name, email: session.user.email ?? "" })}</p>
          <JoinClubButton token={token} />
        </div>
      ) : (
        <p data-testid="club-join-refused">{t("errors.inviteInvalid")}</p>
      )}
    </ContentWrapper>
  );
}
