import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { requireTournamentAccess, requireConfigPermission } from "@/lib/auth-helpers";
import { logAudit } from "@/lib/audit/log";
import { userActor } from "@/lib/audit/actor";
import {
  serializeImage,
  cleanCaption,
  deleteTournamentImage,
} from "@/lib/images/service";
import {
  imagePatchSchema,
  MAX_GALLERY_IMAGES,
} from "@/lib/validations/tournament-image";
import { authed, parseBody, pass, route } from "@/lib/api/route";

/** PATCH — caption / ordering / moderation status / promote-to-banner. */
type Params = { id: string; imageId: string };

export const PATCH = route<Params>(
  "PATCH /api/tournaments/[id]/images/[imageId]",
  { ns: "apiError" },
  async (request, { id, imageId }) => {
    const tc = await getTranslations("common");
    const tE = await getTranslations("apiError");
    const { permission, session } = authed(await requireTournamentAccess(id));
    pass(await requireConfigPermission(permission));

    const existing = await db.tournamentImage.findFirst({
      where: { id: imageId, tournamentId: id },
    });
    if (!existing) {
      return NextResponse.json({ error: tE("notFound") }, { status: 404 });
    }

    const patch = await parseBody(request, imagePatchSchema, {
      ns: "common",
      key: "validationFailed",
    });

    const data: Record<string, unknown> = {};
    if (patch.caption !== undefined) data.caption = cleanCaption(patch.caption);
    if (patch.sortOrder !== undefined) data.sortOrder = patch.sortOrder;
    if (patch.kind !== undefined) data.kind = patch.kind;

    // Approving a gallery image is gated by the same public cap as upload.
    const willBeApprovedGallery =
      (patch.status ?? existing.status) === "APPROVED" &&
      (patch.kind ?? existing.kind) === "GALLERY";
    const wasApprovedGallery =
      existing.status === "APPROVED" && existing.kind === "GALLERY";
    if (patch.status !== undefined) data.status = patch.status;

    if (willBeApprovedGallery && !wasApprovedGallery) {
      const approved = await db.tournamentImage.count({
        where: { tournamentId: id, kind: "GALLERY", status: "APPROVED" },
      });
      if (approved >= MAX_GALLERY_IMAGES) {
        return NextResponse.json({ error: tE("galleryFull") }, { status: 409 });
      }
    }

    if (Object.keys(data).length === 0) {
      return NextResponse.json({ error: tc("validationFailed") }, { status: 400 });
    }

    const updated = await db.tournamentImage.update({
      where: { id: imageId },
      data,
    });

    // If this image is now an approved banner, demote any other banner.
    if (updated.kind === "BANNER" && updated.status === "APPROVED") {
      const others = await db.tournamentImage.findMany({
        where: { tournamentId: id, kind: "BANNER", status: "APPROVED", id: { not: imageId } },
      });
      for (const old of others) await deleteTournamentImage(old);
    }

    const moderated = patch.status !== undefined && patch.status !== existing.status;
    await logAudit({
      tournamentId: id,
      actor: userActor(session),
      type: moderated ? "IMAGE_MODERATED" : "IMAGE_UPDATED",
      entity: { type: "TournamentImage", id: imageId },
      meta: moderated ? { status: patch.status } : undefined,
    });

    return NextResponse.json({ image: serializeImage(updated) });
  },
);

/** DELETE — remove the row and both stored objects. */
export const DELETE = route<Params>(
  "DELETE /api/tournaments/[id]/images/[imageId]",
  { ns: "apiError" },
  async (_request, { id, imageId }) => {
    const tE = await getTranslations("apiError");
    const { permission, session } = authed(await requireTournamentAccess(id));
    pass(await requireConfigPermission(permission));

    const existing = await db.tournamentImage.findFirst({
      where: { id: imageId, tournamentId: id },
    });
    if (!existing) {
      return NextResponse.json({ error: tE("notFound") }, { status: 404 });
    }

    await deleteTournamentImage(existing);

    await logAudit({
      tournamentId: id,
      actor: userActor(session),
      type: "IMAGE_DELETED",
      entity: { type: "TournamentImage", id: imageId },
      meta: { kind: existing.kind },
    });

    return NextResponse.json({ ok: true });
  },
);
