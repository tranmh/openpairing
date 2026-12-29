import { NextResponse } from "next/server";
import { resolvePublicTournament } from "@/lib/public/resolve-tournament";
import { getStandingsSnapshot } from "@/lib/kiosk/snapshots";
import { wrapEnvelope, jsonFilename, jsonDownloadHeaders } from "@/lib/export/public-json";
import { route } from "@/lib/api/route";

type Params = { slugOrId: string };
const LABEL = "GET /api/public/tournaments/[slugOrId]/standings.json";

/**
 * Public JSON download of the standings (no auth, forced download). Reuses the
 * kiosk standings builder. `?round=<n>` and `?category=<id>` mirror the
 * snapshot route's filters.
 */
export const GET = route<Params>(LABEL, { ns: "common" }, async (request, { slugOrId }) => {
  const tournament = await resolvePublicTournament(slugOrId);

  const url = new URL(request.url);
  const roundParam = url.searchParams.get("round");
  const round = roundParam ? Number.parseInt(roundParam, 10) : Number.NaN;
  const effectiveRound = Number.isFinite(round) && round > 0 ? round : undefined;
  const category = url.searchParams.get("category") || undefined;

  const snapshot = await getStandingsSnapshot(tournament.id, effectiveRound, category);
  const envelope = wrapEnvelope(tournament, "standings", snapshot);
  const filename = jsonFilename(
    tournament.publicSlug ?? tournament.id,
    "standings",
    effectiveRound,
  );
  return new NextResponse(JSON.stringify(envelope, null, 2), {
    headers: jsonDownloadHeaders(filename),
  });
});
