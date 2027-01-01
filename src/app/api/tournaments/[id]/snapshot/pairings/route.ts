import { NextResponse } from "next/server";
import { requireTournamentReadAccess } from "@/lib/auth-helpers";
import { authed, route } from "@/lib/api/route";
import { getPairingsSnapshot } from "@/lib/kiosk/snapshots";

type Params = { id: string };

/**
 * The current round's pairings for the projector view of a tournament that is
 * not published (docs/plans/hall-print-and-projector.md): the public kiosk's
 * snapshot behind the dashboard's read access.
 */
export const GET = route<Params>("GET /api/tournaments/[id]/snapshot/pairings", { ns: "common" }, async (_request, { id }) => {
  authed(await requireTournamentReadAccess(id));
  return NextResponse.json(await getPairingsSnapshot(id), { headers: { "Cache-Control": "no-store" } });
});
