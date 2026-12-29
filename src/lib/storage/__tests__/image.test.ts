import { describe, it, expect } from "vitest";
import sharp from "sharp";
import { processImage, ImageProcessingError } from "@/lib/storage/image";
import { FULL_MAX_EDGE, MAX_IMAGE_BYTES } from "@/lib/validations/tournament-image";

async function makeJpeg(width: number, height: number): Promise<Buffer> {
  return sharp({
    create: { width, height, channels: 3, background: { r: 200, g: 30, b: 30 } },
  })
    .jpeg()
    .toBuffer();
}

describe("processImage", () => {
  it("re-encodes to WebP and reports dimensions", async () => {
    const out = await processImage(await makeJpeg(800, 600));
    expect(out.contentType).toBe("image/webp");
    expect(out.width).toBe(800);
    expect(out.height).toBe(600);
    const meta = await sharp(out.full).metadata();
    expect(meta.format).toBe("webp");
    const tmeta = await sharp(out.thumb).metadata();
    expect(tmeta.format).toBe("webp");
  });

  it("downscales large images to the full max edge without upscaling small ones", async () => {
    const big = await processImage(await makeJpeg(4000, 3000));
    expect(Math.max(big.width, big.height)).toBe(FULL_MAX_EDGE);

    const small = await processImage(await makeJpeg(300, 200));
    expect(small.width).toBe(300);
    expect(small.height).toBe(200);
  });

  it("produces a thumbnail no larger than the full image", async () => {
    const out = await processImage(await makeJpeg(2000, 1500));
    const tmeta = await sharp(out.thumb).metadata();
    expect(Math.max(tmeta.width!, tmeta.height!)).toBeLessThanOrEqual(480);
    expect(out.thumb.byteLength).toBeLessThan(out.full.byteLength);
  });

  it("strips EXIF/GPS metadata (privacy)", async () => {
    const withExif = await sharp({
      create: { width: 100, height: 100, channels: 3, background: { r: 1, g: 2, b: 3 } },
    })
      // sharp's Exif type omits the GPS IFD key; cast so we can still inject
      // GPS metadata to prove it gets stripped.
      .withExif({
        IFD0: { Copyright: "ACME" },
        GPS: { GPSLatitudeRef: "N", GPSLongitudeRef: "E" },
      } as never)
      .jpeg()
      .toBuffer();

    // Sanity: the input really carries EXIF.
    expect((await sharp(withExif).metadata()).exif).toBeTruthy();

    const out = await processImage(withExif);
    expect((await sharp(out.full).metadata()).exif).toBeFalsy();
    expect((await sharp(out.thumb).metadata()).exif).toBeFalsy();
  });

  it("rejects oversized buffers before decoding", async () => {
    const huge = Buffer.alloc(MAX_IMAGE_BYTES + 1, 0xff);
    // Make the first bytes look like a JPEG so we know the size check wins.
    huge[0] = 0xff;
    huge[1] = 0xd8;
    huge[2] = 0xff;
    await expect(processImage(huge)).rejects.toMatchObject({ code: "TOO_LARGE" });
  });

  it("rejects non-image content", async () => {
    const pdf = Buffer.from("%PDF-1.7\n...not an image...");
    await expect(processImage(pdf)).rejects.toBeInstanceOf(ImageProcessingError);
    await expect(processImage(pdf)).rejects.toMatchObject({ code: "UNSUPPORTED" });
  });

  it("rejects a truncated image that sniffs as JPEG but cannot decode", async () => {
    const truncated = Buffer.concat([
      Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
      Buffer.alloc(64, 0),
    ]);
    await expect(processImage(truncated)).rejects.toMatchObject({ code: "DECODE_FAILED" });
  });
});
