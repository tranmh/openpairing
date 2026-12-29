import { NextResponse } from "next/server";
import { loadPlayerDwzHistory } from "@/lib/dwz/loader";
import { getTranslations } from "next-intl/server";
import { requireTournamentReadAccess } from "@/lib/auth-helpers";
import { authed, route } from "@/lib/api/route";

// Read-tier dashboard endpoint (owners, collaborators, admins, and foreign
// arbiters read-only). The public and dashboard player-detail pages call
// loadPlayerDwzHistory() server-side and never fetch this route, so it does
// not need to be anonymous — it previously had no guard at all, which leaked
// any tournament's per-player games (including drafts) to anyone.

type Params = { id: string; playerId: string };

export const GET = route<Params>(
  "GET /api/tournaments/[id]/players/[playerId]/dwz-history",
  { ns: "common" },
  async (_req, { id: tournamentId, playerId }) => {
    const tApi = await getTranslations("tournamentApi");
    authed(await requireTournamentReadAccess(tournamentId));
    // A dashboard read: every entered captain result (team leagues, Phase 6 item 7).
    const payload = await loadPlayerDwzHistory(tournamentId, playerId, { publicView: false });
    if (!payload) {
      return NextResponse.json({ error: tApi("playerNotFound") }, { status: 404 });
    }
    return NextResponse.json(payload);
  },
);
