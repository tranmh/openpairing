import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { loadClubRoster } from "@/lib/clubs/load-club-roster";
import { ClubKindBadge } from "@/components/clubs/club-kind-badge";
import { ClubRoster, type RosterEntry } from "@/components/clubs/club-roster";
import { ClubLocationMap } from "@/components/clubs/club-location-map";
import { PublicJsonExportButton } from "@/components/public/public-json-export-button";
import { PublicPrintButton } from "@/components/public/public-print-button";
import { buildPageTitle } from "@/lib/metadata/page-title";
import {
  formatSignedDelta,
  formatSignedInt,
} from "@/lib/clubs/talent-pipeline-format";

export const dynamic = "force-dynamic";

interface PageProps {
  params: Promise<{ slugOrId: string }>;
}

async function findClub(slugOrId: string) {
  return db.club.findFirst({
    where: { OR: [{ slug: slugOrId }, { id: slugOrId }] },
    select: {
      slug: true,
      name: true,
      clubKey: true,
      federation: true,
      city: true,
      postalCode: true,
      state: true,
      latitude: true,
      longitude: true,
      memberCount: true,
      avgDwz: true,
      topDwz: true,
      avgElo: true,
      topElo: true,
      youthCount: true,
      youthDeltaMedian12m: true,
      youthTop10Count: true,
      youthAgeAdjustedMedian: true,
    },
  });
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slugOrId } = await params;
  const t = await getTranslations("pageTitle");
  const club = await findClub(slugOrId);
  return {
    title: buildPageTitle({
      page: t("clubProfile"),
      contexts: club ? [club.name] : [],
    }),
  };
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="bg-form-card" style={{ margin: 0, padding: 16, minWidth: 120 }}>
      <div style={{ fontSize: "0.75rem", color: "var(--bg-muted, #666)" }}>{label}</div>
      <div style={{ fontSize: "1.5rem", fontWeight: 600 }}>{value}</div>
    </div>
  );
}

export default async function ClubProfilePage({ params }: PageProps) {
  const { slugOrId } = await params;
  const club = await findClub(slugOrId);
  if (!club) notFound();

  const t = await getTranslations("clubs");
  const tRankings = await getTranslations("rankings");
  const tJoin = await getTranslations("clubJoin");
  const roster = (await loadClubRoster({
    clubKey: club.clubKey,
    name: club.name,
  })) as unknown as RosterEntry[];

  const location = [club.postalCode, club.city].filter(Boolean).join(" ");

  return (
    <div style={{ padding: "24px 32px", maxWidth: 1100, margin: "0 auto" }}>
      <div
        className="print:hidden"
        style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}
      >
        <PublicJsonExportButton
          href={`/api/public/clubs/${club.slug}/export.json`}
        />
        <PublicPrintButton />
      </div>
      <h1 className="bg-h1">
        {club.name} <ClubKindBadge kind="official" />
      </h1>
      <p style={{ color: "var(--bg-muted, #666)" }}>
        {[location, club.state, club.federation].filter(Boolean).join(" · ") || "—"}
      </p>
      {/* An official club comes from the rating lists: nobody runs it here. */}
      <p className="print:hidden text-sm" style={{ color: "var(--bg-muted, #666)" }} data-testid="club-join-no-manager">
        {tJoin("noManager")}
      </p>

      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", margin: "20px 0" }}>
        <Stat label={t("colMembers")} value={club.memberCount} />
        <Stat label={t("statAvgDwz")} value={club.avgDwz ?? "—"} />
        <Stat label={t("statTopDwz")} value={club.topDwz ?? "—"} />
        <Stat label={t("statAvgElo")} value={club.avgElo ?? "—"} />
        <Stat label={t("statTopElo")} value={club.topElo ?? "—"} />
        <Stat label={t("statYouthCount")} value={club.youthCount} />
        <Stat
          label={t("statYouthDelta")}
          value={formatSignedDelta(club.youthDeltaMedian12m)}
        />
        <Stat label={t("statYouthTop10")} value={club.youthTop10Count} />
        <Stat
          label={t("statYouthAgeAdjusted")}
          value={formatSignedInt(club.youthAgeAdjustedMedian)}
        />
      </div>

      <p style={{ marginBottom: 20 }}>
        <Link href="/public/clubs/talent-pipeline">{t("pipelineLink")}</Link>
      </p>

      {club.latitude != null && club.longitude != null && (
        <section className="print:hidden" style={{ margin: "20px 0" }}>
          <h2 className="bg-h2">{t("locationTitle")}</h2>
          <ClubLocationMap
            name={club.name}
            latitude={club.latitude}
            longitude={club.longitude}
          />
        </section>
      )}

      <h2 className="bg-h2">{t("rosterTitle")}</h2>
      <p style={{ marginBottom: 12 }}>
        <Link href={`/public/players/rankings?club=${encodeURIComponent(club.slug)}`}>
          {tRankings("clubRankingLink")}
        </Link>
      </p>
      <ClubRoster roster={roster} />
    </div>
  );
}
