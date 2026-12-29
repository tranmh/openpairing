import { NextResponse } from "next/server";
import { resolvePublicTournament } from "@/lib/public/resolve-tournament";
import { getStandingsSnapshot } from "@/lib/kiosk/snapshots";
import { route } from "@/lib/api/route";

type Params = { slugOrId: string };
const LABEL = "GET /api/public/tournaments/[slugOrId]/snapshot/standings";

export const GET = route<Params>(LABEL, { ns: "common" }, async (request, { slugOrId }) => {
  const tournament = await resolvePublicTournament(slugOrId);
  const url = new URL(request.url);
  const roundParam = url.searchParams.get("round");
  const round = roundParam ? Number.parseInt(roundParam, 10) : Number.NaN;
  const categoryParam = url.searchParams.get("category") || undefined;
  const snapshot = await getStandingsSnapshot(
    tournament.id,
    Number.isFinite(round) && round > 0 ? round : undefined,
    categoryParam,
  );
  return NextResponse.json(snapshot, {
    headers: { "Cache-Control": "no-store" },
  });
});
