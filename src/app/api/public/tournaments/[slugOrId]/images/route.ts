import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { resolvePublicTournamentForApi } from "@/lib/public/resolve-public-tournament";
import { getPortalEmail } from "@/lib/portal-auth";
import { consumeRateLimit } from "@/lib/rate-limit";
import { logAudit } from "@/lib/audit/log";
import { portalActor } from "@/lib/audit/actor";
import {
  createTournamentImage,
  serializeImage,
  serializePublicImage,
  GalleryFullError,
} from "@/lib/images/service";
import { ImageProcessingError } from "@/lib/storage/image";
import {
  imageUploadMetaSchema,
  MAX_IMAGE_BYTES,
  MAX_PENDING_PER_PLAYER,
} from "@/lib/validations/tournament-image";
import { route, validate } from "@/lib/api/route";
import { emailEquals } from "@/lib/email/address";

const PLAYER_UPLOAD_RATE_MAX = 10;
const PLAYER_UPLOAD_RATE_WINDOW_MS = 60_000;

type Params = { slugOrId: string };

/** GET — public list: approved banner + approved gallery, in display order. */
export const GET = route<Params>(
  "GET /api/public/tournaments/[slugOrId]/images",
  { ns: "apiError" },
  async (_request, { slugOrId }) => {
    const tE = await getTranslations("apiError");
    const tournament = await resolvePublicTournamentForApi(slugOrId);
    if (!tournament) {
      return NextResponse.json({ error: tE("tournamentNotFound") }, { status: 404 });
    }

    const images = await db.tournamentImage.findMany({
      where: { tournamentId: tournament.id, status: "APPROVED" },
      orderBy: [{ kind: "asc" }, { sortOrder: "asc" }, { createdAt: "asc" }],
    });

    const banner = images.find((i) => i.kind === "BANNER") ?? null;
    const gallery = images.filter((i) => i.kind === "GALLERY");

    return NextResponse.json({
      // Public-safe serializer: this route is unauthenticated, so uploader
      // provenance (uploadedByEmail) must never be included.
      banner: banner ? serializePublicImage(banner) : null,
      // External-URL fallback for tournaments that set heroImageUrl but never
      // uploaded a banner image.
      heroImageUrl: banner ? null : tournament.heroImageUrl ?? null,
      gallery: gallery.map(serializePublicImage),
    });
  },
);

/** POST — portal player contributes a gallery photo. Lands as PENDING. */
export const POST = route<Params>(
  "POST /api/public/tournaments/[slugOrId]/images",
  {
    ns: "apiError",
    onError: async (err) => {
      if (err instanceof GalleryFullError) {
        const tE = await getTranslations("apiError");
        return NextResponse.json({ error: tE("galleryFull") }, { status: 409 });
      }
      if (err instanceof ImageProcessingError) {
        const tE = await getTranslations("apiError");
        const key = err.code === "TOO_LARGE" ? "imageTooLarge" : "imageUnsupported";
        return NextResponse.json({ error: tE(key) }, { status: err.code === "TOO_LARGE" ? 413 : 415 });
      }
    },
  },
  async (request, { slugOrId }) => {
    const tE = await getTranslations("apiError");
    const tournament = await resolvePublicTournamentForApi(slugOrId);
    if (!tournament) {
      return NextResponse.json({ error: tE("tournamentNotFound") }, { status: 404 });
    }

    const email = await getPortalEmail(tournament.id);
    if (!email) {
      return NextResponse.json({ error: tE("notAuthenticated") }, { status: 401 });
    }

    const rl = await consumeRateLimit(
      `image-portal-upload:${tournament.id}:${email}`,
      PLAYER_UPLOAD_RATE_MAX,
      PLAYER_UPLOAD_RATE_WINDOW_MS,
    );
    if (!rl.allowed) {
      return NextResponse.json(
        { error: tE("tooManyRequests") },
        { status: 429, headers: { "Retry-After": String(Math.ceil(rl.retryAfterMs / 1000)) } },
      );
    }

    // Per-player cap on photos awaiting moderation.
    const pending = await db.tournamentImage.count({
      where: { tournamentId: tournament.id, status: "PENDING", uploadedByEmail: email },
    });
    if (pending >= MAX_PENDING_PER_PLAYER) {
      return NextResponse.json({ error: tE("pendingLimitReached") }, { status: 409 });
    }

    const declared = Number(request.headers.get("content-length"));
    if (Number.isFinite(declared) && declared > MAX_IMAGE_BYTES * 1.5) {
      return NextResponse.json({ error: tE("imageTooLarge") }, { status: 413 });
    }

    // A non-multipart body makes formData() reject — client-sendable, so it
    // must answer 400 like the missing-file case, not 500 (BUG-019).
    const form = await request.formData().catch(() => null);
    const file = form?.get("file");
    if (!form || !(file instanceof File)) {
      return NextResponse.json({ error: tE("imageUploadEmpty") }, { status: 400 });
    }
    if (file.size > MAX_IMAGE_BYTES) {
      return NextResponse.json({ error: tE("imageTooLarge") }, { status: 413 });
    }

    const meta = validate(
      imageUploadMetaSchema,
      {
        kind: "GALLERY", // players may only add gallery photos
        caption: form.get("caption") ?? undefined,
      },
      { ns: "common", key: "validationFailed" },
    );

    // Link to the player row (for provenance) when one matches this email.
    const player = await db.player.findFirst({
      where: { email: emailEquals(email), tournamentId: tournament.id },
      select: { id: true },
    });

    const buffer = Buffer.from(await file.arrayBuffer());
    const image = await createTournamentImage({
      tournamentId: tournament.id,
      buffer,
      kind: "GALLERY",
      caption: meta.caption,
      status: "PENDING",
      uploadedByPlayerId: player?.id ?? null,
      uploadedByEmail: email,
    });

    await logAudit({
      tournamentId: tournament.id,
      actor: portalActor(email),
      type: "IMAGE_UPLOADED",
      entity: { type: "TournamentImage", id: image.id },
      meta: { kind: "GALLERY", status: "PENDING" },
    });

    return NextResponse.json({ image: serializeImage(image) }, { status: 201 });
  },
);
