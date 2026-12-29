import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { checkArchiveRateLimit } from "@/lib/legacy-archive/rate-limit";
import { listArchiveTournaments } from "@/lib/legacy-archive/queries";
import {
  archiveListInput,
  archiveTournamentListQuerySchema,
} from "@/lib/legacy-archive/query-params";
import { route, validate } from "@/lib/api/route";

/**
 * Public DWZ archive — paginated tournament index over the retired portal64
 * data (`LegacyDwzTournament`). Anonymous, read-only, rate-limited per IP.
 *
 * Query: `q` (name / tournament code, ≥2 chars), `vkz` (DSB organisation code
 * prefix), `year` (calendar year of `finishedOn`), `page`, `pageSize`
 * (≤100). The dump is an external/large pool, so paging is mandatory — the
 * response carries `total`/`totalPages`/`hasMore` instead of truncating.
 */
export const GET = route(
  "GET /api/public/dwz-archive/tournaments",
  { ns: "apiError" },
  async (request) => {
    const t = await getTranslations("apiError");
    const rl = await checkArchiveRateLimit(request, "tournaments");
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
    const query = validate(archiveTournamentListQuerySchema, archiveListInput(searchParams), {
      ns: "apiError",
      key: "validationFailed",
    });

    return NextResponse.json(await listArchiveTournaments(query));
  },
);
