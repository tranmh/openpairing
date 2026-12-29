import { NextResponse } from "next/server";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { verifyCheckInSignature } from "@/lib/qr";
import { db } from "@/lib/db";
import { getTranslations } from "next-intl/server";
import { checkInScanSchema as scanSchema } from "@/lib/validations/check-in";
import { authed, parseBody, route } from "@/lib/api/route";

type Params = { id: string };

export const POST = route<Params>(
  "POST /api/tournaments/[id]/check-ins/scan",
  { ns: "common", validation: { ns: "apiError", key: "invalidData", details: false } },
  async (request, { id }) => {
    const tApi = await getTranslations("tournamentApi");
    authed(await requireTournamentAccess(id));

    const { playerId, signature } = await parseBody(request, scanSchema, {
      ns: "apiError",
      key: "invalidData",
      details: false,
    });

    // If signature provided, verify it
    if (signature && !verifyCheckInSignature(playerId, id, signature)) {
      return NextResponse.json(
        { error: tApi("invalidQrSignature") },
        { status: 403 }
      );
    }

    const player = await db.player.findUnique({ where: { id: playerId } });
    if (!player || player.tournamentId !== id) {
      return NextResponse.json(
        { error: tApi("playerNotFound") },
        { status: 404 }
      );
    }

    const checkIn = await db.checkIn.upsert({
      where: { playerId: player.id },
      create: {
        playerId: player.id,
        tournamentId: id,
        method: "QR_SCAN",
      },
      update: {},
    });

    return NextResponse.json({
      ...checkIn,
      playerName: player.name,
    });
  },
);
