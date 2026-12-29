import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { checkArchiveRateLimit } from "@/lib/legacy-archive/rate-limit";
import { getArchiveTournament } from "@/lib/legacy-archive/queries";
import { archiveTournamentDetailQuerySchema } from "@/lib/legacy-archive/query-params";
import { route, validate } from "@/lib/api/route";

/**
 * Public DWZ archive — one historical tournament with its DWZ evaluations.
 *
 * `id` is either the legacy numeric id (portal64's own key, what archive links
 * use) or our cuid. Query: `games=1` additionally returns the flat game list
 * (round/board/colours/result) — off by default because a large open carries
 * ~1000 rows; the count is always reported as `gameCount`.
 */
type Params = { id: string };

export const GET = route<Params>(
  "GET /api/public/dwz-archive/tournaments/[id]",
  { ns: "apiError" },
  async (request, { id }) => {
    const t = await getTranslations("apiError");
    const rl = await checkArchiveRateLimit(request, "tournament");
    if (!rl.allowed) {
      return NextResponse.json(
        { error: t("tooManyRequests") },
        {
          status: 429,
          headers: { "Retry-After": String(rl.retryAfterSeconds) },
        },
      );
    }

    const { searchParams } = new URL(request.url);
    const query = validate(
      archiveTournamentDetailQuerySchema,
      { games: searchParams.get("games") ?? undefined },
      { ns: "apiError", key: "validationFailed" },
    );

    const detail = await getArchiveTournament(id, {
      includeGames: query.games,
    });
    if (!detail) {
      return NextResponse.json({ error: t("tournamentNotFound") }, { status: 404 });
    }

    return NextResponse.json(detail);
  },
);
