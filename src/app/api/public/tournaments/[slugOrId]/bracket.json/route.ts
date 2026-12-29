import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { resolvePublicTournament } from "@/lib/public/resolve-tournament";
import { getKoBracketSnapshot } from "@/lib/kiosk/snapshots";
import { hasKnockoutBracket } from "@/lib/stages/public-surface";
import { wrapEnvelope, jsonFilename, jsonDownloadHeaders } from "@/lib/export/public-json";
import { route } from "@/lib/api/route";

type Params = { slugOrId: string };
const LABEL = "GET /api/public/tournaments/[slugOrId]/bracket.json";

/**
 * Public JSON download of the knockout bracket (no auth, forced download).
 * KNOCKOUT / KNOCKOUT_TEAM and a pipeline with a knockout stage (a Swiss → KO
 * pipeline, or a conversion to knockout mid-event — `type` stays stage 0's
 * system) have a bracket; any other tournament 404s here. The snapshot draws
 * the bracket stage's rounds only.
 */
export const GET = route<Params>(LABEL, { ns: "common" }, async (_request, { slugOrId }) => {
  const tournament = await resolvePublicTournament(slugOrId);

  if (!(await hasKnockoutBracket(tournament))) {
    const tc = await getTranslations("common");
    return NextResponse.json({ error: tc("notFound") }, { status: 404 });
  }

  const snapshot = await getKoBracketSnapshot(tournament.id);
  const envelope = wrapEnvelope(tournament, "bracket", snapshot);
  const filename = jsonFilename(tournament.publicSlug ?? tournament.id, "bracket");
  return new NextResponse(JSON.stringify(envelope, null, 2), {
    headers: jsonDownloadHeaders(filename),
  });
});
