import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { getStorage } from "@/lib/storage";
import { IMAGE_VARIANTS, type ImageVariant } from "@/lib/validations/tournament-image";
import { authed, route } from "@/lib/api/route";

/**
 * Stream an image variant. APPROVED images are served to anyone (public
 * gallery/banner); PENDING/REJECTED images require management access so
 * arbiters can preview the moderation queue without exposing unapproved
 * player uploads publicly.
 */
type Params = { id: string; imageId: string };

export const GET = route<Params>(
  "GET /api/tournaments/[id]/images/[imageId]/file",
  { ns: "apiError" },
  async (request, { id, imageId }) => {
    const tE = await getTranslations("apiError");
    const variantParam = new URL(request.url).searchParams.get("variant") ?? "full";
    if (!IMAGE_VARIANTS.includes(variantParam as ImageVariant)) {
      return NextResponse.json({ error: tE("badRequest") }, { status: 400 });
    }
    const variant = variantParam as ImageVariant;

    const image = await db.tournamentImage.findFirst({
      where: { id: imageId, tournamentId: id },
    });
    if (!image) {
      return NextResponse.json({ error: tE("notFound") }, { status: 404 });
    }

    if (image.status !== "APPROVED") {
      authed(await requireTournamentAccess(id));
    }

    const key = variant === "thumb" ? image.thumbKey : image.storageKey;
    if (!key) {
      return NextResponse.json({ error: tE("notFound") }, { status: 404 });
    }

    const object = await getStorage().get(key);
    if (!object) {
      return NextResponse.json({ error: tE("notFound") }, { status: 404 });
    }

    // Approved objects are immutable (content-addressed by imageId); private
    // previews must never be cached by shared caches.
    const cacheControl =
      image.status === "APPROVED"
        ? "public, max-age=31536000, immutable"
        : "private, no-store";

    return new NextResponse(new Uint8Array(object.body), {
      status: 200,
      headers: {
        "Content-Type": object.contentType,
        "Content-Length": String(object.body.byteLength),
        "Cache-Control": cacheControl,
      },
    });
  },
);
