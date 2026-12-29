import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { FilesystemStorageProvider } from "@/lib/storage/fs-provider";

let root: string;

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "op2-storage-"));
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

describe("FilesystemStorageProvider", () => {
  it("round-trips an object with its content type", async () => {
    const store = new FilesystemStorageProvider(root);
    const body = Buffer.from([1, 2, 3, 4]);
    await store.put("tournaments/t1/i1/full.webp", body, "image/webp");

    const got = await store.get("tournaments/t1/i1/full.webp");
    expect(got).not.toBeNull();
    expect(got!.contentType).toBe("image/webp");
    expect(Buffer.compare(got!.body, body)).toBe(0);
  });

  it("returns null for a missing key", async () => {
    const store = new FilesystemStorageProvider(root);
    expect(await store.get("nope/missing.webp")).toBeNull();
    expect(await store.exists("nope/missing.webp")).toBe(false);
  });

  it("deletes a single object and its meta sidecar", async () => {
    const store = new FilesystemStorageProvider(root);
    await store.put("a/b.webp", Buffer.from("x"), "image/webp");
    expect(await store.exists("a/b.webp")).toBe(true);
    await store.delete("a/b.webp");
    expect(await store.exists("a/b.webp")).toBe(false);
    await expect(fs.access(path.join(root, "a/b.webp.meta"))).rejects.toBeTruthy();
  });

  it("deletes every object under a prefix", async () => {
    const store = new FilesystemStorageProvider(root);
    await store.put("tournaments/t1/i1/full.webp", Buffer.from("1"), "image/webp");
    await store.put("tournaments/t1/i2/thumb.webp", Buffer.from("2"), "image/webp");
    await store.put("tournaments/t2/i9/full.webp", Buffer.from("9"), "image/webp");

    await store.deletePrefix("tournaments/t1/");

    expect(await store.exists("tournaments/t1/i1/full.webp")).toBe(false);
    expect(await store.exists("tournaments/t1/i2/thumb.webp")).toBe(false);
    expect(await store.exists("tournaments/t2/i9/full.webp")).toBe(true);
  });

  it("rejects path-traversal keys", async () => {
    const store = new FilesystemStorageProvider(root);
    await expect(
      store.put("../escape.webp", Buffer.from("x"), "image/webp"),
    ).rejects.toThrow(/traversal/);
  });

  it("rejects an absolute-path key that would otherwise override the root entirely", async () => {
    // path.resolve(root, key) discards `root` outright when `key` is itself
    // absolute — Node's documented behavior. The resolve() guard must still
    // catch this (checking the FINAL resolved path against root), not just
    // reject literal "..".
    const store = new FilesystemStorageProvider(root);
    await expect(
      store.put("/etc/passwd", Buffer.from("x"), "image/webp"),
    ).rejects.toThrow(/traversal/);
  });

  it("rejects a key that traverses out and back via a nested '..' (not just a leading one)", async () => {
    const store = new FilesystemStorageProvider(root);
    await expect(
      store.put("a/../../etc/passwd", Buffer.from("x"), "image/webp"),
    ).rejects.toThrow(/traversal/);
  });

  it("is not fooled by a sibling directory that merely shares the root as a string prefix", async () => {
    // Mutation-probe guard: `target.startsWith(this.root)` (without the
    // trailing path separator) would wrongly ACCEPT a sibling directory like
    // `<root>-evil` because the plain string "starts with" the root. The
    // real check appends `path.sep` before comparing.
    const evilSibling = `${root}-evil`;
    const store = new FilesystemStorageProvider(root);
    await expect(
      store.put(`${evilSibling}/x.webp`, Buffer.from("x"), "image/webp"),
    ).rejects.toThrow(/traversal/);
  });
});
