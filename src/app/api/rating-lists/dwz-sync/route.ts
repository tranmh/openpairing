import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth-helpers";
import { syncDwzRatingList } from "@/lib/rating-lists/dwz-sync";
import { getTranslations } from "next-intl/server";
import { errorResponse } from "@/lib/api-error";
import { authed, isRouteExit, route } from "@/lib/api/route";

export const POST = route(
  "POST /api/rating-lists/dwz-sync",
  { ns: "apiError" },
  async () => {
    const tApi = await getTranslations("apiError");

    // Local catch: the failure alert is categorised IMPORT_FAILED with its own
    // fingerprint, which the route() 500 cannot express.
    try {
      authed(await requireAdmin());

      const result = await syncDwzRatingList();
      return NextResponse.json(result);
    } catch (error) {
      if (isRouteExit(error)) throw error;
      console.error("[DWZ Sync] Manual trigger failed:", error);
      return errorResponse(500, tApi("internalServerError"), {
        route: "POST /api/rating-lists/dwz-sync",
        category: "IMPORT_FAILED",
        fingerprintKey: `dwz-sync-manual|${error instanceof Error ? error.name : typeof error}`,
        error,
        details: { source: "DWZ" },
      });
    }
  },
);
