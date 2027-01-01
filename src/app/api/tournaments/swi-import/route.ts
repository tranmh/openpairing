import { NextResponse } from "next/server";
import { requireAuth, canManageTournaments } from "@/lib/auth-helpers";
import { swiImportSchema, SWI_MAX_FILE_BYTES } from "@/lib/validations/swi-import";
import { parseSwiXml } from "@/lib/parsers/swi";
import { inferTournamentStatus, type TrfImportInput } from "@/lib/trf/transform";
import { persistTrfImportInput } from "@/lib/ingest/persist";
import { errorResponse } from "@/lib/api-error";
import { getTranslations } from "next-intl/server";
import { authed, isRouteExit, route, validate, readForm } from "@/lib/api/route";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * Import a tournament from a portal64godwz SWI-XML file (see
 * `src/lib/parsers/swi/` for the format caveat — this is NOT Swiss-Manager's
 * binary `.SWI` format). Closely mirrors
 * `src/app/api/tournaments/trf-import/route.ts`: same auth guard, size cap,
 * options gate, and response shape. `parseSwiXml` already emits the same
 * target shape the TRF transform produces (tournament/players/rounds), so
 * this route only has to fill in `inferredStatus` (SWI has no declared-round
 * header to piggyback on, so it's derived the same way TRF derives it) before
 * handing off to the shared `persistTrfImportInput` sink.
 */
export const POST = route(
  "POST /api/tournaments/swi-import",
  { ns: "apiError" },
  async (request) => {
    const tApi = await getTranslations("apiError");

    // Local catch: an import failure alerts as IMPORT_FAILED with its own
    // fingerprint, which the route() 500 cannot express.
    try {
      const { user } = authed(await requireAuth());
      if (!canManageTournaments(user.role)) {
        return errorResponse(403, tApi("forbidden"), {
          route: "POST /api/tournaments/swi-import",
          userId: user.id,
        });
      }

      const formData = await readForm(request);
      const file = formData.get("file");
      if (!(file instanceof File)) {
        return NextResponse.json({ error: tApi("missingFile") }, { status: 400 });
      }
      if (file.size > SWI_MAX_FILE_BYTES) {
        return errorResponse(413, tApi("fileTooLarge"), {
          route: "POST /api/tournaments/swi-import",
          details: { size: file.size, max: SWI_MAX_FILE_BYTES, filename: file.name },
        });
      }

      const opts = validate(
        swiImportSchema,
        {
          ratedFide: formData.get("ratedFide") === "true",
          ratedNational: formData.get("ratedNational") === "true",
          fallbackName: formData.get("fallbackName") ?? undefined,
          typeOverride: formData.get("typeOverride") ?? undefined,
        },
        { ns: "apiError", key: "invalidOptions" },
      );

      const text = await file.text();

      // parseSwiXml only throws on malformed XML / a missing <tournament> root
      // (the one truly fatal condition, mirroring the Go decoder's Decode
      // error path) — individual bad <player>/<pairing> records are collected
      // as errors/warnings and skipped, never abort the file.
      let parsed: ReturnType<typeof parseSwiXml>;
      try {
        parsed = parseSwiXml(text, opts);
      } catch {
        return NextResponse.json({ error: tApi("invalidSwiFile") }, { status: 400 });
      }

      const input: TrfImportInput = {
        tournament: parsed.tournament,
        players: parsed.players,
        rounds: parsed.rounds,
        // SwiWarning and TrfWarning share the exact same {code,message,context}
        // shape; only the code union differs (SWI has no TRF-specific codes
        // like ASYMMETRIC_RESULT). Safe structurally, just not nominally.
        warnings: parsed.warnings as TrfImportInput["warnings"],
        inferredStatus: inferTournamentStatus(parsed.rounds, parsed.tournament.rounds),
      };

      const result = await persistTrfImportInput(input, { createdById: user.id });

      return NextResponse.json(
        { id: result.id, publicSlug: result.publicSlug, warnings: result.warnings },
        { status: 201 },
      );
    } catch (error) {
      if (isRouteExit(error)) throw error;
      console.error("SWI import error:", error);
      return errorResponse(500, tApi("internalServerError"), {
        route: "POST /api/tournaments/swi-import",
        category: "IMPORT_FAILED",
        fingerprintKey: `swi-import|${error instanceof Error ? error.name : typeof error}`,
        error,
        details: { source: "SWI" },
      });
    }
  },
);
