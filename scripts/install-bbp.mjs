#!/usr/bin/env node

import { existsSync, mkdirSync, chmodSync, rmSync, renameSync, mkdtempSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { execSync, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { platform, arch, tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

const VERSION = "v6.0.0";
const ROOT = join(fileURLToPath(import.meta.url), "..", "..");
const BIN_DIR = join(ROOT, "bin");

const ASSETS = {
  "win32-x64": `bbpPairings-${VERSION}-x86_64-pc-windows.zip`,
  "win32-ia32": `bbpPairings-${VERSION}-i686-pc-windows.zip`,
  "linux-x64": `bbpPairings-${VERSION}-x86_64-pc-linux.tar.gz`,
  "linux-ia32": `bbpPairings-${VERSION}-i386-pc-linux.tar.gz`,
};

const BASE_URL = `https://github.com/BieremaBoyzProgramming/bbpPairings/releases/download/${VERSION}`;

/**
 * The offline binary's build (docs/plans/offline-single-binary.md, Phase 2):
 * `--target linux-x64|win-x64 --out <dir>` fetches that target's asset of the
 * same release into <dir> (the build cache, never bin/), checked against the
 * SHA-256 pinned here (upstream publishes none: these are the hashes of the
 * v6.0.0 assets, downloaded 2026-12-16), and extracts the binary and its two
 * licence files. Without arguments: the developer install into bin/ below,
 * unchanged.
 */
const OFFLINE_TARGETS = {
  "linux-x64": {
    asset: ASSETS["linux-x64"],
    sha256: "bffd2d5a4dc9d86eb3d9886339e8ca446d88683f77559f0889ea0d2040e7d827",
    binary: "bbpPairings",
  },
  "win-x64": {
    asset: ASSETS["win32-x64"],
    sha256: "d2bfc61cbd291a5458f18adccb43b19b6f1be40a9c0cc86a5142b605298dc0d7",
    binary: "bbpPairings.exe",
  },
};
const LICENCE_FILES = ["LICENSE.txt", "Apache-2.0.txt"];

async function installForTarget(target, outDir) {
  const spec = OFFLINE_TARGETS[target];
  if (!spec) throw new Error(`--target must be one of ${Object.keys(OFFLINE_TARGETS).join(", ")}`);
  const binaryPath = join(outDir, spec.binary);
  if ([binaryPath, ...LICENCE_FILES.map((f) => join(outDir, f))].every((f) => existsSync(f))) {
    console.log(`bbpPairings ${VERSION} (${target}) already in ${outDir}`);
    return;
  }
  const response = await fetch(`${BASE_URL}/${spec.asset}`, { redirect: "follow" });
  if (!response.ok) throw new Error(`Download failed: ${response.status} ${response.statusText}`);
  const buffer = Buffer.from(await response.arrayBuffer());
  const actual = createHash("sha256").update(buffer).digest("hex");
  if (actual !== spec.sha256) throw new Error(`${spec.asset}: SHA-256 ${actual}, pinned ${spec.sha256}`);
  // Unpacked next to the output (same file system: the files are renamed into place).
  mkdirSync(outDir, { recursive: true });
  const work = mkdtempSync(join(outDir, ".work-"));
  try {
    const archivePath = join(work, spec.asset);
    await writeFile(archivePath, buffer);
    if (spec.asset.endsWith(".zip")) {
      execFileSync("unzip", ["-q", "-o", archivePath, "-d", work], { stdio: "inherit" });
    } else {
      execFileSync("tar", ["-xzf", archivePath, "-C", work], { stdio: "inherit" });
    }
    const extracted = join(work, `bbpPairings-${VERSION}`);
    // The upstream binary is named bbpPairings.exe on Linux as well.
    renameSync(join(extracted, "bbpPairings.exe"), binaryPath);
    if (!spec.binary.endsWith(".exe")) chmodSync(binaryPath, 0o755);
    for (const f of LICENCE_FILES) renameSync(join(extracted, f), join(outDir, f));
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
  console.log(`bbpPairings ${VERSION} (${target}) installed to ${outDir}`);
}

function optionValue(name) {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const offlineTarget = optionValue("--target");
  if (offlineTarget !== undefined) {
    const outDir = optionValue("--out");
    if (!outDir) throw new Error("--target needs --out <dir>");
    return installForTarget(offlineTarget, outDir);
  }

  const key = `${platform()}-${arch()}`;
  const asset = ASSETS[key];
  if (!asset) {
    console.error(`No bbpPairings binary available for ${key}`);
    console.error(`Supported: ${Object.keys(ASSETS).join(", ")}`);
    process.exit(1);
  }

  const binaryName = platform() === "win32" ? "bbpPairings.exe" : "bbpPairings";
  const binaryPath = join(BIN_DIR, binaryName);

  if (existsSync(binaryPath)) {
    console.log(`bbpPairings already installed at ${binaryPath}`);
    return;
  }

  console.log(`Downloading bbpPairings ${VERSION} for ${key}...`);

  const url = `${BASE_URL}/${asset}`;
  const response = await fetch(url, { redirect: "follow" });
  if (!response.ok) {
    console.error(`Download failed: ${response.status} ${response.statusText}`);
    process.exit(1);
  }

  const archivePath = join(tmpdir(), asset);
  const buffer = Buffer.from(await response.arrayBuffer());
  await writeFile(archivePath, buffer);

  if (!existsSync(BIN_DIR)) {
    mkdirSync(BIN_DIR, { recursive: true });
  }

  console.log("Extracting...");

  if (asset.endsWith(".zip")) {
    execSync(
      `powershell -Command "Expand-Archive -Force '${archivePath}' '${BIN_DIR}'"`,
      { stdio: "inherit" }
    );
  } else {
    execSync(`tar -xzf "${archivePath}" --strip-components=1 -C "${BIN_DIR}"`, { stdio: "inherit" });
  }

  // Clean up archive
  rmSync(archivePath, { force: true });

  // On Linux the upstream binary is named bbpPairings.exe — rename it
  if (platform() !== "win32") {
    const exePath = join(BIN_DIR, "bbpPairings.exe");
    if (!existsSync(binaryPath) && existsSync(exePath)) {
      renameSync(exePath, binaryPath);
    }
    if (existsSync(binaryPath)) {
      chmodSync(binaryPath, 0o755);
    }
  }

  if (!existsSync(binaryPath)) {
    console.error(`Expected binary not found at ${binaryPath}`);
    console.error("Check the extracted contents in bin/ and rename if needed.");
    process.exit(1);
  }

  console.log(`bbpPairings ${VERSION} installed to ${binaryPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
