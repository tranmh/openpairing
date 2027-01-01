import { NextResponse } from "next/server";
import { authed, route } from "@/lib/api/route";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { loadArbiterSheets } from "@/lib/score-sheets/store";

/** Every score sheet of the tournament with its photos, for the arbiter. */
export const GET = route<{ id: string }>("GET /api/tournaments/[id]/score-sheets", { ns: "common" }, async (_request, { id }) => {
  authed(await requireTournamentAccess(id));
  return NextResponse.json({ sheets: await loadArbiterSheets(id) });
});
