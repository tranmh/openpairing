import { beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { CACHE_MS, MAX_MANIFEST_BYTES, clearManifestCache, readDownloadManifest } from "../read";
import { sampleManifest } from "./fixtures";

beforeEach(() => clearManifestCache());

const env = (dir: string) => ({ OFFLINE_DOWNLOADS_DIR: dir });

describe("readDownloadManifest", () => {
  it("is not configured without OFFLINE_DOWNLOADS_DIR (development, fresh install)", async () => {
    expect(await readDownloadManifest({ env: {} })).toEqual({ state: "unavailable", reason: "not-configured" });
    expect(await readDownloadManifest({ env: { OFFLINE_DOWNLOADS_DIR: " " } })).toEqual({ state: "unavailable", reason: "not-configured" });
  });

  it("reads manifest.json of the directory from disk", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "dl-manifest-"));
    writeFileSync(path.join(dir, "manifest.json"), JSON.stringify(sampleManifest()));
    expect(await readDownloadManifest({ env: env(dir) })).toEqual({ state: "available", manifest: sampleManifest() });
  });

  it("is missing when the directory or file is not there (never throws)", async () => {
    const dir = path.join(tmpdir(), "dl-manifest-does-not-exist-" + process.pid);
    expect(await readDownloadManifest({ env: env(dir) })).toEqual({ state: "unavailable", reason: "missing" });
  });

  it("is malformed for a broken file, a wrong shape or an oversized file", async () => {
    const cases: Buffer[] = [
      Buffer.from("{ half"),
      Buffer.from(JSON.stringify({ ...sampleManifest(), schema: 9 })),
      Buffer.alloc(MAX_MANIFEST_BYTES + 1, 32),
    ];
    for (const bytes of cases) {
      clearManifestCache();
      expect(await readDownloadManifest({ env: env("/srv"), read: async () => bytes })).toEqual({ state: "unavailable", reason: "malformed" });
    }
  });

  it("caches per directory for CACHE_MS, then reads again", async () => {
    let t = 1_000;
    const read = vi.fn(async () => Buffer.from(JSON.stringify(sampleManifest())));
    const deps = { env: env("/srv/a"), now: () => t, read };
    await readDownloadManifest(deps);
    t += CACHE_MS - 1;
    await readDownloadManifest(deps);
    expect(read).toHaveBeenCalledTimes(1);
    await readDownloadManifest({ ...deps, env: env("/srv/b") });
    expect(read).toHaveBeenCalledTimes(2);
    t += 2;
    await readDownloadManifest(deps);
    expect(read).toHaveBeenCalledTimes(3);
    expect(read).toHaveBeenLastCalledWith(path.join("/srv/a", "manifest.json"));
  });

  it("does not cache an unavailable read: the first release shows on the next request", async () => {
    let present = false;
    const read = vi.fn(async () => {
      if (!present) throw new Error("ENOENT");
      return Buffer.from(JSON.stringify(sampleManifest()));
    });
    const deps = { env: env("/srv/c"), now: () => 5_000, read };
    expect((await readDownloadManifest(deps)).state).toBe("unavailable");
    present = true;
    expect((await readDownloadManifest(deps)).state).toBe("available");
    expect(read).toHaveBeenCalledTimes(2);
  });
});
