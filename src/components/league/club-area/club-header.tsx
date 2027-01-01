import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { ClubKindBadge } from "@/components/clubs/club-kind-badge";

type Tab = "tournaments" | "rating" | "settings" | "club";

/** The club area's heading and tabs: what the viewer may open (docs/plans/club-rating.md, "Club area"). */
export async function ClubHeader({ access, active }: { access: { club: { id: string; name: string }; isAdmin: boolean; isOfficial: boolean }; active: Tab }) {
  const t = await getTranslations("clubRating");
  const tc = await getTranslations("captain");
  const { club, isAdmin, isOfficial } = access;
  const base = `/league/my/clubs/${club.id}`;
  const tabs: { id: Tab; href: string; label: string }[] = [
    { id: "tournaments", href: `${base}/tournaments`, label: t("tournaments") },
    { id: "rating", href: `${base}/rating`, label: t("title") },
    ...(isAdmin
      ? [
          { id: "settings" as const, href: `${base}/rating/settings`, label: t("manage") },
          // The club's own admins edit it here; its creator and the admin tier on the club list's page.
          { id: "club" as const, href: isOfficial ? base : `/league/clubs/${club.id}`, label: tc("clubTitle") },
        ]
      : []),
  ];
  return (
    <>
      <p className="mb-2 text-sm">
        <Link href="/league/my" className="hover:underline">
          ← {t("myClubs")}
        </Link>
      </p>
      <h1 className="mb-4 text-2xl font-bold">
        {club.name} <ClubKindBadge kind="group" />
      </h1>
      <nav className="mb-6 flex flex-wrap gap-2" aria-label={club.name} data-testid="club-nav">
        {tabs.map((tab) => (
          <Link key={tab.id} href={tab.href} className={tab.id === active ? "bg-btn sm" : "bg-btn sm ghost"} aria-current={tab.id === active ? "page" : undefined}>
            {tab.label}
          </Link>
        ))}
      </nav>
    </>
  );
}
