import { NextResponse } from "next/server";
import { resolvePublicTournamentForApi } from "@/lib/public/resolve-public-tournament";
import { verifyCheckInSignature } from "@/lib/qr";
import { db } from "@/lib/db";
import { getTranslations } from "next-intl/server";
import { escapeHtml } from "@/lib/email-templates";
import { route } from "@/lib/api/route";

type Params = { slugOrId: string };

export const GET = route<Params>(
  "GET /api/public/tournaments/[slugOrId]/check-in/qr-scan",
  { ns: "common" },
  async (request, { slugOrId }) => {
    const t = await getTranslations("apiError");
    const tCheckIn = await getTranslations("checkIn");

    const tournament = await resolvePublicTournamentForApi(slugOrId);
    if (!tournament) {
      return NextResponse.json(
        { error: t("tournamentNotFound") },
        { status: 404 }
      );
    }

    if (!tournament.checkInEnabled) {
      return NextResponse.json(
        { error: t("checkInNotEnabled") },
        { status: 403 }
      );
    }

    const url = new URL(request.url);
    const playerId = url.searchParams.get("playerId");
    const sig = url.searchParams.get("sig");

    if (!playerId || !sig) {
      return NextResponse.json(
        { error: t("missingParameters") },
        { status: 400 }
      );
    }

    if (!verifyCheckInSignature(playerId, tournament.id, sig)) {
      return NextResponse.json(
        { error: t("invalidQrCode") },
        { status: 403 }
      );
    }

    const player = await db.player.findUnique({
      where: { id: playerId },
    });

    if (!player || player.tournamentId !== tournament.id) {
      return NextResponse.json(
        { error: t("playerNotFound") },
        { status: 404 }
      );
    }

    // Create check-in (upsert to be idempotent)
    await db.checkIn.upsert({
      where: { playerId: player.id },
      create: {
        playerId: player.id,
        tournamentId: tournament.id,
        method: "QR_SCAN",
      },
      update: {},
    });

    // Return a simple HTML page for the scanner
    return new Response(
      `<!DOCTYPE html><html><body style="font-family:sans-serif;text-align:center;padding:40px;">
        <h2 style="color:green;">&#10004; ${escapeHtml(tCheckIn("scanSuccessHeading"))}</h2>
        <p><strong>${escapeHtml(player.name)}</strong></p>
        <p>${escapeHtml(
          tCheckIn("scanSuccessMessage", { tournamentName: tournament.name })
        )}</p>
      </body></html>`,
      { headers: { "Content-Type": "text/html" } }
    );
  },
);
