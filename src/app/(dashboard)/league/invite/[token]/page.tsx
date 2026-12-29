import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { ContentWrapper } from "@/components/nav/content-wrapper";
import { InviteAccept } from "@/components/league/captain/invite-accept";
import { emailEquals } from "@/lib/email/address";
import { leagueInviteRefusal, leagueInviteTokenHash } from "@/lib/invite-token";
import { INVITE_SELECT, inviteTargetView, isInvitedAddress, maskEmail } from "@/lib/league/officials";
import { buildPageTitle } from "@/lib/metadata/page-title";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("captain");
  return { title: buildPageTitle({ page: t("inviteTitle") }) };
}

/**
 * An invitation to become a team official or club admin (Phase 5), from the
 * link in its mail: what it grants, and the way to accept it (signed in with
 * the invited address: one click; signed in with another: refused, both
 * addresses named — the invited one masked (review M7); no account of the
 * invited address: create one; an account exists: sign in first). An
 * unknown, used, revoked or expired link says so. The invited address leaves
 * the server only masked (review m7).
 */
export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const t = await getTranslations("captain");
  const invite = await db.leagueInvite.findUnique({ where: { tokenHash: leagueInviteTokenHash(token) }, select: INVITE_SELECT });
  const refusal = leagueInviteRefusal(invite, new Date());
  const target = invite && !refusal ? await inviteTargetView(invite) : null;
  if (!invite || refusal || !target) {
    return (
      <ContentWrapper>
        <h1 className="mb-4 text-2xl font-bold">{t("inviteTitle")}</h1>
        <p data-testid="invite-refused">{t(`inviteState.${refusal ?? "inviteNotFound"}`)}</p>
      </ContentWrapper>
    );
  }
  const session = await auth();
  const signedInId = session?.user?.id ?? null;
  const account = signedInId ? await db.user.findUnique({ where: { id: signedInId }, select: { email: true } }) : null;
  const accountExists = signedInId ? true : (await db.user.findFirst({ where: { email: emailEquals(invite.email) }, select: { id: true } })) !== null;
  const mode = signedInId
    ? isInvitedAddress(invite, account?.email)
      ? "signedIn"
      : "otherAccount"
    : accountExists
      ? "signInFirst"
      : "createAccount";
  const masked = maskEmail(invite.email);
  const what =
    target.kind === "team"
      ? t("inviteTeam", { role: t(`role.${target.role ?? "CAPTAIN"}`), team: target.team.name, division: target.division.name })
      : t("inviteClub", { club: target.club.name });
  return (
    <ContentWrapper>
      <h1 className="mb-4 text-2xl font-bold">{t("inviteTitle")}</h1>
      <p className="mb-2" data-testid="invite-what">
        {what}
      </p>
      <p className="mb-4 text-sm text-muted-foreground">{t("inviteFor", { email: masked })}</p>
      <InviteAccept
        token={token}
        maskedEmail={masked}
        accountEmail={mode === "otherAccount" ? (account?.email ?? "") : undefined}
        mode={mode}
        loginHref={`/login?callbackUrl=${encodeURIComponent(`/league/invite/${token}`)}`}
      />
    </ContentWrapper>
  );
}
