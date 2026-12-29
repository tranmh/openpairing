import { NextResponse } from "next/server";
import { requireTournamentReadAccess } from "@/lib/auth-helpers";
import { authed, route } from "@/lib/api/route";
import { loadArbiterOverview } from "@/lib/online/archive";

export const dynamic = "force-dynamic";

type Params = { id: string };

/** The arbiter's overview: every round (with the boards a start would start) and every game. */
export const GET = route<Params>("GET /api/tournaments/[id]/online", { ns: "apiError" }, async (_request, { id }) => {
  authed(await requireTournamentReadAccess(id));
  const overview = await loadArbiterOverview(id, new Date());
  return NextResponse.json(overview, { headers: { "Cache-Control": "no-store" } });
});
