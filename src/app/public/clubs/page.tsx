import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { ClubDirectory } from "@/components/clubs/club-directory";
import { parseClubView } from "@/lib/clubs/kind";
import { isOfflineProfile } from "@/lib/offline/profile";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("pageTitle");
  return { title: buildPageTitle({ page: t("clubs") }) };
}

/** The club directory: official clubs or the users' groups (`?view=groups`), with the filters in the address. */
export default async function ClubsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const text = (key: string) => (typeof sp[key] === "string" ? sp[key].slice(0, 200) : "");
  const initial = { view: parseClubView(sp.view), q: text("q"), postalCode: text("postalCode"), city: text("city") };
  const t = await getTranslations("clubs");
  const tRankings = await getTranslations("rankings");
  return (
    <div style={{ padding: "24px 32px", maxWidth: 1100, margin: "0 auto" }}>
      <h1 className="bg-h1">{t("directoryTitle")}</h1>
      {/* Keyed: a link to another view or search starts the directory again. */}
      <ClubDirectory
        key={JSON.stringify(initial)}
        initial={initial}
        // Groups are created on the hosted server only.
        canCreateGroup={!isOfflineProfile()}
        officialIntro={
          <>
            <p style={{ color: "var(--bg-muted, #666)" }}>{t("directorySubtitle")}</p>
            <p>
              <Link href="/public/players/rankings">{tRankings("entryLink")}</Link>
            </p>
            <p>
              <Link href="/public/clubs/talent-pipeline">{t("pipelineLink")}</Link>
            </p>
          </>
        }
      />
    </div>
  );
}
