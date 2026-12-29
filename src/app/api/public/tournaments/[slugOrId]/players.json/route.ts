import { NextResponse } from "next/server";
import { resolvePublicTournament } from "@/lib/public/resolve-tournament";
import { buildPlayersSection, wrapEnvelope, jsonFilename, jsonDownloadHeaders } from "@/lib/export/public-json";
import { route } from "@/lib/api/route";

type Params = { slugOrId: string };
const LABEL = "GET /api/public/tournaments/[slugOrId]/players.json";

/**
 * Public JSON download of the active player registry (no auth, forced
 * download).
 */
export const GET = route<Params>(LABEL, { ns: "common" }, async (_request, { slugOrId }) => {
  const tournament = await resolvePublicTournament(slugOrId);

  const section = await buildPlayersSection(tournament.id, tournament.name, tournament);
  const envelope = wrapEnvelope(tournament, "players", section);
  const filename = jsonFilename(tournament.publicSlug ?? tournament.id, "players");
  return new NextResponse(JSON.stringify(envelope, null, 2), {
    headers: jsonDownloadHeaders(filename),
  });
});
