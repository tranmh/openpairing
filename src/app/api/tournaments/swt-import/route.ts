import { NextResponse } from "next/server";
import { requireAuth, canManageTournaments } from "@/lib/auth-helpers";
import { swtImportSchema, SWT_MAX_FILE_BYTES } from "@/lib/validations/swt-import";
import { parseSwt } from "@/lib/parsers/swt";
import { persistTrfImportInput } from "@/lib/ingest/persist";
import { persistTeamImportInput } from "@/lib/ingest/persist-team";
import { errorResponse } from "@/lib/api-error";
import { sha256Bytes } from "@/lib/ingest/hash";
import { swtParseRefusalResponse } from "@/lib/api/swt";
import { getTranslations } from "next-intl/server";
import { authed, isRouteExit, route, validate, readForm } from "@/lib/api/route";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * Import a tournament from a SwissChess (WinSwiss) `.SWT` binary file (see
 * `src/lib/parsers/swt/`; individual SWISS / ROUND_ROBIN and team
 * SWISS_TEAM / RR_TEAM). Mirrors `src/app/api/tournaments/swi-import/route.ts`:
 * same auth guard, options gate and response shape, a 2 MiB size cap. The
 * file is read as bytes, never as text (a text decode would corrupt the
 * binary). `parseSwt` already returns the complete import input
 * (`inferredStatus` included: a file with an open round imports
 * IN_PROGRESS); the route hands an individual file to the shared
 * `persistTrfImportInput` sink and a team file to `persistTeamImportInput`.
 */
export const POST = route(
  "POST /api/tournaments/swt-import",
  { ns: "apiError" },
  async (request) => {
    const tApi = await getTranslations("apiError");

    // Local catch: an import failure alerts as IMPORT_FAILED with its own
    // fingerprint, which the route() 500 cannot express.
    try {
      const { user } = authed(await requireAuth());
      if (!canManageTournaments(user.role)) {
        return errorResponse(403, tApi("forbidden"), {
          route: "POST /api/tournaments/swt-import",
          userId: user.id,
        });
      }

      const formData = await readForm(request);
      const file = formData.get("file");
      if (!(file instanceof File)) {
        return NextResponse.json({ error: tApi("missingFile") }, { status: 400 });
      }
      if (file.size > SWT_MAX_FILE_BYTES) {
        return errorResponse(413, tApi("fileTooLarge"), {
          route: "POST /api/tournaments/swt-import",
          details: { size: file.size, max: SWT_MAX_FILE_BYTES, filename: file.name },
        });
      }

      const opts = validate(
        swtImportSchema,
        {
          ratedFide: formData.get("ratedFide") === "true",
          ratedNational: formData.get("ratedNational") === "true",
          fallbackName: formData.get("fallbackName") ?? undefined,
          typeOverride: formData.get("typeOverride") ?? undefined,
        },
        { ns: "apiError", key: "invalidOptions" },
      );

      const bytes = new Uint8Array(await file.arrayBuffer());

      // parseSwt never throws for a bad file: every refusal (truncated file,
      // size mismatch, inconsistent pairing cards, …) is a typed
      // SwtParseError; the 400 explains it (what, where, the file expected,
      // what to do — src/lib/parsers/swt/explain.ts), `details` stays its JSON.
      const parsed = parseSwt(bytes, { ...opts, fileName: file.name });
      if (!parsed.ok) return swtParseRefusalResponse(parsed.error.toJSON());

      // Provenance MANUAL_UPLOAD + the file's hash: the tournament is the
      // file's mirror, which a later update from the file
      // (POST /api/tournaments/[id]/swt-import) recognises; no externalRef,
      // so the feed sync (src/lib/ingest/sync.ts) never looks it up.
      const ctx = { createdById: user.id, externalSource: "MANUAL_UPLOAD" as const, sourceContentHash: sha256Bytes(bytes) };
      const result =
        parsed.kind === "team"
          ? await persistTeamImportInput(parsed.input, ctx)
          : await persistTrfImportInput(parsed.input, ctx);

      return NextResponse.json(
        { id: result.id, publicSlug: result.publicSlug, warnings: result.warnings },
        { status: 201 },
      );
    } catch (error) {
      if (isRouteExit(error)) throw error;
      console.error("SWT import error:", error);
      return errorResponse(500, tApi("internalServerError"), {
        route: "POST /api/tournaments/swt-import",
        category: "IMPORT_FAILED",
        fingerprintKey: `swt-import|${error instanceof Error ? error.name : typeof error}`,
        error,
        details: { source: "SWT" },
      });
    }
  },
);
