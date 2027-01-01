import { NextResponse } from "next/server";
import { requireAuth, canManageTournaments } from "@/lib/auth-helpers";
import { trfImportSchema, TRF_MAX_FILE_BYTES } from "@/lib/validations/trf-import";
import { normalizeTrfText } from "@/lib/ingest/trf-normalize";
import { decodeTrfBytes } from "@/lib/trf/decode-text";
import { persistTrfImportInput } from "@/lib/ingest/persist";
import { errorResponse } from "@/lib/api-error";
import { getTranslations } from "next-intl/server";
import { authed, isRouteExit, route, validate, readForm } from "@/lib/api/route";

export const runtime = "nodejs";
export const maxDuration = 60;

export const POST = route(
  "POST /api/tournaments/trf-import",
  { ns: "apiError" },
  async (request) => {
    const tApi = await getTranslations("apiError");

    // Local catch: an import failure alerts as IMPORT_FAILED with its own
    // fingerprint, which the route() 500 cannot express.
    try {
      const { user } = authed(await requireAuth());
      if (!canManageTournaments(user.role)) {
        return errorResponse(403, tApi("forbidden"), {
          route: "POST /api/tournaments/trf-import",
          userId: user.id,
        });
      }

      const formData = await readForm(request);
      const file = formData.get("file");
      if (!(file instanceof File)) {
        return NextResponse.json({ error: tApi("missingFile") }, { status: 400 });
      }
      if (file.size > TRF_MAX_FILE_BYTES) {
        return errorResponse(413, tApi("fileTooLarge"), {
          route: "POST /api/tournaments/trf-import",
          details: { size: file.size, max: TRF_MAX_FILE_BYTES, filename: file.name },
        });
      }

      const opts = validate(
        trfImportSchema,
        {
          ratedFide: formData.get("ratedFide") === "true",
          ratedNational: formData.get("ratedNational") === "true",
          fallbackName: formData.get("fallbackName") ?? undefined,
          typeOverride: formData.get("typeOverride") ?? undefined,
        },
        { ns: "apiError", key: "invalidOptions" },
      );

      const text = decodeTrfBytes(new Uint8Array(await file.arrayBuffer()));
      const normalized = normalizeTrfText(text, opts);
      if (!normalized.ok) {
        if (normalized.stage === "parse") {
          return NextResponse.json(
            { error: tApi("invalidTrfFile"), details: normalized.messages },
            { status: 400 },
          );
        }
        const tTrf = await getTranslations("tournament.trfImport");
        const code = normalized.code;
        let message: string;
        if (code === "TEAM_TOURNAMENT") {
          message = tTrf("teamRejected");
        } else if (code === "KNOCKOUT_TOURNAMENT") {
          message = tTrf("knockoutRejected");
        } else {
          message = normalized.message ?? tApi("validationFailed");
        }
        return NextResponse.json({ error: message, code }, { status: 400 });
      }

      const result = await persistTrfImportInput(normalized.input, { createdById: user.id });

      return NextResponse.json(
        { id: result.id, publicSlug: result.publicSlug, warnings: result.warnings },
        { status: 201 },
      );
    } catch (error) {
      if (isRouteExit(error)) throw error;
      // route() answers a ZodError with 400 apiError.validationFailed + issues.
      if (error instanceof Error && error.name === "ZodError") throw error;
      console.error("TRF import error:", error);
      return errorResponse(500, tApi("internalServerError"), {
        route: "POST /api/tournaments/trf-import",
        category: "IMPORT_FAILED",
        fingerprintKey: `trf-import|${error instanceof Error ? error.name : typeof error}`,
        error,
        details: { source: "TRF" },
      });
    }
  },
);
