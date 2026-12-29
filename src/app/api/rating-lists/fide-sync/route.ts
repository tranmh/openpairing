import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth-helpers";
import { syncFideRatingList } from "@/lib/rating-lists/fide-sync";
import { FIDE_LIST_TYPES } from "@/lib/rating-lists/constants";
import { getTranslations } from "next-intl/server";
import { errorResponse } from "@/lib/api-error";
import { authed, isRouteExit, route, validate } from "@/lib/api/route";

const bodySchema = z.object({
  type: z.enum(FIDE_LIST_TYPES),
  force: z.boolean().optional(),
});

export const POST = route(
  "POST /api/rating-lists/fide-sync",
  { ns: "apiError" },
  async (request) => {
    const tApi = await getTranslations("apiError");

    // Local catch: the failure alert is categorised IMPORT_FAILED with its own
    // fingerprint, which the route() 500 cannot express.
    try {
      authed(await requireAdmin());

      const json = await request.json().catch(() => ({}));
      const { type, force } = validate(bodySchema, json, { ns: "apiError", key: "invalidInput" });

      const result = await syncFideRatingList(type, undefined, force ?? false);
      return NextResponse.json(result);
    } catch (error) {
      if (isRouteExit(error)) throw error;
      console.error("[FIDE Sync] Manual trigger failed:", error);
      return errorResponse(500, tApi("internalServerError"), {
        route: "POST /api/rating-lists/fide-sync",
        category: "IMPORT_FAILED",
        fingerprintKey: `fide-sync-manual|${error instanceof Error ? error.name : typeof error}`,
        error,
        details: { source: "FIDE" },
      });
    }
  },
);
