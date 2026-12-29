import { NextResponse } from "next/server";
import { requireAuth, canManageTournaments } from "@/lib/auth-helpers";
import { importUrlSchema } from "@/lib/validations/import-url";
import { fetchText, IngestFetchError } from "@/lib/ingest/fetch-guarded";
import { normalizeTrfText } from "@/lib/ingest/trf-normalize";
import { persistTrfImportInput } from "@/lib/ingest/persist";
import { errorResponse } from "@/lib/api-error";
import { getTranslations } from "next-intl/server";
import { authed, isRouteExit, readJson, route, validate } from "@/lib/api/route";

export const runtime = "nodejs";
export const maxDuration = 60;

export const POST = route(
  "POST /api/tournaments/import-url",
  { ns: "apiError" },
  async (request) => {
    const tApi = await getTranslations("apiError");

    // Local catch: an import failure alerts as IMPORT_FAILED with its own
    // fingerprint, which the route() 500 cannot express.
    try {
      const { user } = authed(await requireAuth());
      if (!canManageTournaments(user.role)) {
        return errorResponse(403, tApi("forbidden"), {
          route: "POST /api/tournaments/import-url",
          userId: user.id,
        });
      }

      const body = await readJson(request, { ns: "apiError", key: "invalidJson" });
      const { url, ...opts } = validate(importUrlSchema, body, {
        ns: "apiError",
        key: "invalidOptions",
      });

      // Fetch the remote TRF through the guarded ingest fetch (SSRF allowlist,
      // size + timeout caps). A blocked/unfetchable URL is a 400 (caller input);
      // an upstream HTTP/network failure is a 502 (not the caller's fault).
      let fetched;
      try {
        fetched = await fetchText(url);
      } catch (err) {
        if (err instanceof IngestFetchError) {
          const status = err.code === "INVALID_URL" || err.code === "BLOCKED_URL" ? 400 : 502;
          return NextResponse.json(
            { error: tApi("importUrlFetchFailed"), code: err.code, details: err.message },
            { status },
          );
        }
        throw err;
      }

      const normalized = normalizeTrfText(fetched.text, opts);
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
      console.error("URL import error:", error);
      return errorResponse(500, tApi("internalServerError"), {
        route: "POST /api/tournaments/import-url",
        category: "IMPORT_FAILED",
        fingerprintKey: `import-url|${error instanceof Error ? error.name : typeof error}`,
        error,
        details: { source: "TRF_URL" },
      });
    }
  },
);
