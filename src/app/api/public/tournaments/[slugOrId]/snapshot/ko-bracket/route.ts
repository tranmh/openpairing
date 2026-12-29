import { NextResponse } from "next/server";
import { resolvePublicTournament } from "@/lib/public/resolve-tournament";
import { getKoBracketSnapshot } from "@/lib/kiosk/snapshots";
import { route } from "@/lib/api/route";

type Params = { slugOrId: string };
const LABEL = "GET /api/public/tournaments/[slugOrId]/snapshot/ko-bracket";

export const GET = route<Params>(LABEL, { ns: "common" }, async (_request, { slugOrId }) => {
  const tournament = await resolvePublicTournament(slugOrId);
  const snapshot = await getKoBracketSnapshot(tournament.id);
  return NextResponse.json(snapshot, {
    headers: { "Cache-Control": "no-store" },
  });
});
