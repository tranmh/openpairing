import { NextResponse } from "next/server";
import { parseBody, route } from "@/lib/api/route";
import { playAction } from "@/lib/online/play";
import { onlineActionSchema } from "@/lib/validations/online";
import { onlineRefusal, requireSeat, visitorGame } from "../../../_actions/shared";

type Params = { slugOrId: string; gameId: string };

/** Resign, offer / accept / decline a draw. */
export const POST = route<Params>(
  "POST /api/public/tournaments/[slugOrId]/online/games/[gameId]/action",
  { ns: "apiError" },
  async (request, { slugOrId, gameId }) => {
    const { seat } = await visitorGame(slugOrId, gameId);
    const mySeat = await requireSeat(seat);
    const { action } = await parseBody(request, onlineActionSchema, { ns: "apiError", key: "validationFailed" });
    const result = await playAction(gameId, mySeat, action, new Date());
    if (!result.ok) return onlineRefusal(result.code);
    return NextResponse.json({ game: result.view });
  },
);
