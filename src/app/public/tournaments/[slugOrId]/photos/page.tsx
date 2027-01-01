import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { loadChromeData } from "@/lib/public/chrome-data";
import { PublicTournamentChrome } from "@/components/public/public-tournament-chrome";
import {
  PublicPhotoGallery,
  type GalleryPhoto,
} from "@/components/public/public-photo-gallery";
import { imageFilePath } from "@/lib/images/service";

export default async function PublicPhotosPage({
  params,
}: {
  params: Promise<{ slugOrId: string }>;
}) {
  const { slugOrId } = await params;
  const chrome = await loadChromeData(slugOrId);
  const { tournament, basePath } = chrome;
  const t = await getTranslations("tournamentImages");

  const images = await db.tournamentImage.findMany({
    where: { tournamentId: tournament.id, kind: "GALLERY", status: "APPROVED" },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
  });

  const photos: GalleryPhoto[] = images.map((img) => ({
    id: img.id,
    thumbUrl: imageFilePath(tournament.id, img.id, "thumb"),
    fullUrl: imageFilePath(tournament.id, img.id, "full"),
    caption: img.caption,
    width: img.width,
    height: img.height,
  }));

  return (
    <>
      <PublicTournamentChrome
        activeTab="photos"
        basePath={basePath}
        tournament={tournament}
        currentRound={chrome.currentRound}
        roundsPlayed={chrome.roundsPlayed}
        event={chrome.event}
        editHref={chrome.editHref}
        playerCount={chrome.playerCount}
        hasBroadcastGames={chrome.hasBroadcastGames}
      />
      <div className="mx-auto max-w-6xl" style={{ padding: "24px 32px" }}>
        <h2 style={{ fontSize: "1.375rem", margin: "0 0 16px" }}>{t("gallery")}</h2>
        <PublicPhotoGallery photos={photos} />
      </div>
    </>
  );
}
