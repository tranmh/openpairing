import { NextResponse } from "next/server";
import { requireTournamentAccess, requireTournamentReadAccess } from "@/lib/auth-helpers";
import { authed, parseBody, route } from "@/lib/api/route";
import { listChat, postChat } from "@/lib/online/chat";
import { onlineChatSchema } from "@/lib/validations/online";
import { onlineRefusal, tournamentGame } from "../../../_actions/shared";

export const dynamic = "force-dynamic";

type Params = { id: string; gameId: string };

/** The game's chat, as its players see it (kept when the chat was turned off since). */
export const GET = route<Params>(
  "GET /api/tournaments/[id]/online/games/[gameId]/chat",
  { ns: "apiError" },
  async (_request, { id, gameId }) => {
    authed(await requireTournamentReadAccess(id));
    await tournamentGame(id, gameId);
    return NextResponse.json({ messages: await listChat(gameId) }, { headers: { "Cache-Control": "no-store" } });
  },
);

/** An arbiter's message to the two players. */
export const POST = route<Params>(
  "POST /api/tournaments/[id]/online/games/[gameId]/chat",
  { ns: "apiError" },
  async (request, { id, gameId }) => {
    const { session } = authed(await requireTournamentAccess(id));
    const row = await tournamentGame(id, gameId);
    if (!row.tournament.onlineChatEnabled) return onlineRefusal("CHAT_OFF");
    const { text } = await parseBody(request, onlineChatSchema, { ns: "apiError", key: "validationFailed" });
    const result = await postChat({ gameId, sender: "ARBITER", text, userId: session.user?.id ?? null });
    if (!result.ok) return onlineRefusal(result.code);
    return NextResponse.json({ message: result.message }, { status: 201 });
  },
);
