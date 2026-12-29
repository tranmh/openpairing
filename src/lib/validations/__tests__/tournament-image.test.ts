import { describe, it, expect } from "vitest";
import {
  imageUploadMetaSchema,
  imagePatchSchema,
  sniffImageMime,
  MAX_CAPTION_LENGTH,
} from "@/lib/validations/tournament-image";

describe("imageUploadMetaSchema", () => {
  it("defaults kind to GALLERY and caption to null", () => {
    const parsed = imageUploadMetaSchema.parse({});
    expect(parsed.kind).toBe("GALLERY");
    expect(parsed.caption).toBeNull();
  });

  it("accepts BANNER kind and trims captions", () => {
    const parsed = imageUploadMetaSchema.parse({ kind: "BANNER", caption: "  hi  " });
    expect(parsed.kind).toBe("BANNER");
    expect(parsed.caption).toBe("hi");
  });

  it("coerces empty-string caption to null", () => {
    expect(imageUploadMetaSchema.parse({ caption: "" }).caption).toBeNull();
  });

  it("rejects captions over the length cap", () => {
    const long = "x".repeat(MAX_CAPTION_LENGTH + 1);
    expect(() => imageUploadMetaSchema.parse({ caption: long })).toThrow();
  });

  it("rejects unknown kinds", () => {
    expect(() => imageUploadMetaSchema.parse({ kind: "HERO" })).toThrow();
  });
});

describe("imagePatchSchema", () => {
  it("accepts a partial patch (sortOrder only)", () => {
    expect(imagePatchSchema.parse({ sortOrder: 3 }).sortOrder).toBe(3);
  });

  it("accepts moderation status", () => {
    expect(imagePatchSchema.parse({ status: "APPROVED" }).status).toBe("APPROVED");
  });

  it("rejects negative sortOrder", () => {
    expect(() => imagePatchSchema.parse({ sortOrder: -1 })).toThrow();
  });

  it("rejects invalid status", () => {
    expect(() => imagePatchSchema.parse({ status: "MAYBE" })).toThrow();
  });

  it("leaves an omitted caption undefined (status-only patch)", () => {
    const parsed = imagePatchSchema.parse({ status: "APPROVED" });
    expect(parsed).toStrictEqual({ status: "APPROVED" });
    expect("caption" in parsed).toBe(false);
  });

  it("leaves an omitted caption undefined (sortOrder-only patch)", () => {
    expect(imagePatchSchema.parse({ sortOrder: 2 })).toStrictEqual({ sortOrder: 2 });
  });

  it("explicit null caption clears it", () => {
    expect(imagePatchSchema.parse({ caption: null }).caption).toBeNull();
  });

  it("empty / whitespace-only caption clears it", () => {
    expect(imagePatchSchema.parse({ caption: "" }).caption).toBeNull();
    expect(imagePatchSchema.parse({ caption: "   " }).caption).toBeNull();
  });

  it("trims a provided caption", () => {
    expect(imagePatchSchema.parse({ caption: "  Round 1  " }).caption).toBe("Round 1");
  });

  it("rejects captions over the length cap", () => {
    const long = "x".repeat(MAX_CAPTION_LENGTH + 1);
    expect(() => imagePatchSchema.parse({ caption: long })).toThrow();
  });
});

describe("sniffImageMime", () => {
  it("detects JPEG magic bytes", () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(sniffImageMime(jpeg)).toBe("image/jpeg");
  });

  it("detects PNG magic bytes", () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    expect(sniffImageMime(png)).toBe("image/png");
  });

  it("detects WebP magic bytes", () => {
    const webp = new Uint8Array([
      0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50,
    ]);
    expect(sniffImageMime(webp)).toBe("image/webp");
  });

  it("rejects non-image / too-short buffers", () => {
    expect(sniffImageMime(new Uint8Array([0x25, 0x50, 0x44, 0x46]))).toBeNull(); // %PDF
    expect(sniffImageMime(new Uint8Array([0xff, 0xd8]))).toBeNull();
  });
});
