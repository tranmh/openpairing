import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { requireTournamentAccess, requireConfigPermission } from "@/lib/auth-helpers";
import { consumeRateLimit } from "@/lib/rate-limit";
import { logAudit } from "@/lib/audit/log";
import { userActor } from "@/lib/audit/actor";
import {
  createTournamentImage,
  serializeImage,
  GalleryFullError,
} from "@/lib/images/service";
import { ImageProcessingError } from "@/lib/storage/image";
import {
  imageUploadMetaSchema,
  MAX_IMAGE_BYTES,
} from "@/lib/validations/tournament-image";
import { authed, pass, route, validate, readForm } from "@/lib/api/route";

const UPLOAD_RATE_LIMIT_MAX = 30;
const UPLOAD_RATE_LIMIT_WINDOW_MS = 60_000;

/** GET — list all images (incl. PENDING) for the management/moderation view. */
type Params = { id: string };

export const GET = route<Params>(
  "GET /api/tournaments/[id]/images",
  { ns: "apiError" },
  async (_request, { id }) => {
    authed(await requireTournamentAccess(id));

    const images = await db.tournamentImage.findMany({
      where: { tournamentId: id },
      orderBy: [{ kind: "asc" }, { sortOrder: "asc" }, { createdAt: "asc" }],
    });
    return NextResponse.json({ images: images.map(serializeImage) });
  },
);

/** POST — arbiter upload. Banner or gallery; APPROVED immediately. */
export const POST = route<Params>(
  "POST /api/tournaments/[id]/images",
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
  async (request, { id }) => {
    const tE = await getTranslations("apiError");
    const { permission, session } = authed(await requireTournamentAccess(id));
    pass(await requireConfigPermission(permission));

    const ip =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      request.headers.get("x-real-ip") ||
      "unknown";
    const rl = await consumeRateLimit(
      `image-upload:${ip}`,
      UPLOAD_RATE_LIMIT_MAX,
      UPLOAD_RATE_LIMIT_WINDOW_MS,
    );
    if (!rl.allowed) {
      return NextResponse.json(
        { error: tE("tooManyRequests") },
        { status: 429, headers: { "Retry-After": String(Math.ceil(rl.retryAfterMs / 1000)) } },
      );
    }

    const declared = Number(request.headers.get("content-length"));
    if (Number.isFinite(declared) && declared > MAX_IMAGE_BYTES * 1.5) {
      return NextResponse.json({ error: tE("imageTooLarge") }, { status: 413 });
    }

    const form = await readForm(request);
    const file = form.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: tE("imageUploadEmpty") }, { status: 400 });
    }
    if (file.size > MAX_IMAGE_BYTES) {
      return NextResponse.json({ error: tE("imageTooLarge") }, { status: 413 });
    }

    const meta = validate(
      imageUploadMetaSchema,
      {
        kind: form.get("kind") ?? undefined,
        caption: form.get("caption") ?? undefined,
      },
      { ns: "common", key: "validationFailed" },
    );

    const buffer = Buffer.from(await file.arrayBuffer());
    const image = await createTournamentImage({
      tournamentId: id,
      buffer,
      kind: meta.kind,
      caption: meta.caption,
      status: "APPROVED",
      uploadedByUserId: session.user.id,
    });

    await logAudit({
      tournamentId: id,
      actor: userActor(session),
      type: "IMAGE_UPLOADED",
      entity: { type: "TournamentImage", id: image.id },
      meta: { kind: image.kind },
    });

    return NextResponse.json({ image: serializeImage(image) }, { status: 201 });
  },
);
