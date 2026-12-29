/**
 * Packages the offline standalone build into the single-file binaries
 * (docs/plans/offline-single-binary.md, Phase 2):
 *
 *   dist-offline/openpairing-<version>-linux-x64
 *   dist-offline/openpairing-<version>-win-x64.exe
 *   dist-offline/manifest.json      version, commit, per file name / size / SHA-256, build date
 *
 * Steps: the pinned downloads (`pins.ts`, checked) → the JaVaFo daemon class
 * and the two Java runtimes (Linux jlink; Windows from the Windows JDK's
 * jmods) → the app archives, built once: `common` (the same bytes for both
 * targets) and one `platform` archive per target (`archive-content.ts`,
 * format `offline/launcher/archive.ts`) → the launcher bundled by esbuild →
 * per target a Node single-executable blob (Node's `--experimental-sea-config`,
 * run by the pinned Linux Node; no snapshot, no code cache, so the blob is
 * the same for both targets' runtimes) injected with postject into that
 * target's official Node runtime (the Windows one without its signature and
 * with OpenPairing's own version resource first, finding 84) → the signing step (`OPENPAIRING_SIGN_COMMAND`, optional; without
 * it the files are unsigned; `scripts/offline/sign.sh` is the default of
 * `scripts/deploy.sh`). The signing command may leave a detached signature
 * `<file>.sig` and the public certificate `openpairing-codesign.crt` beside
 * the file: both are recorded in `dist-offline/manifest.json` and shipped
 * with the release (`release-manifest.ts`).
 *
 * Called by `scripts/build-offline.mjs` after `next build`.
 */
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { build as esbuild } from "esbuild";
import { packArchive, sha256, type PackInput } from "../../offline/launcher/archive";
import type { EmbeddedManifest } from "../../offline/launcher/install";
import { avoidableItems, forbiddenEntries, inCommonArchive, sizeByTopLevel, type SizedEntry } from "./archive-content";
import { ensureDownload, shasumFor } from "./fetch";
import { openPairingVersionResource, readVersionStrings, setVersionResource, stripAuthenticode } from "./pe";
import {
  JAVAFO_JAR_SHA256,
  JRE_MODULES,
  NODE,
  NODE_SHASUMS_NAMES,
  NODE_SHASUMS_URL,
  NODE_VERSION,
  SHARP_NATIVE_LINUX_PACKAGES,
  SHARP_NATIVE_WIN,
  TEMURIN,
  TEMURIN_JAVA_VERSION,
  TEMURIN_RELEASE,
  type Target,
} from "./pins";

export const SEA_SENTINEL_FUSE = "NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2";
export const ASSET_MANIFEST = "manifest.json";
export const ASSET_COMMON = "common";
export const ASSET_PLATFORM = "platform";
/** Brotli quality of the archives (11 = smallest, much slower; measured in the plan's Phase 2 result). */
export const ARCHIVE_QUALITY = 9;

export interface PackageOptions {
  root: string;
  standalone: string;
  targets: Target[];
  outDir: string;
  cacheDir: string;
  version: string;
  commit: string;
  log?: (line: string) => void;
}

/** The public certificate a signing command may leave beside the files (`scripts/offline/sign.sh` does). */
export const CERTIFICATE_FILE = "openpairing-codesign.crt";

/** How a file is signed: by no one, with a certificate Windows does not know (self-signed), or by a public CA. */
export type SignatureKind = "none" | "self-signed" | "trusted";

/** A file beside the binaries that ships with the release (detached signature, certificate). */
export interface ExtraFile {
  name: string;
  size: number;
  sha256: string;
}

export interface PackagedFile {
  name: string;
  target: Target;
  size: number;
  sha256: string;
  /**
   * Signed with a certificate Windows trusts — the download page drops its
   * SmartScreen hint then. Only when the signing command ran AND
   * `OPENPAIRING_SIGN_TRUSTED=1` says its certificate comes from a public CA:
   * a self-signed signature does not stop SmartScreen (`signatureState`).
   */
  signed: boolean;
  signature: SignatureKind;
  /** `<file>.sig`, when the signing command wrote one (Linux: ELF has no embedded signature). */
  detachedSignature?: ExtraFile;
}

/**
 * The rule of the manifest's `signed` flag: `signed` = "the SmartScreen hint
 * can go", so a self-signed file stays `signed: false`. Pure.
 */
export function signatureState(commandRan: boolean, env: Readonly<Record<string, string | undefined>>): { signed: boolean; signature: SignatureKind } {
  if (!commandRan) return { signed: false, signature: "none" };
  const trusted = env.OPENPAIRING_SIGN_TRUSTED === "1";
  return { signed: trusted, signature: trusted ? "trusted" : "self-signed" };
}

export interface PackageResult {
  files: PackagedFile[];
  certificate?: ExtraFile;
  archives: Record<string, { sha256: string; size: number; files: number; uncompressed: number }>;
  report: string;
}

function run(cmd: string, args: string[], cwd?: string): void {
  execFileSync(cmd, args, { stdio: ["ignore", "inherit", "inherit"], cwd });
}

/** Every file (and directory link) under `dir`, as POSIX paths relative to `base`. */
function walk(dir: string, base: string, out: { rel: string; abs: string; link?: string }[] = []) {
  for (const name of readdirSync(dir).sort()) {
    const abs = path.join(dir, name);
    const rel = path.relative(base, abs).split(path.sep).join("/");
    const st = lstatSync(abs);
    if (st.isSymbolicLink()) out.push({ rel, abs, link: readlinkSync(abs).split(path.sep).join("/") });
    else if (st.isDirectory()) walk(abs, base, out);
    else if (st.isFile()) out.push({ rel, abs });
  }
  return out;
}

function fileInput(archivePath: string, abs: string): PackInput {
  const st = statSync(abs);
  return { path: archivePath, data: readFileSync(abs), executable: (st.mode & 0o111) !== 0 };
}

/** All files under `dir` as inputs below `prefix`. */
function dirInputs(dir: string, prefix: string): PackInput[] {
  return walk(dir, dir).map((f) =>
    f.link !== undefined ? { path: `${prefix}/${f.rel}`, data: Buffer.alloc(0), link: f.link } : fileInput(`${prefix}/${f.rel}`, f.abs),
  );
}

interface Toolchain {
  linuxNode: string;
  nodeLicense: string;
  runtime: Record<Target, string>;
  jdkLinux: string;
  jmods: Record<Target, string>;
}

/** Downloads and unpacks what the build runs or embeds. */
async function prepareToolchain(opts: PackageOptions): Promise<Toolchain> {
  const dl = path.join(opts.cacheDir, "downloads");
  const work = path.join(opts.cacheDir, "toolchain");
  mkdirSync(work, { recursive: true });
  const log = opts.log ?? console.log;

  // Node: the producer's SHASUMS256 must agree with the pins.
  const shasums = await (await fetch(NODE_SHASUMS_URL)).text().catch(() => "");
  for (const t of opts.targets.includes("linux-x64") ? opts.targets : [...opts.targets, "linux-x64" as Target]) {
    const listed = shasumFor(shasums, NODE_SHASUMS_NAMES[t]);
    if (shasums && listed !== NODE[t].sha256) throw new Error(`Node ${t}: SHASUMS256 lists ${listed}, pinned ${NODE[t].sha256}`);
  }
  const nodeTar = await ensureDownload(NODE["linux-x64"], dl, log);
  const nodeDir = path.join(work, `node-v${NODE_VERSION}-linux-x64`);
  if (!existsSync(path.join(nodeDir, "bin", "node"))) run("tar", ["-xJf", nodeTar, "-C", work, `node-v${NODE_VERSION}-linux-x64/bin/node`, `node-v${NODE_VERSION}-linux-x64/LICENSE`]);
  const runtime = { "linux-x64": path.join(nodeDir, "bin", "node") } as Record<Target, string>;
  if (opts.targets.includes("win-x64")) runtime["win-x64"] = await ensureDownload(NODE["win-x64"], dl, log);

  // Temurin: the Linux JDK runs jlink / javac; each target's jmods build its runtime.
  const jdkTar = await ensureDownload(TEMURIN["linux-x64"], dl, log);
  const jdkLinux = path.join(work, "temurin-linux", TEMURIN_RELEASE);
  if (!existsSync(path.join(jdkLinux, "bin", "jlink"))) {
    mkdirSync(path.dirname(jdkLinux), { recursive: true });
    run("tar", ["-xzf", jdkTar, "-C", path.dirname(jdkLinux)]);
  }
  const jmods = { "linux-x64": path.join(jdkLinux, "jmods") } as Record<Target, string>;
  if (opts.targets.includes("win-x64")) {
    const jdkZip = await ensureDownload(TEMURIN["win-x64"], dl, log);
    const winDir = path.join(work, "temurin-windows");
    if (!existsSync(path.join(winDir, TEMURIN_RELEASE, "jmods", "java.base.jmod"))) {
      rmSync(winDir, { recursive: true, force: true });
      mkdirSync(winDir, { recursive: true });
      run("unzip", ["-q", jdkZip, `${TEMURIN_RELEASE}/jmods/*`, `${TEMURIN_RELEASE}/release`, "-d", winDir]);
    }
    jmods["win-x64"] = path.join(winDir, TEMURIN_RELEASE, "jmods");
    const release = readFileSync(path.join(winDir, TEMURIN_RELEASE, "release"), "utf8");
    if (!release.includes(`JAVA_VERSION="${TEMURIN_JAVA_VERSION}"`)) throw new Error(`Windows JDK is not ${TEMURIN_JAVA_VERSION}: jlink would refuse its jmods`);
  }
  return { linuxNode: runtime["linux-x64"], nodeLicense: path.join(nodeDir, "LICENSE"), runtime, jdkLinux, jmods };
}

/** A jlink runtime with only JaVaFo's modules, for `target`. */
function buildJre(tc: Toolchain, target: Target, cacheDir: string): string {
  const out = path.join(cacheDir, "jre", `${TEMURIN_RELEASE}-${target}`);
  if (existsSync(path.join(out, "release"))) return out;
  rmSync(out, { recursive: true, force: true });
  mkdirSync(path.dirname(out), { recursive: true });
  run(path.join(tc.jdkLinux, "bin", "jlink"), [
    "--module-path",
    tc.jmods[target],
    "--add-modules",
    JRE_MODULES.join(","),
    "--strip-debug",
    "--no-man-pages",
    "--no-header-files",
    "--output",
    out,
  ]);
  return out;
}

/** JaVaFoDaemon.class, compiled by the pinned JDK for the runtime's release. */
function compileDaemon(tc: Toolchain, root: string, cacheDir: string): string {
  const outDir = path.join(cacheDir, "javafo-daemon");
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  run(path.join(tc.jdkLinux, "bin", "javac"), ["--release", "21", "-encoding", "UTF-8", "-d", outDir, path.join(root, "src/lib/pairing/JaVaFoDaemon.java")]);
  return path.join(outDir, "JaVaFoDaemon.class");
}

export function thirdPartyText(version: string): string {
  return `OpenPairing ${version} (offline) — third-party software

OpenPairing is licensed under the GNU Affero General Public License v3
(LICENSE in this directory's parent). Source code: https://github.com/tranmh/openpairing

This program contains:

- Node.js ${NODE_VERSION} (the runtime of this executable): MIT and others —
  licenses/node/LICENSE. https://nodejs.org
- bbpPairings v6.0.0 (Swiss pairing engine), Jeremy Bierema: Apache License 2.0 —
  licenses/bbpPairings/. https://github.com/BieremaBoyzProgramming/bbpPairings
- JaVaFo — rrweb.org/javafo
  (Swiss pairing engine, FIDE endorsed, Roberto Ricca; free of charge under its
  author's terms, https://www.rrweb.org/javafo/JaVaFo.htm): engines/javafo.jar,
  which contains the One-JAR licence (doc/one-jar-license.txt).
- Eclipse Temurin ${TEMURIN_JAVA_VERSION} Java runtime (trimmed with jlink): GPL v2 with
  the Classpath Exception — jre/legal/. https://adoptium.net
- sharp / libvips (image processing): Apache 2.0 / LGPL 3.0 — the licence files
  in node_modules/sharp and node_modules/@img/*.
- The npm packages under node_modules/: each package's licence file in its
  directory.
`;
}

interface ArchiveBuild {
  data: Buffer;
  sha256: string;
  files: number;
  uncompressed: number;
  entries: SizedEntry[];
}

async function buildArchive(inputs: PackInput[]): Promise<ArchiveBuild> {
  const data = await packArchive(inputs, ARCHIVE_QUALITY);
  return {
    data,
    sha256: sha256(data),
    files: inputs.length,
    uncompressed: inputs.reduce((n, i) => n + i.data.length, 0),
    entries: inputs.map((i) => ({ path: i.path, size: i.data.length })),
  };
}

function commonInputs(opts: PackageOptions, daemonClass: string, nodeLicense: string): PackInput[] {
  const inputs: PackInput[] = [];
  for (const f of walk(opts.standalone, opts.standalone)) {
    if (!inCommonArchive(f.rel)) continue;
    if (f.link !== undefined) {
      inputs.push({ path: f.rel, data: Buffer.alloc(0), link: f.link });
    } else {
      inputs.push(fileInput(f.rel, f.abs));
    }
  }
  inputs.push(...dirInputs(path.join(opts.root, "prisma", "migrations"), "prisma/migrations"));
  inputs.push(...dirInputs(path.join(opts.root, "messages"), "messages"));
  inputs.push(fileInput("src/lib/pairing/JaVaFoDaemon.java", path.join(opts.root, "src/lib/pairing/JaVaFoDaemon.java")));
  inputs.push(fileInput("src/lib/pairing/JaVaFoDaemon.class", daemonClass));
  const jar = process.env.OPENPAIRING_JAVAFO_JAR || path.join(opts.root, "bin", "javafo.jar");
  if (!existsSync(jar)) throw new Error(`javafo.jar not found at ${jar} (npm run install-javafo, or OPENPAIRING_JAVAFO_JAR)`);
  const jarBytes = readFileSync(jar);
  if (sha256(jarBytes) !== JAVAFO_JAR_SHA256) throw new Error(`${jar}: SHA-256 ${sha256(jarBytes)}, pinned ${JAVAFO_JAR_SHA256}`);
  inputs.push({ path: "engines/javafo.jar", data: jarBytes });
  inputs.push(fileInput("LICENSE", path.join(opts.root, "LICENSE")));
  inputs.push(fileInput("licenses/node/LICENSE", nodeLicense));
  inputs.push({ path: "licenses/THIRD-PARTY.txt", data: Buffer.from(thirdPartyText(opts.version), "utf8") });
  // The standalone's own copy of messages/public may overlap the repository's: keep one.
  const seen = new Map<string, PackInput>();
  for (const i of inputs) seen.set(i.path, i);
  return [...seen.values()];
}

async function platformInputs(opts: PackageOptions, target: Target, jre: string): Promise<PackInput[]> {
  const inputs: PackInput[] = [];
  const bbpDir = path.join(opts.cacheDir, "bbp", target);
  run(process.execPath, [path.join(opts.root, "scripts/install-bbp.mjs"), "--target", target, "--out", bbpDir]);
  const exe = target === "win-x64" ? "bbpPairings.exe" : "bbpPairings";
  inputs.push({ path: `engines/${exe}`, data: readFileSync(path.join(bbpDir, exe)), executable: true });
  for (const f of ["LICENSE.txt", "Apache-2.0.txt"]) inputs.push(fileInput(`licenses/bbpPairings/${f}`, path.join(bbpDir, f)));
  inputs.push(...dirInputs(jre, "jre"));
  if (target === "linux-x64") {
    for (const pkg of SHARP_NATIVE_LINUX_PACKAGES) {
      const dir = path.join(opts.standalone, "node_modules", pkg);
      if (!existsSync(dir)) throw new Error(`${pkg} missing from the standalone output`);
      inputs.push(...dirInputs(dir, `node_modules/${pkg}`));
    }
  } else {
    const tgz = await ensureDownload(SHARP_NATIVE_WIN, path.join(opts.cacheDir, "downloads"), opts.log);
    const dir = path.join(opts.cacheDir, "sharp-win32-x64");
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    run("tar", ["-xzf", tgz, "-C", dir]);
    inputs.push(...dirInputs(path.join(dir, "package"), "node_modules/@img/sharp-win32-x64"));
  }
  return inputs;
}

async function bundleLauncher(root: string, out: string): Promise<void> {
  await esbuild({
    entryPoints: [path.join(root, "offline/launcher.ts")],
    bundle: true,
    platform: "node",
    target: "node22",
    format: "cjs",
    outfile: out,
    legalComments: "none",
    logLevel: "warning",
  });
}

function extraFile(file: string): ExtraFile {
  const bytes = readFileSync(file);
  return { name: path.basename(file), size: bytes.length, sha256: sha256(bytes) };
}

/**
 * The signing step: `OPENPAIRING_SIGN_COMMAND <file> <target>` when set
 * (`scripts/offline/sign.sh`, or an operator's own osslsigncode / signtool
 * wrapper). Returns the manifest fields of the signature.
 */
function sign(file: string, target: Target, log: (l: string) => void): Pick<PackagedFile, "signed" | "signature" | "detachedSignature"> {
  const command = process.env.OPENPAIRING_SIGN_COMMAND;
  const name = path.basename(file);
  // A stale detached signature must never pass for this file's.
  rmSync(`${file}.sig`, { force: true });
  if (!command) {
    log(`[build-offline] ${name}: unsigned (set OPENPAIRING_SIGN_COMMAND to sign)`);
    return signatureState(false, process.env);
  }
  run(command, [file, target]);
  const state = signatureState(true, process.env);
  const detached = existsSync(`${file}.sig`) ? extraFile(`${file}.sig`) : undefined;
  const hint = target === "win-x64" ? (state.signed ? ", no SmartScreen hint" : ", the SmartScreen hint stays") : "";
  log(
    state.signed
      ? `[build-offline] ${name}: signed, certificate from a public CA (OPENPAIRING_SIGN_TRUSTED=1): manifest signed=true${hint}`
      : `[build-offline] ${name}: signed, certificate not from a public CA (self-signed; OPENPAIRING_SIGN_TRUSTED is not 1): manifest signed=false${hint}`,
  );
  if (detached) log(`[build-offline] ${name}: detached signature ${detached.name}`);
  return { ...state, ...(detached ? { detachedSignature: detached } : {}) };
}

/** The public certificate a signing command left in `outDir` — refused when it holds a private key. */
export function shippedCertificate(outDir: string): ExtraFile | undefined {
  const file = path.join(outDir, CERTIFICATE_FILE);
  if (!existsSync(file)) return undefined;
  const text = readFileSync(file, "utf8");
  if (/PRIVATE KEY/.test(text)) throw new Error(`${file} contains a private key — refusing to ship it`);
  if (!/-----BEGIN CERTIFICATE-----/.test(text)) throw new Error(`${file} is not a PEM certificate`);
  return extraFile(file);
}

async function buildSea(
  opts: PackageOptions,
  tc: Toolchain,
  target: Target,
  launcherJs: string,
  manifest: EmbeddedManifest,
  common: ArchiveBuild,
  platform: ArchiveBuild,
): Promise<PackagedFile> {
  const work = path.join(opts.cacheDir, "sea", target);
  rmSync(work, { recursive: true, force: true });
  mkdirSync(work, { recursive: true });
  writeFileSync(path.join(work, ASSET_MANIFEST), JSON.stringify(manifest));
  writeFileSync(path.join(work, ASSET_COMMON), common.data);
  writeFileSync(path.join(work, ASSET_PLATFORM), platform.data);
  const config = {
    main: launcherJs,
    output: path.join(work, "sea.blob"),
    disableExperimentalSEAWarning: true,
    useSnapshot: false,
    useCodeCache: false,
    assets: {
      [ASSET_MANIFEST]: path.join(work, ASSET_MANIFEST),
      [ASSET_COMMON]: path.join(work, ASSET_COMMON),
      [ASSET_PLATFORM]: path.join(work, ASSET_PLATFORM),
    },
  };
  writeFileSync(path.join(work, "sea-config.json"), JSON.stringify(config, null, 2));
  run(tc.linuxNode, ["--experimental-sea-config", path.join(work, "sea-config.json")], work);

  const name = `openpairing-${opts.version}-${target}${target === "win-x64" ? ".exe" : ""}`;
  const out = path.join(opts.outDir, name);
  mkdirSync(opts.outDir, { recursive: true });
  const runtime = readFileSync(tc.runtime[target]);
  // Windows: no signature (it would no longer match), then our own version
  // resource (finding 84: the firewall question and the file properties name
  // OpenPairing, not "Node.js JavaScript Runtime"), then the blob, then signing.
  writeFileSync(out, target === "win-x64" ? await setVersionResource(stripAuthenticode(runtime), openPairingVersionResource(opts.version, name)) : runtime);
  const require = createRequire(path.join(opts.root, "package.json"));
  const { inject } = require("postject") as {
    inject(file: string, resource: string, data: Buffer, options: { sentinelFuse: string; machoSegmentName?: string }): Promise<void>;
  };
  await inject(out, "NODE_SEA_BLOB", readFileSync(path.join(work, "sea.blob")), { sentinelFuse: SEA_SENTINEL_FUSE });
  if (target !== "win-x64") chmodSync(out, 0o755);
  else {
    const v = await readVersionStrings(readFileSync(out));
    if (v.ProductName !== "OpenPairing" || v.FileDescription !== "OpenPairing") throw new Error(`${name}: the version resource did not survive the injection (${JSON.stringify(v)})`);
    (opts.log ?? console.log)(`[build-offline] ${name}: version resource ${v.ProductName} ${v.FileVersion}`);
  }
  const signature = sign(out, target, opts.log ?? console.log);
  const bytes = readFileSync(out);
  rmSync(work, { recursive: true, force: true });
  return { name, target, size: bytes.length, sha256: sha256(bytes), ...signature };
}

function mb(n: number): string {
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

function contentReport(version: string, common: ArchiveBuild, platforms: Partial<Record<Target, ArchiveBuild>>): string {
  const lines = [`Offline binary ${version} — archive content (uncompressed)`, ""];
  const section = (title: string, a: ArchiveBuild) => {
    lines.push(`${title}: ${a.files} entries, ${mb(a.uncompressed)} → ${mb(a.data.length)} compressed, sha256 ${a.sha256}`);
    for (const [k, v] of [...sizeByTopLevel(a.entries)].slice(0, 25)) lines.push(`  ${mb(v).padStart(10)}  ${k}`);
    lines.push("");
  };
  section("common", common);
  for (const [t, a] of Object.entries(platforms)) if (a) section(`platform ${t}`, a);
  lines.push("Biggest avoidable items (kept in this phase):");
  for (const a of avoidableItems(common.entries)) lines.push(`  ${mb(a.bytes).padStart(10)}  ${a.item} — ${a.why}`);
  return lines.join("\n") + "\n";
}

export async function packageBinaries(opts: PackageOptions): Promise<PackageResult> {
  const log = opts.log ?? console.log;
  const tc = await prepareToolchain(opts);
  const daemonClass = compileDaemon(tc, opts.root, opts.cacheDir);

  const commonIn = commonInputs(opts, daemonClass, tc.nodeLicense);
  const platformIn: Partial<Record<Target, PackInput[]>> = {};
  for (const target of opts.targets) platformIn[target] = await platformInputs(opts, target, buildJre(tc, target, opts.cacheDir));

  const all = [...commonIn, ...Object.values(platformIn).flat()].map((i) => (i as PackInput).path);
  const forbidden = forbiddenEntries(all);
  if (forbidden.length > 0) throw new Error(`archive would contain forbidden entries: ${forbidden.slice(0, 20).join(", ")}`);
  for (const [t, list] of Object.entries(platformIn)) {
    const commonPaths = new Set(commonIn.map((i) => i.path));
    const overlap = (list ?? []).filter((i) => commonPaths.has(i.path));
    if (overlap.length > 0) throw new Error(`platform ${t} overlaps common: ${overlap[0].path}`);
  }

  log(`[build-offline] packing common archive (${commonIn.length} entries) ...`);
  const common = await buildArchive(commonIn);
  const platforms: Partial<Record<Target, ArchiveBuild>> = {};
  for (const target of opts.targets) {
    log(`[build-offline] packing ${target} archive ...`);
    platforms[target] = await buildArchive(platformIn[target] as PackInput[]);
  }

  const launcherJs = path.join(opts.cacheDir, "launcher.cjs");
  await bundleLauncher(opts.root, launcherJs);

  const files: PackagedFile[] = [];
  for (const target of opts.targets) {
    const platform = platforms[target] as ArchiveBuild;
    const manifest: EmbeddedManifest = {
      version: opts.version,
      commit: opts.commit,
      target,
      archives: [
        { name: ASSET_COMMON, sha256: common.sha256, size: common.data.length, files: common.files },
        { name: ASSET_PLATFORM, sha256: platform.sha256, size: platform.data.length, files: platform.files },
      ],
    };
    log(`[build-offline] building ${target} executable ...`);
    files.push(await buildSea(opts, tc, target, launcherJs, manifest, common, platform));
  }

  const archives: PackageResult["archives"] = {
    common: { sha256: common.sha256, size: common.data.length, files: common.files, uncompressed: common.uncompressed },
  };
  for (const [t, a] of Object.entries(platforms)) {
    if (a) archives[`platform-${t}`] = { sha256: a.sha256, size: a.data.length, files: a.files, uncompressed: a.uncompressed };
  }
  const certificate = shippedCertificate(opts.outDir);
  const report = contentReport(opts.version, common, platforms);
  writeFileSync(path.join(opts.outDir, "content-report.txt"), report);
  writeFileSync(
    path.join(opts.outDir, "manifest.json"),
    JSON.stringify(
      {
        version: opts.version,
        commit: opts.commit,
        builtAt: new Date().toISOString(),
        node: NODE_VERSION,
        java: TEMURIN_JAVA_VERSION,
        files: files.map((f) => ({
          name: f.name,
          target: f.target,
          size: f.size,
          sha256: f.sha256,
          signed: f.signed,
          signature: f.signature,
          ...(f.detachedSignature ? { detachedSignature: f.detachedSignature } : {}),
        })),
        ...(certificate ? { certificate } : {}),
        archives,
      },
      null,
      2,
    ) + "\n",
  );
  return { files, ...(certificate ? { certificate } : {}), archives, report };
}

/** CLI: `tsx scripts/offline/package-binary.ts '<PackageOptions as JSON>'` (from scripts/build-offline.mjs). */
async function cli(): Promise<void> {
  const opts = JSON.parse(process.argv[2] ?? "{}") as PackageOptions;
  const result = await packageBinaries(opts);
  console.log(result.report);
  for (const f of result.files) {
    console.log(`[build-offline] ${path.relative(opts.root, path.join(opts.outDir, f.name))}  ${mb(f.size)}  sha256 ${f.sha256}  signature ${f.signature}`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]).endsWith(path.join("scripts", "offline", "package-binary.ts"))) {
  cli().catch((err) => {
    console.error(err);
    process.exitCode = 1;
  });
}
