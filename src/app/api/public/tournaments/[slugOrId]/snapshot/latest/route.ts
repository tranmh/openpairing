import { NextResponse } from "next/server";
import { resolvePublicTournament } from "@/lib/public/resolve-tournament";
import { getLatestResultsSnapshot } from "@/lib/kiosk/snapshots";
import { route } from "@/lib/api/route";

type Params = { slugOrId: string };
const LABEL = "GET /api/public/tournaments/[slugOrId]/snapshot/latest";

export const GET = route<Params>(LABEL, { ns: "common" }, async (request, { slugOrId }) => {
  const tournament = await resolvePublicTournament(slugOrId);
  const url = new URL(request.url);
  const limitParam = url.searchParams.get("limit");
  const parsed = limitParam ? Number.parseInt(limitParam, 10) : Number.NaN;
  const limit = Number.isFinite(parsed) && parsed > 0 ? parsed : 20;
  const snapshot = await getLatestResultsSnapshot(tournament.id, limit);
  return NextResponse.json(snapshot, {
    headers: { "Cache-Control": "no-store" },
  });
});
