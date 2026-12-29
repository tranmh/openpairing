import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { checkArchiveRateLimit } from "@/lib/legacy-archive/rate-limit";
import { getArchivePlayer } from "@/lib/legacy-archive/queries";
import { route } from "@/lib/api/route";

/**
 * Public DWZ archive — one historical person: `LegacyPerson` master data, the
 * full per-tournament DWZ evaluation career, club-membership periods (resolved
 * against today's club directory where the VKZ still matches) and the number of
 * archived games. No query params; the payload is bounded by one career.
 */
type Params = { pkz: string };

export const GET = route<Params>(
  "GET /api/public/dwz-archive/players/[pkz]",
  { ns: "apiError" },
  async (request, { pkz }) => {
    const t = await getTranslations("apiError");
    const rl = await checkArchiveRateLimit(request, "player");
    if (!rl.allowed) {
      return NextResponse.json(
        { error: t("tooManyRequests") },
        {
          status: 429,
          headers: { "Retry-After": String(rl.retryAfterSeconds) },
        },
      );
    }

    const profile = await getArchivePlayer(decodeURIComponent(pkz).trim());
    if (!profile) {
      return NextResponse.json({ error: t("playerNotFound") }, { status: 404 });
    }

    return NextResponse.json(profile);
  },
);
