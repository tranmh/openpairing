import { NextResponse } from "next/server";
import { requireAuth, isAdminTier } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import type { RatingListType } from "@/generated/prisma/client";
import { fideImportSchema, columnMappingSchema } from "@/lib/validations/rating-list";
import { fetchAndParseFideList, parseFideZip } from "@/lib/rating-lists/fide-parser";
import { parseNationalList } from "@/lib/rating-lists/national-parser";
import { parseBsb281 } from "@/lib/parsers/bsb281";
import { upsertRatingList } from "@/lib/rating-lists/import-list";
import { refreshClubsSafe } from "@/lib/clubs/refresh-clubs";
// Shared with /api/internal/fide-import so both upload paths reject the same
// sizes. Rationale for the cap lives next to the constant: the buffered
// parseFideZip path below holds the whole file in memory, so an unbounded
// upload is a trivial OOM vector.
import {
  MAX_FIDE_UPLOAD_BYTES,
  type FideListType,
} from "@/lib/rating-lists/constants";
import { getTranslations } from "next-intl/server";
import { errorResponse } from "@/lib/api-error";
import { authed, isRouteExit, route, readForm } from "@/lib/api/route";

// The route() 500 is the errorResponse(500, apiError.internalServerError,
// { route, error }) this handler used to build by hand.
export const GET = route(
  "GET /api/rating-lists",
  { ns: "apiError" },
  async (request) => {
    authed(await requireAuth());

    // ?nonEmpty=1 hides half-imported ghosts (playerCount=0) — used by the
    // arbiter's update-ratings dropdown, matching the searchRatingEntries /
    // searchDwzLocal visibility rule. The admin table omits it so abandoned
    // rows stay visible (and deletable).
    const nonEmpty =
      new URL(request.url).searchParams.get("nonEmpty") === "1";

    const lists = await db.ratingList.findMany({
      ...(nonEmpty ? { where: { playerCount: { gt: 0 } } } : {}),
      select: {
        id: true,
        type: true,
        validityPeriod: true,
        importedAt: true,
        playerCount: true,
      },
      orderBy: { importedAt: "desc" },
    });

    return NextResponse.json(lists);
  },
);

export const POST = route(
  "POST /api/rating-lists",
  { ns: "apiError" },
  async (request) => {
    const tApi = await getTranslations("apiError");

    // Local catch: an import failure alerts as IMPORT_FAILED with its own
    // fingerprint, which the route() 500 cannot express.
    try {
      const { user } = authed(await requireAuth());
      // Shared by every tournament, and the source of the official clubs: administrators only.
      if (!isAdminTier(user.role)) {
        return errorResponse(403, tApi("forbidden"), {
          route: "POST /api/rating-lists",
          userId: user.id,
        });
      }

      const contentType = request.headers.get("content-type") || "";

      // JSON body → FIDE URL fetch
      if (contentType.includes("application/json")) {
        // Coalesce an unparseable body to {} so the Zod schema answers a
        // normal 400 instead of a bare SyntaxError 500 (BUG-026).
        const body = await request.json().catch(() => ({}));
        const validated = fideImportSchema.parse(body);
        const type = validated.type as FideListType;

        const result = await fetchAndParseFideList(type);

        const finalList = await upsertRatingList({
          type: type as RatingListType,
          validityPeriod: result.validityPeriod,
          entries: result.entries,
        });

        // Keep the materialized club directory in sync with the new data.
        await refreshClubsSafe();
        return NextResponse.json(finalList, { status: 201 });
      }

      // Multipart form data → File upload
      if (contentType.includes("multipart/form-data")) {
        const formData = await readForm(request);
        const file = formData.get("file") as File | null;
        const type = formData.get("type") as string | null;

        if (!file) {
          return NextResponse.json({ error: tApi("fileRequired") }, { status: 400 });
        }
        if (!type) {
          return NextResponse.json({ error: tApi("typeRequired") }, { status: 400 });
        }

        const isFide = type.startsWith("FIDE_");

        if (isFide) {
          // FIDE file upload
          if (file.size > MAX_FIDE_UPLOAD_BYTES) {
            return NextResponse.json({ error: tApi("fileTooLarge") }, { status: 413 });
          }
          const buffer = Buffer.from(await file.arrayBuffer());
          const result = await parseFideZip(buffer);

          const finalList = await upsertRatingList({
            type: type as RatingListType,
            validityPeriod: result.validityPeriod,
            entries: result.entries,
          });

          await refreshClubsSafe();
          return NextResponse.json(finalList, { status: 201 });
        } else {
          // National file upload — either CSV with an explicit column mapping,
          // or BSB281 fixed-width (German federation player-data format; see
          // src/lib/parsers/bsb281.ts). `format` discriminates the two; CSV
          // stays the default so existing callers that never send it keep
          // working unchanged. Both land in the same NATIONAL RatingListType —
          // no schema change, no migration.
          const format = (formData.get("format") as string | null) ?? "csv";

          if (format === "bsb281") {
            const content = await file.text();
            const result = parseBsb281(content);

            const finalList = await upsertRatingList({
              type: "NATIONAL" as RatingListType,
              validityPeriod: null,
              entries: result.entries,
            });

            await refreshClubsSafe();
            return NextResponse.json(finalList, { status: 201 });
          }

          const mappingStr = formData.get("mapping") as string | null;
          if (!mappingStr) {
            return NextResponse.json(
              { error: tApi("mappingRequiredForNational") },
              { status: 400 }
            );
          }

          // Reject an unparseable `mapping` field with 400 instead of letting
          // JSON.parse's SyntaxError fall through to the generic 500
          // (BUG-026) — the field is a form value the caller fully controls.
          // (An empty {} would otherwise satisfy columnMappingSchema's
          // z.record() and silently proceed with no column mapping at all.)
          let mappingJson: unknown;
          try {
            mappingJson = JSON.parse(mappingStr);
          } catch {
            return NextResponse.json(
              { error: tApi("validationFailed") },
              { status: 400 },
            );
          }
          const mapping = columnMappingSchema.parse(mappingJson);
          const content = await file.text();
          const result = parseNationalList(content, mapping);

          const finalList = await upsertRatingList({
            type: "NATIONAL" as RatingListType,
            validityPeriod: null,
            entries: result.entries,
          });

          await refreshClubsSafe();
          return NextResponse.json(finalList, { status: 201 });
        }
      }

      return NextResponse.json(
        { error: tApi("unsupportedContentType") },
        { status: 400 }
      );
    } catch (error) {
      if (isRouteExit(error)) throw error;
      // route() answers a ZodError with 400 apiError.validationFailed + issues.
      if (error instanceof Error && error.name === "ZodError") throw error;
      return errorResponse(500, tApi("internalServerError"), {
        route: "POST /api/rating-lists",
        category: "IMPORT_FAILED",
        fingerprintKey: `rating-list-import|${error instanceof Error ? error.name : typeof error}`,
        error,
      });
    }
  },
);
