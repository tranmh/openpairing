import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { parseBody, route } from "@/lib/api/route";
import { listChat, postChat } from "@/lib/online/chat";
import { consumeRateLimit } from "@/lib/rate-limit";
import { onlineChatSchema } from "@/lib/validations/online";
import { onlineRefusal, requireSeat, visitorGame } from "../../../_actions/shared";

export const dynamic = "force-dynamic";

type Params = { slugOrId: string; gameId: string };

/** Per game and seat. */
const CHAT_LIMIT = 20;
const CHAT_WINDOW_MS = 60_000;

/** The game's chat: its two players (and the arbiters, on their own route). */
export const GET = route<Params>(
  "GET /api/public/tournaments/[slugOrId]/online/games/[gameId]/chat",
  { ns: "apiError" },
  async (_request, { slugOrId, gameId }) => {
    const { row, seat } = await visitorGame(slugOrId, gameId);
    await requireSeat(seat);
    if (!row.tournament.onlineChatEnabled) return onlineRefusal("CHAT_OFF");
    return NextResponse.json({ messages: await listChat(gameId) }, { headers: { "Cache-Control": "no-store" } });
  },
);

export const POST = route<Params>(
  "POST /api/public/tournaments/[slugOrId]/online/games/[gameId]/chat",
  { ns: "apiError" },
  async (request, { slugOrId, gameId }) => {
    const { row, seat } = await visitorGame(slugOrId, gameId);
    const mySeat = await requireSeat(seat);
    if (!row.tournament.onlineChatEnabled) return onlineRefusal("CHAT_OFF");
    const limit = await consumeRateLimit(`online-chat:${gameId}:${mySeat}`, CHAT_LIMIT, CHAT_WINDOW_MS);
    if (!limit.allowed) {
      const t = await getTranslations("apiError");
      return NextResponse.json(
        { error: t("tooManyRequests") },
        { status: 429, headers: { "Retry-After": String(Math.ceil(limit.retryAfterMs / 1000)) } },
      );
    }
    const { text } = await parseBody(request, onlineChatSchema, { ns: "apiError", key: "validationFailed" });
    const result = await postChat({ gameId, sender: mySeat, text });
    if (!result.ok) return onlineRefusal(result.code);
    return NextResponse.json({ message: result.message }, { status: 201 });
  },
);
