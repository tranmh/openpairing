/**
 * Downloads for the offline binary's build into the build cache, checked
 * against their pins (`pins.ts`). A cached file is used only if it still
 * matches; a download is written under a temporary name and renamed after
 * the check, so the cache never holds an unchecked file.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Download } from "./pins";

export function sha256Hex(data: Uint8Array): string {
  return createHash("sha256").update(data).digest("hex");
}

/** npm's `sha512-<base64>` integrity of `data`. */
export function npmIntegrity(data: Uint8Array): string {
  return `sha512-${createHash("sha512").update(data).digest("base64")}`;
}

/** Why `data` does not match the pin of `d`, or null. */
export function pinMismatch(d: Download, data: Uint8Array): string | null {
  if (d.sha256) {
    const actual = sha256Hex(data);
    return actual === d.sha256 ? null : `SHA-256 ${actual}, pinned ${d.sha256}`;
  }
  if (d.integrity) {
    const actual = npmIntegrity(data);
    return actual === d.integrity ? null : `integrity ${actual}, pinned ${d.integrity}`;
  }
  return "no pin";
}

/** The checked file of `d` in `cacheDir` (downloaded when missing or not matching). */
export async function ensureDownload(d: Download, cacheDir: string, log: (line: string) => void = console.log): Promise<string> {
  mkdirSync(cacheDir, { recursive: true });
  const file = path.join(cacheDir, d.file);
  if (existsSync(file) && pinMismatch(d, readFileSync(file)) === null) return file;
  log(`[build-offline] downloading ${d.url}`);
  const res = await fetch(d.url, { redirect: "follow" });
  if (!res.ok) throw new Error(`${d.url}: HTTP ${res.status}`);
  const data = Buffer.from(await res.arrayBuffer());
  const problem = pinMismatch(d, data);
  if (problem) throw new Error(`${d.url}: ${problem}`);
  const part = `${file}.part`;
  writeFileSync(part, data);
  rmSync(file, { force: true });
  renameSync(part, file);
  return file;
}

/** The hash a `SHASUMS256.txt` lists for `name`, or null. */
export function shasumFor(shasums: string, name: string): string | null {
  for (const line of shasums.split("\n")) {
    const m = /^([0-9a-f]{64})\s+(\S+)$/.exec(line.trim());
    if (m && m[2] === name) return m[1];
  }
  return null;
}
