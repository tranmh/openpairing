import { NextResponse } from "next/server";
import { resolvePublicTournament } from "@/lib/public/resolve-tournament";
import { buildInfoSection, wrapEnvelope, jsonFilename, jsonDownloadHeaders } from "@/lib/export/public-json";
import { route } from "@/lib/api/route";

type Params = { slugOrId: string };
const LABEL = "GET /api/public/tournaments/[slugOrId]/info.json";

/**
 * Public JSON download of the tournament metadata shown on the overview page
 * (no auth, forced download).
 */
export const GET = route<Params>(LABEL, { ns: "common" }, async (_request, { slugOrId }) => {
  const tournament = await resolvePublicTournament(slugOrId);

  const section = buildInfoSection(tournament);
  const envelope = wrapEnvelope(tournament, "info", section);
  const filename = jsonFilename(tournament.publicSlug ?? tournament.id, "info");
  return new NextResponse(JSON.stringify(envelope, null, 2), {
    headers: jsonDownloadHeaders(filename),
  });
});
