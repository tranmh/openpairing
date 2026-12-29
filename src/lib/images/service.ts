import sanitizeHtml from "sanitize-html";
import type { Prisma } from "@/generated/prisma/client";
import type { TournamentImage } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { getStorage, imageObjectKeys, tournamentImagePrefix } from "@/lib/storage";
import { processImage } from "@/lib/storage/image";
import {
  MAX_CAPTION_LENGTH,
  MAX_GALLERY_IMAGES,
  type ImageKindValue,
  type ImageStatusValue,
  type ImageVariant,
} from "@/lib/validations/tournament-image";

/** Public, same-origin path that streams an image variant via the API. */
export function imageFilePath(
  tournamentId: string,
  imageId: string,
  variant: ImageVariant,
): string {
  return `/api/tournaments/${tournamentId}/images/${imageId}/file?variant=${variant}`;
}

/** Strip all markup from a caption and clamp to the length cap. */
export function cleanCaption(caption: string | null | undefined): string | null {
  if (!caption) return null;
  const text = sanitizeHtml(caption, { allowedTags: [], allowedAttributes: {} }).trim();
  if (!text) return null;
  return text.slice(0, MAX_CAPTION_LENGTH);
}

export interface SerializedImage {
  id: string;
  kind: ImageKindValue;
  status: ImageStatusValue;
  caption: string | null;
  sortOrder: number;
  width: number;
  height: number;
  sizeBytes: number;
  createdAt: string;
  fullUrl: string;
  thumbUrl: string;
  uploadedByEmail: string | null;
}

export function serializeImage(image: TournamentImage): SerializedImage {
  return {
    id: image.id,
    kind: image.kind as ImageKindValue,
    status: image.status as ImageStatusValue,
    caption: image.caption,
    sortOrder: image.sortOrder,
    width: image.width,
    height: image.height,
    sizeBytes: image.sizeBytes,
    createdAt: image.createdAt.toISOString(),
    fullUrl: imageFilePath(image.tournamentId, image.id, "full"),
    thumbUrl: imageFilePath(image.tournamentId, image.id, "thumb"),
    uploadedByEmail: image.uploadedByEmail,
  };
}

/** Public-safe fields only — everything the anonymous gallery/banner UI needs. */
export type SerializedPublicImage = Omit<SerializedImage, "uploadedByEmail">;

/**
 * Serializer for unauthenticated/public consumers (public images route, public
 * gallery). Deliberately omits `uploadedByEmail`: that field is moderation-only
 * provenance (set on portal-player uploads, see createTournamentImage) and must
 * never reach anonymous visitors. Every other field is either harmless metadata
 * already implied by fetching the image itself (width/height/sizeBytes/createdAt),
 * needed by the public UI (id/kind/caption/sortOrder/fullUrl/thumbUrl), or a
 * constant in this context (`status` is always APPROVED because callers filter
 * on it before serializing). No storage keys, user/player ids, or other internal
 * identifiers are included — `serializeImage` never put them in `SerializedImage`
 * to begin with.
 */
export function serializePublicImage(image: TournamentImage): SerializedPublicImage {
  const { uploadedByEmail: _uploadedByEmail, ...rest } = serializeImage(image);
  return rest;
}

export class GalleryFullError extends Error {
  constructor() {
    super("Gallery image limit reached");
    this.name = "GalleryFullError";
  }
}

export interface CreateImageInput {
  tournamentId: string;
  buffer: Buffer;
  kind: ImageKindValue;
  caption?: string | null;
  status: ImageStatusValue;
  uploadedByUserId?: string | null;
  uploadedByPlayerId?: string | null;
  uploadedByEmail?: string | null;
}

/**
 * Process (validate/strip-EXIF/resize), store both variants, and persist the
 * metadata row. For GALLERY+APPROVED inserts the MAX_GALLERY_IMAGES cap is
 * enforced (throws GalleryFullError). A BANNER upload replaces the existing
 * approved banner (old row + its objects are removed). The DB row is created
 * first to mint the id used in the storage key, then storage is written; if
 * storage fails the row is rolled back so we never leave a dangling record.
 */
export async function createTournamentImage(
  input: CreateImageInput,
): Promise<TournamentImage> {
  const { tournamentId, buffer, kind, status } = input;
  const storage = getStorage();

  if (kind === "GALLERY" && status === "APPROVED") {
    const approved = await db.tournamentImage.count({
      where: { tournamentId, kind: "GALLERY", status: "APPROVED" },
    });
    if (approved >= MAX_GALLERY_IMAGES) throw new GalleryFullError();
  }

  const processed = await processImage(buffer);

  // Highest existing sortOrder + 1, so new images append.
  const last = await db.tournamentImage.findFirst({
    where: { tournamentId, kind },
    orderBy: { sortOrder: "desc" },
    select: { sortOrder: true },
  });

  const created = await db.tournamentImage.create({
    data: {
      tournamentId,
      kind,
      status,
      storageKey: "", // filled after we know the id
      thumbKey: "",
      contentType: processed.contentType,
      sizeBytes: processed.sizeBytes,
      width: processed.width,
      height: processed.height,
      caption: cleanCaption(input.caption),
      sortOrder: (last?.sortOrder ?? -1) + 1,
      uploadedByUserId: input.uploadedByUserId ?? null,
      uploadedByPlayerId: input.uploadedByPlayerId ?? null,
      uploadedByEmail: input.uploadedByEmail ?? null,
    },
  });

  const keys = imageObjectKeys(tournamentId, created.id);
  try {
    await storage.put(keys.full, processed.full, processed.contentType);
    await storage.put(keys.thumb, processed.thumb, processed.contentType);
  } catch (err) {
    await db.tournamentImage.delete({ where: { id: created.id } }).catch(() => {});
    throw err;
  }

  const row = await db.tournamentImage.update({
    where: { id: created.id },
    data: { storageKey: keys.full, thumbKey: keys.thumb },
  });

  // Replace any prior approved banner once the new one is safely stored.
  if (kind === "BANNER" && status === "APPROVED") {
    const stale = await db.tournamentImage.findMany({
      where: { tournamentId, kind: "BANNER", status: "APPROVED", id: { not: row.id } },
    });
    for (const old of stale) await deleteTournamentImage(old);
  }

  return row;
}

/** Delete the metadata row and both stored objects (best-effort on storage). */
export async function deleteTournamentImage(image: TournamentImage): Promise<void> {
  const storage = getStorage();
  if (image.storageKey) await storage.delete(image.storageKey).catch(() => {});
  if (image.thumbKey) await storage.delete(image.thumbKey).catch(() => {});
  await db.tournamentImage.delete({ where: { id: image.id } });
}

/** Remove every stored object for a tournament (called on tournament delete). */
export async function deleteAllTournamentImages(tournamentId: string): Promise<void> {
  await getStorage().deletePrefix(tournamentImagePrefix(tournamentId)).catch(() => {});
}

export type { TournamentImage };
export type ImageOrderBy = Prisma.TournamentImageOrderByWithRelationInput;
