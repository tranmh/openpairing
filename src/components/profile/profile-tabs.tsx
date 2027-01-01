import Link from "next/link";
import { getTranslations } from "next-intl/server";

export const PROFILE_TABS = ["statistics", "tournaments", "games"] as const;
export type ProfileTab = (typeof PROFILE_TABS)[number];
export const readProfileTab = (value: string | undefined): ProfileTab => PROFILE_TABS.find((t) => t === value) ?? "statistics";

/** The three sections of a player profile. */
export async function ProfileTabs({ path, active }: { path: string; active: ProfileTab }) {
  const t = await getTranslations("playerProfile");
  const label = { statistics: t("tabs.statistics"), tournaments: t("tournaments"), games: t("games") };
  return (
    <nav aria-label={t("tabs.label")} className="flex flex-wrap gap-2 print:hidden" style={{ padding: "16px 32px" }} data-testid="profile-tabs">
      {PROFILE_TABS.map((tab) => (
        <Link key={tab} href={tab === "statistics" ? path : `${path}?tab=${tab}`} className={tab === active ? "bg-btn sm" : "bg-btn sm ghost"} aria-current={tab === active ? "page" : undefined}>
          {label[tab]}
        </Link>
      ))}
    </nav>
  );
}
