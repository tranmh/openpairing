import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { authed, parseBody, route } from "@/lib/api/route";
import { userActor } from "@/lib/audit";
import { requireTournamentAccess, requireTournamentReadAccess } from "@/lib/auth-helpers";
import { clockActionSchema } from "@/lib/hall/clock";
import { changeClock, loadClock } from "@/lib/hall/clock-store";

export const dynamic = "force-dynamic";

/** The round clock with the server's time. */
export const GET = route<{ id: string }>("GET /api/tournaments/[id]/clock", { ns: "common" }, async (_request, { id }) => {
  authed(await requireTournamentReadAccess(id));
  return NextResponse.json(await loadClock(id), { headers: { "Cache-Control": "no-store" } });
});

/** Set, move, pause, continue or start a round. Scores no game. */
export const POST = route<{ id: string }>("POST /api/tournaments/[id]/clock", { ns: "common" }, async (request, { id }) => {
  const { session } = authed(await requireTournamentAccess(id));
  const action = await parseBody(request, clockActionSchema, { ns: "apiError", key: "invalidData" });
  if (!(await changeClock(id, action, userActor(session)))) return NextResponse.json({ error: (await getTranslations("apiError"))("clockNoStart") }, { status: 409 });
  return NextResponse.json(await loadClock(id));
});
