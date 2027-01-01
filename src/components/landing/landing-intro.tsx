import Link from "next/link";
import { getTranslations } from "next-intl/server";

/** What the site is, in one sentence, and the way to a new tournament: the first thing on the home page. */
export async function LandingIntro() {
  const t = await getTranslations("landing");
  return (
    <section className="landing-intro">
      <h1>{t("intro")}</h1>
      <Link href="/tournaments/new" className="bg-btn acc">
        {t("createTournamentCta")}
      </Link>
    </section>
  );
}
