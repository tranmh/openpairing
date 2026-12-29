import { NextResponse } from "next/server";
import { parseBody, route } from "@/lib/api/route";
import { playMove } from "@/lib/online/play";
import { onlineMoveSchema } from "@/lib/validations/online";
import { onlineRefusal, requireSeat, visitorGame } from "../../../_actions/shared";

type Params = { slugOrId: string; gameId: string };

/** A move of the visitor's seat (UCI). No rate limit: seat and turn bound it. */
export const POST = route<Params>(
  "POST /api/public/tournaments/[slugOrId]/online/games/[gameId]/move",
  { ns: "apiError" },
  async (request, { slugOrId, gameId }) => {
    const { seat } = await visitorGame(slugOrId, gameId);
    const mySeat = await requireSeat(seat);
    const { uci } = await parseBody(request, onlineMoveSchema, { ns: "apiError", key: "validationFailed" });
    const result = await playMove(gameId, mySeat, uci, new Date());
    if (!result.ok) return onlineRefusal(result.code);
    return NextResponse.json({ game: result.view });
  },
);
