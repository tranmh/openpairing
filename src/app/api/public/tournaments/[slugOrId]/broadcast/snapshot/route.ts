import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { resolvePublicTournament } from "@/lib/public/resolve-tournament";
import { getBroadcastSnapshot } from "@/lib/broadcast/snapshots";
import { route } from "@/lib/api/route";

type Params = { slugOrId: string };
const LABEL = "GET /api/public/tournaments/[slugOrId]/broadcast/snapshot";

/**
 * Public broadcast snapshot with revision-based 304s: clients poll with the
 * last seen `?rev=N`; when nothing was ingested since, the response is a
 * cheap 304 (one indexed Tournament read, no game rows). Transport choice
 * (snapshot polling, not SSE) per docs/plans/live-game-broadcast.md A3.
 */
export const GET = route<Params>(LABEL, { ns: "common" }, async (request, { slugOrId }) => {
  const tournament = await resolvePublicTournament(slugOrId);

  const revParam = Number.parseInt(
    new URL(request.url).searchParams.get("rev") ?? "",
    10,
  );

  if (Number.isFinite(revParam)) {
    const current = await db.tournament.findUniqueOrThrow({
      where: { id: tournament.id },
      select: { broadcastRevision: true },
    });
    if (current.broadcastRevision === revParam) {
      return new NextResponse(null, {
        status: 304,
        headers: { "Cache-Control": "no-store" },
      });
    }
  }

  const snapshot = await getBroadcastSnapshot(tournament.id);
  return NextResponse.json(snapshot, {
    headers: { "Cache-Control": "no-store" },
  });
});
