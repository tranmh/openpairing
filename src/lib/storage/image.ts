import sharp, { type Metadata } from "sharp";
import {
  FULL_MAX_EDGE,
  THUMB_MAX_EDGE,
  MAX_IMAGE_BYTES,
  sniffImageMime,
} from "@/lib/validations/tournament-image";

export interface ProcessedImage {
  full: Buffer;
  thumb: Buffer;
  width: number;
  height: number;
  /** Byte size of the stored full-size WebP (not the original upload). */
  sizeBytes: number;
  contentType: "image/webp";
}

export class ImageProcessingError extends Error {
  constructor(
    message: string,
    readonly code: "TOO_LARGE" | "UNSUPPORTED" | "DECODE_FAILED",
  ) {
    super(message);
    this.name = "ImageProcessingError";
  }
}

/**
 * Validate and normalize an uploaded image:
 *  - reject anything over MAX_IMAGE_BYTES
 *  - magic-number sniff (reject mislabelled/polyglot files)
 *  - decode with sharp (rejects anything it can't parse)
 *  - auto-rotate per EXIF orientation, then STRIP all metadata (EXIF/GPS) —
 *    important for player-uploaded photos (privacy)
 *  - re-encode full-size (long edge <= FULL_MAX_EDGE) + thumbnail as WebP
 *
 * Never upscales: small inputs keep their dimensions.
 */
export async function processImage(input: Buffer): Promise<ProcessedImage> {
  if (input.byteLength > MAX_IMAGE_BYTES) {
    throw new ImageProcessingError("Image exceeds size limit", "TOO_LARGE");
  }
  if (!sniffImageMime(new Uint8Array(input.buffer, input.byteOffset, input.byteLength))) {
    throw new ImageProcessingError("Unsupported or invalid image format", "UNSUPPORTED");
  }

  let meta: Metadata;
  try {
    meta = await sharp(input).metadata();
  } catch {
    throw new ImageProcessingError("Could not decode image", "DECODE_FAILED");
  }
  if (!meta.width || !meta.height) {
    throw new ImageProcessingError("Could not decode image", "DECODE_FAILED");
  }

  // rotate() with no args applies EXIF orientation; the subsequent encode
  // drops all metadata by default (sharp does not copy EXIF unless asked).
  const full = await sharp(input)
    .rotate()
    .resize({ width: FULL_MAX_EDGE, height: FULL_MAX_EDGE, fit: "inside", withoutEnlargement: true })
    .webp({ quality: 82 })
    .toBuffer({ resolveWithObject: true });

  const thumb = await sharp(input)
    .rotate()
    .resize({ width: THUMB_MAX_EDGE, height: THUMB_MAX_EDGE, fit: "inside", withoutEnlargement: true })
    .webp({ quality: 75 })
    .toBuffer();

  return {
    full: full.data,
    thumb,
    width: full.info.width,
    height: full.info.height,
    sizeBytes: full.data.byteLength,
    contentType: "image/webp",
  };
}
