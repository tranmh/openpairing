/**
 * The app archive format of the offline binary (offline/launcher/archive.ts).
 */
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { brotliCompressSync } from "node:zlib";
import {
  archivePathProblem,
  caseCollisions,
  linkTargetProblem,
  packArchive,
  packUncompressed,
  sha256,
  unpackArchive,
  type PackInput,
} from "../launcher/archive";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), "op-archive-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const file = (p: string, text: string, executable = false): PackInput => ({ path: p, data: Buffer.from(text), executable });

describe("archivePathProblem", () => {
  it.each([
    ["", "empty path"],
    ["/etc/passwd", "absolute path"],
    ["C:/x", "absolute path"],
    ["a\\b", "backslash in path"],
    ["a/../b", 'bad segment ".."'],
    ["a//b", 'bad segment ""'],
    ["./a", 'bad segment "."'],
    ["a/con.txt", 'Windows device name "con.txt"'],
    ["a/LPT1", 'Windows device name "LPT1"'],
    ["a/b:c", 'character Windows forbids in "b:c"'],
    ["a/trailing.", 'trailing dot or space in "trailing."'],
  ])("refuses %j", (p, problem) => {
    expect(archivePathProblem(p)).toBe(problem);
  });

  it("accepts ordinary paths, including Next's bracketed route folders", () => {
    expect(archivePathProblem(".next-offline/server/app/(dashboard)/tournaments/[id]/page.js")).toBeNull();
    expect(archivePathProblem("node_modules/@img/sharp-win32-x64/lib/libvips-42.dll")).toBeNull();
  });
});

describe("linkTargetProblem", () => {
  it("allows a relative target inside the archive and refuses one that leaves it", () => {
    expect(linkTargetProblem(".next-offline/node_modules/pg-1", "../../node_modules/pg")).toBeNull();
    expect(linkTargetProblem("a/link", "../../outside")).toBe("link target leaves the archive");
    expect(linkTargetProblem("a/link", "/abs")).toBe("link target must be relative POSIX");
  });
});

describe("packUncompressed", () => {
  it("gives the same bytes whatever the input order", () => {
    const a = packUncompressed([file("b", "2"), file("a", "1"), file("c/d", "3")]);
    const b = packUncompressed([file("c/d", "3"), file("a", "1"), file("b", "2")]);
    expect(sha256(a)).toBe(sha256(b));
  });

  it("refuses duplicates, unsafe paths and case collisions", () => {
    expect(() => packUncompressed([file("a", "1"), file("a", "2")])).toThrow(/duplicate a/);
    expect(() => packUncompressed([file("../a", "1")])).toThrow(/bad segment/);
    expect(() => packUncompressed([file("Readme", "1"), file("README", "2")])).toThrow(/differing only by case/);
    expect(caseCollisions(["x/A", "x/a", "y"])).toEqual([["x/A", "x/a"]]);
  });
});

describe("packArchive / unpackArchive", () => {
  it("round-trips files, the executable bit, empty files and directory links", async () => {
    const inputs: PackInput[] = [
      file("server.js", "console.log(1)"),
      file("engines/bbpPairings", "#!bin", true),
      file("empty.txt", ""),
      file("node_modules/pg/index.js", "module.exports = 1"),
      { path: ".next-offline/node_modules/pg-0123", data: Buffer.alloc(0), link: "../../node_modules/pg" },
      file("deep/ä ö/ü.json", "{}"),
    ];
    const archive = await packArchive(inputs, 5);
    const out = path.join(dir, "out");
    const mtime = new Date("2026-01-02T03:04:05Z");
    mkdirSync(out);
    const result = await unpackArchive(archive, out, { mtime, platform: process.platform === "win32" ? "win32" : "linux" });
    expect(result.files).toBe(6);
    expect(readFileSync(path.join(out, "server.js"), "utf8")).toBe("console.log(1)");
    expect(readFileSync(path.join(out, "deep/ä ö/ü.json"), "utf8")).toBe("{}");
    expect(statSync(path.join(out, "empty.txt")).size).toBe(0);
    if (process.platform !== "win32") {
      expect(statSync(path.join(out, "engines/bbpPairings")).mode & 0o111).not.toBe(0);
      expect(statSync(path.join(out, "server.js")).mode & 0o111).toBe(0);
      expect(lstatSync(path.join(out, ".next-offline/node_modules/pg-0123")).isSymbolicLink()).toBe(true);
      expect(readlinkSync(path.join(out, ".next-offline/node_modules/pg-0123"))).toBe("../../node_modules/pg");
      expect(readFileSync(path.join(out, ".next-offline/node_modules/pg-0123/index.js"), "utf8")).toBe("module.exports = 1");
    }
    // One modification time for every file (the JaVaFo daemon's staleness check compares them).
    for (const f of ["server.js", "engines/bbpPairings", "empty.txt", "deep/ä ö/ü.json"]) {
      expect(statSync(path.join(out, f)).mtime.toISOString()).toBe(mtime.toISOString());
    }
  });

  it("is reproducible: the same files give the same archive hash", async () => {
    const inputs = [file("a", "x".repeat(10_000)), file("b/c", "y")];
    expect(sha256(await packArchive(inputs, 5))).toBe(sha256(await packArchive([...inputs].reverse(), 5)));
  });

  it("refuses a truncated archive, trailing bytes and a bad magic", async () => {
    const raw = packUncompressed([file("a", "hello world")]);
    mkdirSync(path.join(dir, "x1"));
    await expect(unpackArchive(brotliCompressSync(raw.subarray(0, raw.length - 3)), path.join(dir, "x1"))).rejects.toThrow(/truncated/);
    mkdirSync(path.join(dir, "x2"));
    await expect(unpackArchive(brotliCompressSync(Buffer.concat([raw, Buffer.from("x")])), path.join(dir, "x2"))).rejects.toThrow(/trailing bytes/);
    const bad = Buffer.from(raw);
    bad.write("NOTMAGIC", 0, "ascii");
    mkdirSync(path.join(dir, "x3"));
    await expect(unpackArchive(brotliCompressSync(bad), path.join(dir, "x3"))).rejects.toThrow(/bad magic/);
  });

  it("never writes outside the target, whatever the index says", async () => {
    const index = Buffer.from(JSON.stringify({ files: [{ p: "../escape", s: 1 }] }));
    const head = Buffer.alloc(12);
    head.write("OPARCH01", 0, "ascii");
    head.writeUInt32BE(index.length, 8);
    const hostile = brotliCompressSync(Buffer.concat([head, index, Buffer.from("x")]));
    const target = path.join(dir, "t");
    mkdirSync(target);
    await expect(unpackArchive(hostile, target)).rejects.toThrow(/bad segment/);
    expect(existsSync(path.join(dir, "escape"))).toBe(false);
  });
});
