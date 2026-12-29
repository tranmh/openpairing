import { NextResponse } from "next/server";
import { resolvePublicTournament } from "@/lib/public/resolve-tournament";
import { getCrosstableSnapshot } from "@/lib/kiosk/snapshots";
import { route } from "@/lib/api/route";

type Params = { slugOrId: string };
const LABEL = "GET /api/public/tournaments/[slugOrId]/snapshot/crosstable";

export const GET = route<Params>(LABEL, { ns: "common" }, async (_request, { slugOrId }) => {
  const tournament = await resolvePublicTournament(slugOrId);
  const snapshot = await getCrosstableSnapshot(tournament.id);
  return NextResponse.json(snapshot, {
    headers: { "Cache-Control": "no-store" },
  });
});
