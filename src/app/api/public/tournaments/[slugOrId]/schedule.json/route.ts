import { NextResponse } from "next/server";
import { resolvePublicTournament } from "@/lib/public/resolve-tournament";
import { buildScheduleSection, wrapEnvelope, jsonFilename, jsonDownloadHeaders } from "@/lib/export/public-json";
import { route } from "@/lib/api/route";

type Params = { slugOrId: string };
const LABEL = "GET /api/public/tournaments/[slugOrId]/schedule.json";

/**
 * Public JSON download of the per-round schedule (no auth, forced download):
 * round status merged with scheduled date/times.
 */
export const GET = route<Params>(LABEL, { ns: "common" }, async (_request, { slugOrId }) => {
  const tournament = await resolvePublicTournament(slugOrId);

  const section = await buildScheduleSection(
    tournament.id,
    tournament.rounds,
    tournament.name,
  );
  const envelope = wrapEnvelope(tournament, "schedule", section);
  const filename = jsonFilename(tournament.publicSlug ?? tournament.id, "schedule");
  return new NextResponse(JSON.stringify(envelope, null, 2), {
    headers: jsonDownloadHeaders(filename),
  });
});
