import { NextResponse } from "next/server";
import { resolvePublicTournament } from "@/lib/public/resolve-tournament";
import { buildTournamentBundle, wrapEnvelope, jsonFilename, jsonDownloadHeaders } from "@/lib/export/public-json";
import { route } from "@/lib/api/route";

type Params = { slugOrId: string };
const LABEL = "GET /api/public/tournaments/[slugOrId]/tournament.json";

/**
 * Public JSON download of the full tournament bundle (no auth, forced
 * download): info, players, schedule, standings, pairings, and — by type —
 * a bracket (knockout) or crosstable (everyone else).
 */
export const GET = route<Params>(LABEL, { ns: "common" }, async (_request, { slugOrId }) => {
  const tournament = await resolvePublicTournament(slugOrId);

  const bundle = await buildTournamentBundle(tournament);
  const envelope = wrapEnvelope(tournament, "bundle", bundle);
  const filename = jsonFilename(tournament.publicSlug ?? tournament.id, "tournament");
  return new NextResponse(JSON.stringify(envelope, null, 2), {
    headers: jsonDownloadHeaders(filename),
  });
});
