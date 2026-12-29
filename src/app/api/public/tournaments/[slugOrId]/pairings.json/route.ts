import { NextResponse } from "next/server";
import { resolvePublicTournament } from "@/lib/public/resolve-tournament";
import { getPairingsSnapshot } from "@/lib/kiosk/snapshots";
import { wrapEnvelope, jsonFilename, jsonDownloadHeaders } from "@/lib/export/public-json";
import { route } from "@/lib/api/route";

type Params = { slugOrId: string };
const LABEL = "GET /api/public/tournaments/[slugOrId]/pairings.json";

/**
 * Public JSON download of the pairings (no auth, forced download). `?round=<n>`
 * selects a round; otherwise the active/latest paired round is used.
 */
export const GET = route<Params>(LABEL, { ns: "common" }, async (request, { slugOrId }) => {
  const tournament = await resolvePublicTournament(slugOrId);

  const url = new URL(request.url);
  const roundParam = url.searchParams.get("round");
  const round = roundParam ? Number.parseInt(roundParam, 10) : Number.NaN;
  const effectiveRound = Number.isFinite(round) && round > 0 ? round : undefined;

  const snapshot = await getPairingsSnapshot(tournament.id, effectiveRound);
  const envelope = wrapEnvelope(tournament, "pairings", snapshot);
  const filename = jsonFilename(
    tournament.publicSlug ?? tournament.id,
    "pairings",
    effectiveRound,
  );
  return new NextResponse(JSON.stringify(envelope, null, 2), {
    headers: jsonDownloadHeaders(filename),
  });
});
