import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { PlayerLookup } from "@/components/clubs/player-lookup";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("pageTitle");
  return { title: buildPageTitle({ page: t("players") }) };
}

export default async function PlayersLookupPage() {
  const t = await getTranslations("ratingLookup");
  const tRankings = await getTranslations("rankings");
  return (
    <div style={{ padding: "24px 32px", maxWidth: 1100, margin: "0 auto" }}>
      <h1 className="bg-h1">{t("title")}</h1>
      <p style={{ color: "var(--bg-muted, #666)", marginBottom: 20 }}>
        {t("subtitle")}
      </p>
      <p style={{ marginBottom: 20 }}>
        <Link href="/public/players/rankings">{tRankings("entryLink")}</Link>
      </p>
      <p style={{ marginBottom: 20 }}>
        <Link href="/public/players/movers">{tRankings("moversLink")}</Link>
      </p>
      <PlayerLookup />
    </div>
  );
}
