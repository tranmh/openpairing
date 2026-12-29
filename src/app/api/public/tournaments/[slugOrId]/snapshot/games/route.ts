import { NextResponse } from "next/server";
import { resolvePublicTournament } from "@/lib/public/resolve-tournament";
import { getBroadcastSnapshot } from "@/lib/broadcast/snapshots";
import { route } from "@/lib/api/route";

type Params = { slugOrId: string };
const LABEL = "GET /api/public/tournaments/[slugOrId]/snapshot/games";

/** Kiosk `view=games` snapshot — same poll contract as the other kiosk views. */
export const GET = route<Params>(LABEL, { ns: "common" }, async (_request, { slugOrId }) => {
  const tournament = await resolvePublicTournament(slugOrId);
  const snapshot = await getBroadcastSnapshot(tournament.id);
  return NextResponse.json(snapshot, {
    headers: { "Cache-Control": "no-store" },
  });
});
