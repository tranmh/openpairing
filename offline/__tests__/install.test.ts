/**
 * Unpacking the app once per version (offline/launcher/install.ts).
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { packArchive, sha256 } from "../launcher/archive";
import {
  ArchiveCorruptError,
  countFiles,
  ensureAppInstalled,
  INSTALL_MARKER,
  installIsComplete,
  partialOwnerPid,
  removeObsoleteApps,
  type EmbeddedManifest,
} from "../launcher/install";

let home: string;
const lines: string[] = [];
const deps = (alive: (pid: number) => boolean = () => false) => ({ isAlive: alive, log: (l: string) => void lines.push(l) });

beforeEach(() => {
  home = mkdtempSync(path.join(os.tmpdir(), "op-install-"));
  lines.length = 0;
});
afterEach(() => rmSync(home, { recursive: true, force: true }));

async function fixture(version = "1.0.0-abc") {
  const common = await packArchive(
    [
      { path: "server.js", data: Buffer.from("// server") },
      { path: "node_modules/pg/index.js", data: Buffer.from("1") },
      { path: ".next-offline/node_modules/pg-1", data: Buffer.alloc(0), link: "../../node_modules/pg" },
    ],
    5,
  );
  const platform = await packArchive([{ path: "engines/bbpPairings", data: Buffer.from("bin"), executable: true }], 5);
  const manifest: EmbeddedManifest = {
    version,
    commit: "abc",
    target: "linux-x64",
    archives: [
      { name: "common", sha256: sha256(common), size: common.length, files: 3 },
      { name: "platform", sha256: sha256(platform), size: platform.length, files: 1 },
    ],
  };
  return { manifest, archives: new Map<string, Uint8Array>([["common", common], ["platform", platform]]) };
}

describe("ensureAppInstalled", () => {
  it("unpacks the first time, verifies, and is a no-op afterwards", async () => {
    const { manifest, archives } = await fixture();
    const first = await ensureAppInstalled(home, manifest, archives, deps());
    expect(first).toMatchObject({ unpacked: true, files: 4 });
    const appDir = path.join(home, "app-1.0.0-abc");
    expect(readFileSync(path.join(appDir, "server.js"), "utf8")).toBe("// server");
    expect(installIsComplete(appDir, manifest)).toBe(true);
    expect(countFiles(appDir)).toBe(4);
    expect(readdirSync(home)).toEqual(["app-1.0.0-abc"]);
    const second = await ensureAppInstalled(home, manifest, archives, deps());
    expect(second.unpacked).toBe(false);
  });

  it("refuses an archive that does not match the manifest, unpacking nothing", async () => {
    const { manifest, archives } = await fixture();
    const damaged = Buffer.from(archives.get("common") as Uint8Array);
    damaged[damaged.length - 1] ^= 0xff;
    archives.set("common", damaged);
    await expect(ensureAppInstalled(home, manifest, archives, deps())).rejects.toThrow(ArchiveCorruptError);
    expect(readdirSync(home)).toEqual([]);
  });

  it("refuses a manifest whose file count the archive does not have, leaving nothing half-done", async () => {
    const { manifest, archives } = await fixture();
    manifest.archives[1].files = 2;
    await expect(ensureAppInstalled(home, manifest, archives, deps())).rejects.toThrow(/holds 1 files, the manifest says 2/);
    expect(readdirSync(home)).toEqual([]);
  });

  it("redoes a killed first run: a dead .partial directory is removed, no app directory existed", async () => {
    const { manifest, archives } = await fixture();
    const partial = path.join(home, "app-1.0.0-abc.partial-999999-deadbeef");
    mkdirSync(partial, { recursive: true });
    writeFileSync(path.join(partial, "server.js"), "half");
    const r = await ensureAppInstalled(home, manifest, archives, deps(() => false));
    expect(r.unpacked).toBe(true);
    expect(existsSync(partial)).toBe(false);
  });

  it("keeps a .partial directory whose process still runs (another data directory unpacking)", async () => {
    const { manifest, archives } = await fixture();
    const partial = path.join(home, "app-1.0.0-abc.partial-4242-cafe");
    mkdirSync(partial);
    await ensureAppInstalled(home, manifest, archives, deps((pid) => pid === 4242));
    expect(existsSync(partial)).toBe(true);
  });

  it("redoes an app directory without a matching marker (damaged by hand)", async () => {
    const { manifest, archives } = await fixture();
    await ensureAppInstalled(home, manifest, archives, deps());
    const appDir = path.join(home, "app-1.0.0-abc");
    rmSync(path.join(appDir, INSTALL_MARKER));
    rmSync(path.join(appDir, "server.js"));
    const r = await ensureAppInstalled(home, manifest, archives, deps());
    expect(r.unpacked).toBe(true);
    expect(readFileSync(path.join(appDir, "server.js"), "utf8")).toBe("// server");
    expect(readdirSync(home)).toEqual(["app-1.0.0-abc"]);
  });
});

describe("removeObsoleteApps", () => {
  it("removes older versions and dead leftovers; never the current version, data or logs", async () => {
    for (const d of ["app-0.9.0-old", "app-1.0.0-abc", "app-1.0.0-abc.stale-1", "app-1.0.0-abc.partial-4242-aa", "data", "logs"]) {
      mkdirSync(path.join(home, d, "x"), { recursive: true });
    }
    const removed = removeObsoleteApps(home, "1.0.0-abc", deps((pid) => pid === 4242));
    expect(removed).toEqual(["app-0.9.0-old", "app-1.0.0-abc.stale-1"]);
    expect(readdirSync(home).sort()).toEqual(["app-1.0.0-abc", "app-1.0.0-abc.partial-4242-aa", "data", "logs"]);
  });

  it("keeps the directories of a version another running launcher uses (finding 27)", async () => {
    for (const d of ["app-0.8.0-older", "app-0.9.0-old", "app-0.9.0-old.partial-1-aa", "app-1.0.0-abc"]) mkdirSync(path.join(home, d, "x"), { recursive: true });
    const removed = removeObsoleteApps(home, "1.0.0-abc", { ...deps(), inUse: new Set(["0.9.0-old", "1.0.0-abc"]) });
    expect(removed).toEqual(["app-0.8.0-older"]);
    expect(readdirSync(home).sort()).toEqual(["app-0.9.0-old", "app-0.9.0-old.partial-1-aa", "app-1.0.0-abc"]);
  });

  it("reports unpack progress, entry by entry, up to the total", async () => {
    const { manifest, archives } = await fixture();
    const seen: [number, number][] = [];
    await ensureAppInstalled(home, manifest, archives, { ...deps(), onProgress: (d, t) => void seen.push([d, t]), concurrency: 2 });
    expect(seen[0]).toEqual([0, 4]);
    expect(seen.at(-1)).toEqual([4, 4]);
    expect(seen.map(([d]) => d)).toEqual([...seen.map(([d]) => d)].sort((a, b) => a - b));
  });

  it("reads the owner pid of a partial directory", () => {
    expect(partialOwnerPid("app-1.partial-123-abcd")).toBe(123);
    expect(partialOwnerPid("app-1.stale-abcd")).toBeNull();
  });
});
