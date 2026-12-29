import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { resolvePublicTournament } from "@/lib/public/resolve-tournament";
import { getCrosstableSnapshot } from "@/lib/kiosk/snapshots";
import { isKnockoutTournament } from "@/lib/tournament-types";
import { wrapEnvelope, jsonFilename, jsonDownloadHeaders } from "@/lib/export/public-json";
import { route } from "@/lib/api/route";

type Params = { slugOrId: string };
const LABEL = "GET /api/public/tournaments/[slugOrId]/crosstable.json";

/**
 * Public JSON download of the crosstable (no auth, forced download). Knockout
 * tournaments have a bracket instead of a crosstable, so they 404 here.
 */
export const GET = route<Params>(LABEL, { ns: "common" }, async (_request, { slugOrId }) => {
  const tournament = await resolvePublicTournament(slugOrId);

  if (isKnockoutTournament(tournament.type)) {
    const tc = await getTranslations("common");
    return NextResponse.json({ error: tc("notFound") }, { status: 404 });
  }

  const snapshot = await getCrosstableSnapshot(tournament.id);
  const envelope = wrapEnvelope(tournament, "crosstable", snapshot);
  const filename = jsonFilename(tournament.publicSlug ?? tournament.id, "crosstable");
  return new NextResponse(JSON.stringify(envelope, null, 2), {
    headers: jsonDownloadHeaders(filename),
  });
});
