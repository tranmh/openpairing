import { NextResponse } from "next/server";
import { resolvePublicTournament } from "@/lib/public/resolve-tournament";
import { getMatchDaySnapshot } from "@/lib/kiosk/snapshots";
import { route } from "@/lib/api/route";

type Params = { slugOrId: string };
const LABEL = "GET /api/public/tournaments/[slugOrId]/snapshot/matchday";

// The match day of a league division (team leagues, Phase 6 item 8): the
// round on show as match cards. Any other tournament answers
// `variant: "unsupported"` (src/lib/kiosk/matchday-snapshot.ts).
export const GET = route<Params>(LABEL, { ns: "common" }, async (request, { slugOrId }) => {
  const tournament = await resolvePublicTournament(slugOrId);
  const url = new URL(request.url);
  const roundParam = url.searchParams.get("round");
  const round = roundParam ? Number.parseInt(roundParam, 10) : Number.NaN;
  const snapshot = await getMatchDaySnapshot(
    tournament.id,
    Number.isFinite(round) && round > 0 ? round : undefined,
  );
  return NextResponse.json(snapshot, {
    headers: { "Cache-Control": "no-store" },
  });
});
