import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth-helpers";
import { getTranslations } from "next-intl/server";
import { importCoordinates } from "@/lib/clubs/import-coordinates";
import { authed, route, readForm } from "@/lib/api/route";

/**
 * Admin upload of a club-coordinates CSV. Accepts either a multipart form with
 * a `file` field or a raw text/csv body. Only geo fields on existing clubs are
 * written; run a club refresh first so the clubs to match against exist.
 */

// Guard against an accidental huge upload — a full German club list is tiny
// (~2k rows), so a few MB is plenty.
const MAX_BYTES = 8 * 1024 * 1024;

export const POST = route(
  "POST /api/admin/clubs/coordinates",
  { ns: "apiError" },
  async (request) => {
    const tApi = await getTranslations("apiError");

    authed(await requireAdmin());

    let content: string | null = null;

    const contentType = request.headers.get("content-type") ?? "";
    if (contentType.includes("multipart/form-data")) {
      const form = await readForm(request);
      const file = form.get("file");
      if (file && typeof file !== "string") {
        content = await file.text();
      }
    } else {
      content = await request.text();
    }

    if (!content || content.trim() === "") {
      return NextResponse.json({ error: tApi("noFileUploaded") }, { status: 400 });
    }
    if (content.length > MAX_BYTES) {
      return NextResponse.json({ error: tApi("fileTooLarge") }, { status: 413 });
    }

    const result = await importCoordinates(content);
    return NextResponse.json(result);
  },
);
