import { getTranslations } from "next-intl/server";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { sessionPredatesConfirmation } from "@/lib/auth-helpers";
import { signOutAction } from "@/app/(dashboard)/actions/sign-out";
import { ContentWrapper } from "@/components/nav/content-wrapper";
import { Button } from "@/components/ui/button";

/**
 * The pages of a user's league grants (captain, club admin). Final review M2:
 * a session that signed in before the account's last address confirmation
 * (`User.addressConfirmedAt`) holds no league grant — the page asks to sign
 * in again (the API guards answer 401 officialSessionStale the same way).
 * Not a redirect to /login: the login page sends a signed-in user on.
 */
export default async function MyLeagueLayout({ children }: { children: React.ReactNode }) {
  const session = await auth();
  if (session?.user?.id) {
    const user = await db.user.findUnique({ where: { id: session.user.id }, select: { addressConfirmedAt: true } });
    if (sessionPredatesConfirmation(session, user?.addressConfirmedAt)) {
      const t = await getTranslations("leagueApi");
      return (
        <ContentWrapper>
          <div className="space-y-3" data-testid="league-session-stale">
            <p className="text-sm">{t("officials.sessionStale")}</p>
            <form action={signOutAction}>
              <Button type="submit">{t("officials.signInAgain")}</Button>
            </form>
          </div>
        </ContentWrapper>
      );
    }
  }
  return children;
}
