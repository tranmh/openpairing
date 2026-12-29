/**
 * Phase 5 C: below the free-space threshold every request that may write is
 * refused before a handler runs; reads, sign-in and the writes that free
 * space pass; the threshold comes from OPENPAIRING_MIN_FREE_MB (tests) or is
 * 100 MB; `freeBytes` reads the real disk.
 */
import os from "node:os";
import { describe, expect, it } from "vitest";
import { DISK_FULL_PATH, freeBytes, MIN_FREE_BYTES, minFreeBytes, refuseForDisk, resetDiskCache } from "../disk-guard";

const MB = 1_048_576;

describe("refuseForDisk", () => {
  it("refuses writes below the threshold, never reads", () => {
    for (const m of ["POST", "PUT", "PATCH", "DELETE"]) expect(refuseForDisk(m, "/api/tournaments/t1/rounds", 50 * MB, MIN_FREE_BYTES), m).toBe(true);
    for (const m of ["GET", "HEAD", "OPTIONS"]) expect(refuseForDisk(m, "/api/tournaments/t1/rounds", 0, MIN_FREE_BYTES), m).toBe(false);
    expect(refuseForDisk("POST", "/tournaments/t1", 50 * MB, MIN_FREE_BYTES)).toBe(true); // a page's server action too
  });
  it("enough space, or an unreadable disk: nothing refused", () => {
    expect(refuseForDisk("POST", "/api/x", 101 * MB, MIN_FREE_BYTES)).toBe(false);
    expect(refuseForDisk("POST", "/api/x", null, MIN_FREE_BYTES)).toBe(false);
  });
  it("sign-in, removing demo data, cancelling a restore and the refusal itself pass", () => {
    expect(refuseForDisk("POST", "/api/auth/callback/credentials", 0, MIN_FREE_BYTES)).toBe(false);
    expect(refuseForDisk("DELETE", "/api/offline/demo-data", 0, MIN_FREE_BYTES)).toBe(false);
    expect(refuseForDisk("POST", "/api/offline/demo-data", 0, MIN_FREE_BYTES)).toBe(true);
    expect(refuseForDisk("DELETE", "/api/offline/local/backups", 0, MIN_FREE_BYTES)).toBe(false);
    expect(refuseForDisk("POST", "/api/offline/local/backups", 0, MIN_FREE_BYTES)).toBe(true);
    expect(refuseForDisk("POST", DISK_FULL_PATH, 0, MIN_FREE_BYTES)).toBe(false);
  });
});

describe("threshold and reading", () => {
  it("OPENPAIRING_MIN_FREE_MB overrides the 100 MB default", () => {
    expect(minFreeBytes({})).toBe(100 * MB);
    expect(minFreeBytes({ OPENPAIRING_MIN_FREE_MB: "5000" })).toBe(5000 * MB);
    expect(minFreeBytes({ OPENPAIRING_MIN_FREE_MB: "nonsense" })).toBe(100 * MB);
  });
  it("reads the real free space; null for a path that does not exist", () => {
    resetDiskCache();
    expect(freeBytes(os.tmpdir())).toBeGreaterThan(0);
    resetDiskCache();
    expect(freeBytes("/no/such/dir/at/all")).toBeNull();
  });
});
