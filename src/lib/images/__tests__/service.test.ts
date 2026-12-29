import { describe, test, expect, vi, beforeEach, afterEach } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";

// Real filesystem storage rooted at a temp dir for each run.
let root: string;
process.env.STORAGE_DRIVER = "filesystem";

const { tournamentImage } = vi.hoisted(() => ({
  tournamentImage: {
    count: vi.fn(),
    findFirst: vi.fn(),
    findMany: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  },
}));
vi.mock("@/lib/db", () => ({ db: { tournamentImage } }));

import {
  createTournamentImage,
  GalleryFullError,
  cleanCaption,
  serializeImage,
  serializePublicImage,
} from "@/lib/images/service";
import { imageObjectKeys, createStorageProvider } from "@/lib/storage";
import type { TournamentImage } from "@/generated/prisma/client";

async function jpeg(): Promise<Buffer> {
  return sharp({ create: { width: 64, height: 48, channels: 3, background: { r: 10, g: 20, b: 30 } } })
    .jpeg()
    .toBuffer();
}

beforeEach(async () => {
  vi.clearAllMocks();
  root = await fs.mkdtemp(path.join(os.tmpdir(), "op2-svc-"));
  process.env.STORAGE_DIR = root;
  // Reset the storage singleton so it picks up the new temp dir.
  (globalThis as unknown as { storageProvider?: unknown }).storageProvider = createStorageProvider();
  tournamentImage.count.mockResolvedValue(0);
  tournamentImage.findFirst.mockResolvedValue(null);
  tournamentImage.findMany.mockResolvedValue([]);
  tournamentImage.create.mockResolvedValue({ id: "img1", tournamentId: "t1", kind: "GALLERY", status: "APPROVED" });
  tournamentImage.update.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
    id: "img1",
    tournamentId: "t1",
    kind: "GALLERY",
    status: "APPROVED",
    ...data,
  }));
  tournamentImage.delete.mockResolvedValue({});
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

describe("createTournamentImage", () => {
  test("writes full + thumb objects and stamps the keys back onto the row", async () => {
    await createTournamentImage({
      tournamentId: "t1",
      buffer: await jpeg(),
      kind: "GALLERY",
      status: "APPROVED",
    });

    const keys = imageObjectKeys("t1", "img1");
    expect(await fs.access(path.join(root, keys.full)).then(() => true)).toBe(true);
    expect(await fs.access(path.join(root, keys.thumb)).then(() => true)).toBe(true);

    const updateData = tournamentImage.update.mock.calls[0][0].data;
    expect(updateData).toMatchObject({ storageKey: keys.full, thumbKey: keys.thumb });
  });

  test("enforces the approved-gallery cap before processing", async () => {
    tournamentImage.count.mockResolvedValue(20);
    await expect(
      createTournamentImage({ tournamentId: "t1", buffer: await jpeg(), kind: "GALLERY", status: "APPROVED" }),
    ).rejects.toBeInstanceOf(GalleryFullError);
    expect(tournamentImage.create).not.toHaveBeenCalled();
  });

  test("does not apply the cap to PENDING uploads", async () => {
    tournamentImage.count.mockResolvedValue(99);
    await expect(
      createTournamentImage({ tournamentId: "t1", buffer: await jpeg(), kind: "GALLERY", status: "PENDING" }),
    ).resolves.toBeTruthy();
  });

  test("does not apply the cap one below the boundary (19 approved)", async () => {
    tournamentImage.count.mockResolvedValue(19);
    await expect(
      createTournamentImage({ tournamentId: "t1", buffer: await jpeg(), kind: "GALLERY", status: "APPROVED" }),
    ).resolves.toBeTruthy();
  });

  test("rolls back the metadata row when storage.put fails (no dangling record)", async () => {
    const putSpy = vi
      .spyOn((await import("@/lib/storage")).getStorage(), "put")
      .mockRejectedValueOnce(new Error("disk full"));

    await expect(
      createTournamentImage({ tournamentId: "t1", buffer: await jpeg(), kind: "GALLERY", status: "APPROVED" }),
    ).rejects.toThrow("disk full");

    // The row created to mint the storage-key id must be deleted again once
    // the storage write fails, so no dangling TournamentImage row is left
    // pointing at objects that were never written.
    expect(tournamentImage.delete).toHaveBeenCalledWith({ where: { id: "img1" } });
    // The row must never be "finalized" with storage keys after a failure.
    expect(tournamentImage.update).not.toHaveBeenCalled();

    putSpy.mockRestore();
  });

  test("replaces a prior approved banner", async () => {
    tournamentImage.create.mockResolvedValue({ id: "newBanner", tournamentId: "t1", kind: "BANNER", status: "APPROVED" });
    tournamentImage.update.mockResolvedValue({ id: "newBanner", tournamentId: "t1", kind: "BANNER", status: "APPROVED", storageKey: "k", thumbKey: "k" });
    tournamentImage.findMany.mockResolvedValue([
      { id: "oldBanner", tournamentId: "t1", storageKey: "old/full.webp", thumbKey: "old/thumb.webp" },
    ]);

    await createTournamentImage({ tournamentId: "t1", buffer: await jpeg(), kind: "BANNER", status: "APPROVED" });

    expect(tournamentImage.delete).toHaveBeenCalledWith({ where: { id: "oldBanner" } });
  });
});

function fakeImage(overrides: Partial<TournamentImage> = {}): TournamentImage {
  return {
    id: "img1",
    kind: "GALLERY",
    status: "APPROVED",
    storageKey: "t1/img1/full.webp",
    thumbKey: "t1/img1/thumb.webp",
    contentType: "image/webp",
    sizeBytes: 12345,
    width: 800,
    height: 600,
    caption: "A caption",
    sortOrder: 0,
    uploadedByUserId: null,
    uploadedByPlayerId: "player1",
    uploadedByEmail: "player@example.com",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    updatedAt: new Date("2026-01-01T00:00:00.000Z"),
    tournamentId: "t1",
    ...overrides,
  } as TournamentImage;
}

describe("serializeImage (full/admin serializer)", () => {
  test("includes uploadedByEmail for moderation views", () => {
    const image = fakeImage({ uploadedByEmail: "player@example.com" });
    const result = serializeImage(image);
    expect(result.uploadedByEmail).toBe("player@example.com");
  });
});

describe("serializePublicImage (public serializer)", () => {
  test("omits uploadedByEmail even when the row has one set", () => {
    const image = fakeImage({ uploadedByEmail: "player@example.com" });
    const result = serializePublicImage(image);
    expect(result).not.toHaveProperty("uploadedByEmail");
    expect(JSON.stringify(result)).not.toContain("player@example.com");
  });

  test("still exposes the fields the public gallery/banner UI needs", () => {
    const image = fakeImage();
    const result = serializePublicImage(image);
    expect(result).toMatchObject({
      id: "img1",
      kind: "GALLERY",
      status: "APPROVED",
      caption: "A caption",
      sortOrder: 0,
      width: 800,
      height: 600,
      sizeBytes: 12345,
      createdAt: "2026-01-01T00:00:00.000Z",
      fullUrl: "/api/tournaments/t1/images/img1/file?variant=full",
      thumbUrl: "/api/tournaments/t1/images/img1/file?variant=thumb",
    });
  });

  test("never leaks uploadedByEmail even for a null value (shape stays private-field-free)", () => {
    const image = fakeImage({ uploadedByEmail: null });
    const result = serializePublicImage(image);
    expect(result).not.toHaveProperty("uploadedByEmail");
  });
});

describe("cleanCaption", () => {
  test("strips markup and trims", () => {
    expect(cleanCaption("<b>hi</b> there")).toBe("hi there");
  });
  test("empty → null", () => {
    expect(cleanCaption("   ")).toBeNull();
    expect(cleanCaption(null)).toBeNull();
    expect(cleanCaption(undefined)).toBeNull();
  });
  test("clamps to MAX_CAPTION_LENGTH (200) without truncating shorter captions", () => {
    const short = "a".repeat(200);
    expect(cleanCaption(short)).toBe(short);
    expect(cleanCaption(short)?.length).toBe(200);

    const long = "b".repeat(250);
    const result = cleanCaption(long);
    expect(result?.length).toBe(200);
    expect(result).toBe("b".repeat(200));
  });
  test("strips markup down to an empty string then clamps to null, not a truncated empty tag soup", () => {
    // A caption that is ALL markup (no text content) must resolve to null,
    // not an empty string sliced to length 0 (both read as "no caption" to
    // callers, but null is the documented contract for "no caption").
    expect(cleanCaption("<script>x</script>")).toBeNull();
  });
});
