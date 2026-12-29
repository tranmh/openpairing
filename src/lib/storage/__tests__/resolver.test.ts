import { describe, it, expect, afterEach } from "vitest";
import { createStorageProvider, imageObjectKeys, tournamentImagePrefix } from "@/lib/storage";

const SAVED = { ...process.env };

afterEach(() => {
  process.env = { ...SAVED };
});

describe("createStorageProvider", () => {
  it("falls back to filesystem when no S3 config is present (auto)", () => {
    delete process.env.STORAGE_DRIVER;
    delete process.env.S3_BUCKET;
    delete process.env.S3_ACCESS_KEY;
    delete process.env.S3_SECRET_KEY;
    expect(createStorageProvider().driver).toBe("filesystem");
  });

  it("selects S3 in auto mode when S3 config is complete", () => {
    process.env.STORAGE_DRIVER = "auto";
    process.env.S3_BUCKET = "b";
    process.env.S3_ACCESS_KEY = "k";
    process.env.S3_SECRET_KEY = "s";
    expect(createStorageProvider().driver).toBe("s3");
  });

  it("throws when STORAGE_DRIVER=s3 but config is incomplete", () => {
    process.env.STORAGE_DRIVER = "s3";
    delete process.env.S3_BUCKET;
    expect(() => createStorageProvider()).toThrow(/S3_BUCKET/);
  });

  it("forces filesystem even when S3 config is present", () => {
    process.env.STORAGE_DRIVER = "filesystem";
    process.env.S3_BUCKET = "b";
    process.env.S3_ACCESS_KEY = "k";
    process.env.S3_SECRET_KEY = "s";
    expect(createStorageProvider().driver).toBe("filesystem");
  });
});

describe("key scheme", () => {
  it("namespaces objects under the tournament prefix", () => {
    const { full, thumb } = imageObjectKeys("t1", "img9");
    expect(full).toBe("tournaments/t1/img9/full.webp");
    expect(thumb).toBe("tournaments/t1/img9/thumb.webp");
    expect(full.startsWith(tournamentImagePrefix("t1"))).toBe(true);
  });
});
