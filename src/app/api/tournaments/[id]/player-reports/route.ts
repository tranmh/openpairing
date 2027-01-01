import { NextResponse } from "next/server";
import { authed, route } from "@/lib/api/route";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { listReports } from "@/lib/player-reports/store";

export const dynamic = "force-dynamic";

/** The players' reports with their reasons: for who runs the tournament. */
export const GET = route<{ id: string }>("GET /api/tournaments/[id]/player-reports", { ns: "common" }, async (_request, { id }) => {
  authed(await requireTournamentAccess(id));
  return NextResponse.json(await listReports(id), { headers: { "Cache-Control": "no-store" } });
});
