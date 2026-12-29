import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { resolvePublicTournament } from "@/lib/public/resolve-tournament";
import { buildPlayerSection, wrapEnvelope, jsonFilename, jsonDownloadHeaders } from "@/lib/export/public-json";
import { route } from "@/lib/api/route";

type Params = { slugOrId: string; playerId: string };
const LABEL = "GET /api/public/tournaments/[slugOrId]/players/[playerId]/player.json";

/**
 * Public JSON download of a single player's detail + DWZ/Elo history (no auth,
 * forced download). 404 when the player doesn't belong to this tournament.
 *
 * Nested under `[playerId]/` (sibling to `report.pdf`) rather than a combined
 * `[playerId].json` segment, matching the repo's existing player-download
 * routing convention.
 */
export const GET = route<Params>(LABEL, { ns: "common" }, async (_request, { slugOrId, playerId }) => {
  const tournament = await resolvePublicTournament(slugOrId);

  const section = await buildPlayerSection(tournament.id, playerId, tournament);
  if (!section) {
    const tc = await getTranslations("common");
    return NextResponse.json({ error: tc("notFound") }, { status: 404 });
  }

  const envelope = wrapEnvelope(tournament, "player", section);
  const filename = jsonFilename(
    tournament.publicSlug ?? tournament.id,
    `player-${playerId}`,
  );
  return new NextResponse(JSON.stringify(envelope, null, 2), {
    headers: jsonDownloadHeaders(filename),
  });
});
