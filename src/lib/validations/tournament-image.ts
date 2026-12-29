import { z } from "zod";

/** Per-file upload ceiling (bytes). Mirrors the description-upload pattern. */
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
/** Approved gallery images shown publicly. In-tournament bound (no pagination). */
export const MAX_GALLERY_IMAGES = 20;
/** Per-player cap on PENDING (awaiting-moderation) gallery uploads. */
export const MAX_PENDING_PER_PLAYER = 5;
/** Caption length cap (sanitized server-side). */
export const MAX_CAPTION_LENGTH = 200;

/** Long edge for the stored full-size image and the thumbnail variant. */
export const FULL_MAX_EDGE = 2048;
export const THUMB_MAX_EDGE = 480;

/** Input MIME types we accept; everything is re-encoded to WebP on store. */
export const ACCEPTED_IMAGE_MIME = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;
export type AcceptedImageMime = (typeof ACCEPTED_IMAGE_MIME)[number];

export const IMAGE_KINDS = ["BANNER", "GALLERY"] as const;
export type ImageKindValue = (typeof IMAGE_KINDS)[number];

export const IMAGE_STATUSES = ["PENDING", "APPROVED", "REJECTED"] as const;
export type ImageStatusValue = (typeof IMAGE_STATUSES)[number];

/** Served image variants. */
export const IMAGE_VARIANTS = ["full", "thumb"] as const;
export type ImageVariant = (typeof IMAGE_VARIANTS)[number];

const captionSchema = z
  .string()
  .trim()
  .max(MAX_CAPTION_LENGTH, "captionTooLong")
  .optional()
  .nullable()
  // Empty string → null so the DB stays clean.
  .transform((v) => (v == null || v === "" ? null : v));

/**
 * PATCH variant. Unlike `captionSchema`, an absent caption must NOT become
 * `null` — otherwise a status-only / sortOrder-only patch wipes the caption.
 * `.optional()` is the outermost wrapper so an absent key short-circuits to
 * `undefined` without running the empty→null transform.
 */
const captionPatchSchema = z
  .string()
  .trim()
  .max(MAX_CAPTION_LENGTH, "captionTooLong")
  .transform((v) => (v === "" ? null : v))
  .nullable()
  .optional();

/**
 * Metadata sent alongside an arbiter multipart upload (FormData fields). The
 * file itself is validated/processed separately via the storage image helper.
 */
export const imageUploadMetaSchema = z.object({
  kind: z.enum(IMAGE_KINDS).default("GALLERY"),
  caption: captionSchema,
});

export type ImageUploadMetaInput = z.infer<typeof imageUploadMetaSchema>;

/**
 * PATCH payload for an existing image: any subset of caption / ordering /
 * moderation status / promote-to-banner. Empty patch is rejected by the route.
 */
export const imagePatchSchema = z.object({
  /**
   * Omitted → `undefined` (caption left untouched); explicit `null` or an
   * empty / whitespace-only string → `null` (caption cleared).
   */
  caption: captionPatchSchema,
  sortOrder: z.number().int().min(0).max(9999).optional(),
  status: z.enum(IMAGE_STATUSES).optional(),
  /** Promote a GALLERY image to BANNER (or demote). */
  kind: z.enum(IMAGE_KINDS).optional(),
});

export type ImagePatchInput = z.infer<typeof imagePatchSchema>;

/** Magic-number sniff — guards against polyglot/mislabelled uploads. */
export function sniffImageMime(bytes: Uint8Array): AcceptedImageMime | null {
  if (bytes.length < 12) return null;
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "image/png";
  }
  // WebP: "RIFF" .... "WEBP"
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }
  return null;
}
