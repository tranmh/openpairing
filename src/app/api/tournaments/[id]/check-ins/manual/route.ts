import { NextResponse } from "next/server";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { getTranslations } from "next-intl/server";
import { logAudit, userActor } from "@/lib/audit";
import { manualCheckInSchema } from "@/lib/validations/check-in";
import { authed, parseBody, route } from "@/lib/api/route";

type Params = { id: string };

export const POST = route<Params>(
  "POST /api/tournaments/[id]/check-ins/manual",
  { ns: "common", validation: { ns: "apiError", key: "invalidData", details: false } },
  async (request, { id }) => {
    const tApi = await getTranslations("tournamentApi");
    const { session } = authed(await requireTournamentAccess(id));

    const { playerId } = await parseBody(request, manualCheckInSchema, {
      ns: "apiError",
      key: "invalidData",
      details: false,
    });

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
        method: "MANUAL",
      },
      update: {},
    });

    await logAudit({
      tournamentId: id,
      actor: userActor(session),
      type: "CHECKIN_RECORDED",
      entity: { type: "player", id: player.id },
      meta: { method: "MANUAL", playerName: player.name },
    });

    return NextResponse.json(checkIn);
  },
);
