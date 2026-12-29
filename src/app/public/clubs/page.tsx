import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { ClubDirectory } from "@/components/clubs/club-directory";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("pageTitle");
  return { title: buildPageTitle({ page: t("clubs") }) };
}

export default async function ClubsPage() {
  const t = await getTranslations("clubs");
  const tRankings = await getTranslations("rankings");
  return (
    <div style={{ padding: "24px 32px", maxWidth: 1100, margin: "0 auto" }}>
      <h1 className="bg-h1">{t("directoryTitle")}</h1>
      <p style={{ color: "var(--bg-muted, #666)", marginBottom: 20 }}>
        {t("directorySubtitle")}
      </p>
      <p style={{ marginBottom: 20 }}>
        <Link href="/public/players/rankings">{tRankings("entryLink")}</Link>
      </p>
      <p style={{ marginBottom: 20 }}>
        <Link href="/public/clubs/talent-pipeline">{t("pipelineLink")}</Link>
      </p>
      <ClubDirectory />
    </div>
  );
}
